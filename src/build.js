// Build the single-file game: campus map engine + retained 3D models + new v2 game layer.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let campus = read('vendor/wushan-ride.html');
campus = campus.replace(/<title>[\s\S]*?<\/title>/, '<title>华农猫模拟器 · SCAU 开放世界</title>');
campus = campus.replace(
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no, maximum-scale=1">'
);
campus = campus.replace(
  '<meta name="theme-color" content="#172523">',
  '<meta name="theme-color" content="#070a0f">\n<meta name="description" content="华农猫模拟器：在真实华南农业大学五山校区 3D 地图里当一只猫，清理垃圾、拆公物、升通缉、甩校卫队无人机，还能骑共享电动车逛校园。保留 Vuena 毛绒猫模型，重写控制器、相机、碰撞与全部游戏界面。">\n<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 64 64%27%3E%3Ccircle cx=%2732%27 cy=%2732%27 r=%2730%27 fill=%27%23ffd34e%27/%3E%3Ccircle cx=%2720%27 cy=%2723%27 r=%276%27 fill=%27%23070a0f%27/%3E%3Ccircle cx=%2744%27 cy=%2723%27 r=%276%27 fill=%27%23070a0f%27/%3E%3Ccircle cx=%2732%27 cy=%2736%27 r=%2713%27 fill=%27%23070a0f%27/%3E%3C/svg%3E">'
);
// 原神风格加载屏
campus = campus.replace(
  '/* 华农猫模拟器：加载屏统一为纸色 + 墨绿 + 朱红印刷风格 */',
  '/* 原神风格加载屏：深靛蓝星空 + 金色标题 + 金色进度条 */'
);
campus = campus.replace(
  '#landing{position:absolute;z-index:90;inset:0;background:var(--hg-paper,#f2ecde);color:var(--hg-ink,#0f241b);display:flex;align-items:center;justify-content:center;flex-direction:column;gap:14px;text-align:center;font-family:var(--hg-sans,"Microsoft YaHei","PingFang SC",sans-serif);padding:20px}',
  '#landing{position:absolute;z-index:90;inset:0;background:radial-gradient(ellipse at 50% 40%,#2A2F4A 0%,#0D1B2A 55%,#060A18 100%);color:#E6F0FA;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:14px;text-align:center;font-family:"Microsoft YaHei","PingFang SC",sans-serif;padding:20px;overflow:hidden}'
);
campus = campus.replace(
  '#landing > svg{width:72px;color:var(--hg-forest,#1c4a35);filter:none;margin-bottom:4px}',
  '#landing:before{content:"";position:absolute;inset:0;pointer-events:none;background-image:radial-gradient(1px 1px at 15% 25%,rgba(255,255,255,.5),transparent),radial-gradient(1px 1px at 55% 65%,rgba(255,217,102,.4),transparent),radial-gradient(1px 1px at 75% 15%,rgba(255,255,255,.3),transparent),radial-gradient(2px 2px at 35% 45%,rgba(255,217,102,.25),transparent),radial-gradient(1px 1px at 85% 55%,rgba(255,255,255,.4),transparent),radial-gradient(1px 1px at 10% 75%,rgba(255,255,255,.25),transparent),radial-gradient(1.5px 1.5px at 65% 35%,rgba(255,217,102,.3),transparent),radial-gradient(1px 1px at 45% 10%,rgba(255,255,255,.3),transparent),radial-gradient(1px 1px at 25% 85%,rgba(255,217,102,.2),transparent),radial-gradient(2px 2px at 80% 80%,rgba(255,255,255,.15),transparent);background-size:100% 100%;animation:hgLandingDrift 50s linear infinite}\n@keyframes hgLandingDrift{0%{transform:translateY(0)}100%{transform:translateY(-30px)}}\n#landing > svg{width:72px;color:#FFD966;filter:drop-shadow(0 0 12px rgba(255,217,102,.3));margin-bottom:4px;position:relative;z-index:1}'
);
campus = campus.replace(
  '#landing strong{font-family:var(--hg-serif,"Noto Serif SC","Songti SC",serif);font-weight:900;font-size:clamp(30px,5.4vw,44px);letter-spacing:.06em;color:var(--hg-ink,#0f241b);padding:0}',
  '#landing strong{font-family:"Noto Serif SC","Songti SC",serif;font-weight:900;font-size:clamp(30px,5.4vw,44px);letter-spacing:.06em;color:#FFD966;padding:0;text-shadow:0 0 20px rgba(255,217,102,.3),0 0 40px rgba(255,217,102,.15);position:relative;z-index:1;animation:hgLandingGlow 3s ease-in-out infinite}\n@keyframes hgLandingGlow{0%,100%{text-shadow:0 0 20px rgba(255,217,102,.3),0 0 40px rgba(255,217,102,.15)}50%{text-shadow:0 0 30px rgba(255,217,102,.5),0 0 60px rgba(255,217,102,.25)}}'
);
campus = campus.replace(
  '#prepare{font-size:15px;font-weight:600;letter-spacing:.1em;color:var(--hg-coral,#d54b3b);max-width:82%}',
  '#prepare{font-size:15px;font-weight:600;letter-spacing:.1em;color:#FFE699;max-width:82%;position:relative;z-index:1}'
);
campus = campus.replace(
  '#landing .ld-sub{font-size:11px;letter-spacing:.16em;color:rgba(15,36,27,.55);margin-top:2px}',
  '#landing .ld-sub{font-size:11px;letter-spacing:.16em;color:rgba(138,155,181,.6);margin-top:2px;position:relative;z-index:1}'
);
campus = campus.replace(
  '#landing::after{content:"";margin-top:12px;height:2px;width:120px;background:var(--hg-forest,#1c4a35);transform-origin:left center;animation:hgsweep 1.15s ease-in-out infinite alternate}',
  '#landing::after{content:"";margin-top:12px;height:3px;width:160px;background:linear-gradient(90deg,transparent,#FFD966,transparent);transform-origin:left center;animation:hgsweep 1.15s ease-in-out infinite alternate;position:relative;z-index:1;box-shadow:0 0 8px rgba(255,217,102,.3)}'
);
const css = read('src/ui.css');
const ui = read('src/ui.html');
const scripts = [
  'assets/vendor/three.min.js',
  'assets/vendor/GLTFLoader.js',
  'assets/vendor/SkeletonUtils.js',
  'assets/cat-textures.js',
  'assets/cat-faces.js',
  'assets/cat3d.js',
  'assets/cat-model-data.js',
  'assets/cat-three.js',
  'assets/chaos-world.js',
  'assets/scau-models.js',
  'assets/roof-map.js',
  'assets/wall-map.js',
  'src/game-core.js'
];

const scriptTags = scripts.map(p => `<script>\n${read(p)}\n</script>`).join('\n');
const inject = `
<style id="hgStyle">${css}</style>
${ui}
${scriptTags}
`;

if (!campus.includes('</body>')) {
  console.error('campus template missing </body>');
  process.exit(1);
}
const out = campus.replace('</body>', inject + '\n</body>');
const outPath = path.join(root, 'index.html');
const tmpPath = path.join(require('os').tmpdir(), 'hg_build_' + Date.now() + '.html');
fs.writeFileSync(tmpPath, out);
try {
  fs.copyFileSync(tmpPath, outPath);
  console.log('built', outPath, (out.length / 1024 / 1024).toFixed(2) + ' MB');
} catch (e) {
  console.log('index.html locked, built to temp:', tmpPath);
  console.log('close browser then: copy', tmpPath, '->', outPath);
}
