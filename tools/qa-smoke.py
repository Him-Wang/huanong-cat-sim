# -*- coding: utf-8 -*-
"""华农猫模拟器 · 冒烟复测脚本

用法：
    python tools/qa-smoke.py            # 只跑断言，全部通过退出码 0
    python tools/qa-smoke.py --shots    # 另外把开场 / 游戏内截图存到 shots/

依赖：Python 3.8+、playwright（`pip install playwright`）以及本机 Edge 或已安装的 Chromium。
脚本会自己用标准库起一个本地静态服务器指向仓库根目录，不会修改任何文件。
页面默认不挂载调试接口 window.__hg，这里用 ?debug=1 打开。
"""
import argparse
import functools
import http.server
import json
import os
import socketserver
import sys
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_PORT = 8129
TIMEOUT_READY = 120


def serve(port):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=ROOT)

    class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
        daemon_threads = True
        allow_reuse_address = True

    srv = Server(("127.0.0.1", port), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def launch(pw):
    args = ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--use-angle=swiftshader",
            "--use-gl=angle", "--autoplay-policy=no-user-gesture-required"]
    for opts in ({"channel": "msedge"}, {"channel": "chrome"}, {}):
        try:
            return pw.chromium.launch(headless=True, args=args, **opts)
        except Exception:
            continue
    raise RuntimeError("找不到可用的 Edge / Chrome / Chromium，请先执行 playwright install chromium")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--shots", action="store_true", help="保存截图到 shots/")
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    args = ap.parse_args()

    from playwright.sync_api import sync_playwright

    srv = serve(args.port)
    base = "http://127.0.0.1:%d/index.html" % args.port
    failures = []

    def check(name, ok, detail=""):
        print(("PASS  " if ok else "FAIL  ") + name + (("  -> " + str(detail)) if detail else ""))
        if not ok:
            failures.append(name)

    with sync_playwright() as pw:
        browser = launch(pw)
        # 1) 不带 debug 参数：调试接口不应挂载
        page = browser.new_page(viewport={"width": 1366, "height": 900})
        page.goto(base, wait_until="load", timeout=120000)
        check("debug=0 时 window.__hg 未挂载", page.evaluate("() => typeof window.__hg === 'undefined'"))
        page.close()

        # 2) 带 debug=1：完整冒烟
        page = browser.new_page(viewport={"width": 1366, "height": 900})
        reqs, pageerrors, console_errors = [], [], []
        page.on("request", lambda r: reqs.append(r.url))
        page.on("pageerror", lambda e: pageerrors.append(str(e)))
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.goto(base + "?debug=1", wait_until="load", timeout=120000)

        ready, pct = False, "?"
        t0 = time.time()
        while time.time() - t0 < TIMEOUT_READY:
            st = page.evaluate("""() => ({
                disabled: document.getElementById('hgStartBtn') ? document.getElementById('hgStartBtn').disabled : null,
                pct: document.getElementById('hgLoadingPct') ? document.getElementById('hgLoadingPct').textContent : null
            })""")
            pct = st["pct"]
            if st["disabled"] is False:
                ready = True
                break
            time.sleep(1)
        check("加载就绪并出现「开始猫生」", ready, "pct=%s, %.0fs" % (pct, time.time() - t0))
        check("无 pageerror", not pageerrors, pageerrors[:2])
        check("无 console.error", not console_errors, console_errors[:3])
        ext = [u for u in reqs if not (u.startswith("http://127.0.0.1:%d/" % args.port) or u.startswith("data:") or u.startswith("blob:"))]
        check("零外部网络请求", not ext, ext[:3])
        labels = page.evaluate("() => (document.getElementById('hgSelectors') || {innerText: ''}).innerText")
        check("猫模型只有毛绒猫", "毛绒猫" in labels and "方块" not in labels, labels.replace("\n", " / ")[:40])

        if args.shots:
            os.makedirs(os.path.join(ROOT, "shots"), exist_ok=True)
            page.screenshot(path=os.path.join(ROOT, "shots", "qa_start.png"))

        if ready:
            page.click("#hgStartBtn")
            time.sleep(3)
            st = page.evaluate("() => window.__hg.state()")
            check("游戏运行中", st["running"] is True)
            check("可拆物 10 件", st["items"] == 10, st["items"])
            check("电动车 50 辆", st["vehicles"] == 50, st["vehicles"])
            check("墙面点 66010", st["wallPoints"] == 66010, st["wallPoints"])
            check("屋顶高度图就绪", st["roofMapReady"] is True)
            ped = page.evaluate("() => window.__hg.pedSpots().length")
            check("行人点位 42 个", ped == 42, ped)
            before = page.evaluate("() => { var s = window.__hg.state(); return [s.x, s.y]; }")
            page.evaluate("() => { window.__hg.input('w', true); window.__hg.step(60, 1/60); window.__hg.input('w', false); }")
            after = page.evaluate("() => { var s = window.__hg.state(); return [s.x, s.y]; }")
            moved = ((after[0] - before[0]) ** 2 + (after[1] - before[1]) ** 2) ** 0.5
            check("确定性单步前进产生位移", moved > 0.5, "%.2f m" % moved)
            if args.shots:
                page.screenshot(path=os.path.join(ROOT, "shots", "qa_game.png"))
        browser.close()
    srv.shutdown()

    print("\n" + ("全部通过" if not failures else "失败项: " + ", ".join(failures)))
    return 0 if not failures else 1


if __name__ == "__main__":
    sys.exit(main())
