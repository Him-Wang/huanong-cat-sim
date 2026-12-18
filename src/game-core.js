/* 华农猫模拟器 · v2 游戏层（从零重写的控制/相机/碰撞/渲染同步）
   保留：真实校园 3D 引擎与地图、Vuena 毛绒猫模型、低多边形道具模型。
   重写：输入、角色控制器、相机、碰撞、物理、渲染调度、HUD、关卡、通缉/差事。 */
(function () {
'use strict';

var $ = function (id) { return document.getElementById(id); };
var T = window.THREE;
var PI = Math.PI, RAD = PI / 180;
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function angleDiff(a, b) { return ((a - b + 540) % 360) - 180; }
function safeNum(n, d) { return (typeof n === 'number' && isFinite(n)) ? n : d; }

/* 手机/高分屏不按 2x/3x 渲染，先保顺滑：校园引擎内部直接读 window.devicePixelRatio，
   这里把全局值封顶到 1.25（手机 1.0），与引擎移动档的 1.26 密度对齐，猫和道具不会比地图更糊。
   猫渲染器（Three.js）不再读全局 devicePixelRatio，而是在创建时显式传入 HG_DPR。 */
/* 手机模式根据窗口宽窄/竖屏自动切换，不需要单独的入口页。 */
var HG_MOBILE = window.innerWidth <= 900 || window.innerHeight > window.innerWidth;
var HG_QUAL = 1;   /* 画质缩放系数：1 为原始，<1 降低校园与猫覆盖层渲染分辨率，用于弱显卡防卡顿/掉上下文 */
try { var _q = parseFloat(localStorage.getItem('hgQual')); if (_q >= 0.4 && _q <= 1) HG_QUAL = _q; } catch (e) {}
var HG_DPR = (HG_MOBILE ? 1.0 : 1.25) * HG_QUAL;
function applyMobileMode() {
  HG_MOBILE = window.innerWidth <= 900 || window.innerHeight > window.innerWidth;
  HG_DPR = (HG_MOBILE ? 1.0 : 1.25) * HG_QUAL;
  document.body.classList.toggle('mobile-mode', HG_MOBILE);
  VEHICLE_RENDER_DIST = Math.max(20, (HG_MOBILE ? 30 : 42) * (HG_QUAL < 1 ? 0.72 : 1));
  /* 标题字号交给 CSS 的 clamp/媒体查询统一管理，避免内联样式覆盖响应式布局。 */
}
try {
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: function () { return HG_DPR; } });
} catch (e) {
  try { window.devicePixelRatio = HG_DPR; } catch (e2) {}
}

/* ============================================================
   1. 基础数据
   ============================================================ */
var COATS = (window.Cat3D && Cat3D.COATS) ? Cat3D.COATS : [];
function upLv(k) { return (G && G.upgrades && G.upgrades[k]) || 0; }
function effSpeed(c) { return (c.speed || 1) * (1 + 0.08 * upLv('speed')) * (mintActive() ? 1.22 : 1); }
function effJump(c) { return (c.jump || 1) * (1 + 0.10 * upLv('jump')); }
function effPower(c) { return (c.power || 1) + 0.35 * upLv('power'); }
function effLuck(c) { return (c.luck || 1) + 0.35 * upLv('luck'); }
function mintActive() { return !!(G && G.mintUntil && performance.now() < G.mintUntil); }
function effStaminaUse() { return Math.max(0.4, 1 - 0.1 * upLv('stamina')) * (mintActive() ? 0.5 : 1); }
function effStaminaRegen() { return 1 + 0.12 * upLv('stamina'); }
var SEASONS = ['春', '夏', '秋', '冬'];
var MODEL_LABELS = [['plush', '毛绒猫']];
/* 碰撞半径按猫模型实际体积（宽 ~0.4m、长 ~0.56m）收紧，避免贴墙时脸/尾巴穿进墙里。 */
var BODY_R = 0.20;
var RIDE_BODY_R = 0.36;
var RIDE_KIND = '共享电动车';
var RIDE_SEAT = 0.80;
var RIDE_SCOOTER_FWD = 0.48;
var VEHICLE_R = 0.42;
var RIDE_TOP_SPEED = 9.6, RIDE_BOOST_SPEED = 14.0;
var VEHICLE_RENDER_DIST = 42;
/* 牌坊门前环岛与飞机/奶蛙常量 */
var PLANE_ROUNDABOUT = { x: -134.5, y: -522.0 };
var PLANE_HOME = { x: -128.8, y: -522.0 };
var FROG_HOME = { x: -482, y: 1 };
/* 原神式冲刺：按住消耗体力持续冲刺，松开/耗尽后短暂延迟开始恢复。 */
var SPRINT_STAMINA = 20, SPRINT_REGEN_DELAY = 0.55, SPRINT_REGEN = 26, SPRINT_RECOVER = 15;
var BIKE_TYPES = {
  blue: { name: '小蓝', color: 'blue', paint: 0x037bdf },
  yellow: { name: '黄小黄', color: 'yellow', paint: 0xffbb27 }
};
var GRAV = 19;
var COYOTE = 0.10, JUMP_BUF = 0.12;

var G = {
  running: false, engineReady: false, view: 3,
  cat: 0, model: 'plush', season: 0,
  x: 0, y: 0, z: 0, baseZ: 0, place: 0,
  yaw: 0, camYaw: 0, pitch: 14 * RAD,
  camDist: 4.0, camDistTarget: 4.0, camArm: 4.0, camSprintKick: 0,
  vx: 0, vy: 0, vz: 0, grounded: true, coyote: 0, jumpBuf: 0,
  speed: 0, sprinting: false, sprintLock: false, sprintExhausted: false, sprintRegenT: 0, stamina: 100,
  climbing: false, gliding: false, onRoof: false, climbCd: 0, climbTop: 0, climbNx: 0, climbNy: 0, climbTx: 0, climbTy: 0,
  roofMap: null, wallMap: null, shakeT: 0, shakeMax: 0, shakeAmp: 0, hitStopT: 0,
  riding: null, battery: 100, nearestRide: null, ridePrevDist: 4.0, rideMesh: null, rideThrottle: 0, catOccluded: false,
  onFrog: false, pilot: false, planeGrounded: true, parts: { wing: false, engine: false, tail: false }, planeBuilt: false, frogFound: false,
  upright: null, gait: 0, landT: 0, attackT: 0, attackCd: 0, lastDragAt: -1e9,
  health: 100, heat: 0, stars: 0, lastBadAt: -1e9, lastHurtAt: -1e9, invuln: 0,
  drones: [], fish: 0, merit: 0, breaks: 0,
  combo: 0, comboUntil: 0, mintUntil: 0, _wasOnRoof: false,
  missionIdx: 0, missionProgress: 0, missionEvadeArmed: false,
  touchSprint: false, started: false, lastFrame: performance.now(),
  lastCam: null, labelLast: 0, hudLast: 0, miniLast: 0, lastEngineRequest: 0,
  frameCount: 0, fps: 0, engineDraws: 0, engineMs: 0, overlayMs: 0,
  upgrades: { speed: 0, jump: 0, power: 0, luck: 0, stamina: 0 },
  _fpsT: 0, _fpsN: 0, _engT: 0, _engN: 0, placeLast: 0
};
try {
  var params = new URLSearchParams(location.search);
  var pm = params.get('model');
  if (pm === 'plush') G.model = pm;
  var ps = params.get('season');
  if (ps !== null && isFinite(+ps)) G.season = clamp(Math.round(+ps), 0, 3);
} catch (e) {}

var keys = Object.create(null);
var joy = { x: 0, y: 0, active: false };
var dragging = null;

/* ============================================================
   2. 校园引擎桥接
   ============================================================ */
function getSpawns() {
  try {
    if (window.__simSites && window.__simSites.length) return window.__simSites;
  } catch (e) {}
  return [[-134, -540, 0.125], [720, 360, 14], [0, 0, 10], [-491, -212, 10], [-679, -84, 10], [-496, 13, 12]];
}
function getReel() {
  try { if (window.__simReel) return window.__simReel; } catch (e) {}
  return [];
}
function updatePlace(now) {
  if (now - G.placeLast < 450) return;
  G.placeLast = now;
  var sp = getSpawns(), best = G.place, bd = 1e18;
  for (var i = 0; i < sp.length; i++) {
    var d = (sp[i][0] - G.x) * (sp[i][0] - G.x) + (sp[i][1] - G.y) * (sp[i][1] - G.y);
    if (d < bd) { bd = d; best = i; }
  }
  if (best !== G.place) {
    G.place = best;
    if ($('hgPlace')) $('hgPlace').textContent = placeName();
    if ($('hgMiniPlace')) $('hgMiniPlace').textContent = placeName();
  }
}
function placeName() {
  var r = getReel();
  if (r[G.place] && r[G.place].title) return r[G.place].title;
  return '五山校区';
}
function campusLand() {
  try { return (window.campusRenderer && window.campusRenderer.land) || null; } catch (e) { return null; }
}
function baseHeight(x, y) {
  var L = campusLand();
  try {
    if (L && typeof L.height === 'function') {
      var h = L.height(x, y);
      if (typeof h === 'number' && isFinite(h)) return h;
    }
  } catch (e) {}
  return G.baseZ;
}
function walkablePoint(x, y) {
  /* 校园 3D 场景的可通行网格：它包含建筑、水面、花坛等障碍。 */
  try {
    if (x < -1500 || x > 1510 || y < -780 || y > 1090) return false;
    var L = campusLand();
    if (!L || typeof L.walkable !== 'function') return true;
    return !!L.walkable(x, y);
  } catch (e) { return true; }
}
/* 离线从校园 built/fine 的上表面提取的 2m 屋顶高度图。
   爬墙到顶后猫要站上去，所以必须先知道屋顶高度和范围。 */
(function loadRoofMap() {
  try {
    var b64 = window.__hgRoofGzip;
    if (!b64 || typeof DecompressionStream === 'undefined') return;
    var bin = atob(b64), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    var stream = new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'));
    new Response(stream).arrayBuffer().then(function (buf) {
      var dv = new DataView(buf);
      var w = dv.getUint32(0, true), h = dv.getUint32(4, true);
      if (buf.byteLength !== 20 + w * h * 2) return;
      G.roofMap = {
        w: w, h: h, x0: dv.getFloat32(8, true), y0: dv.getFloat32(12, true), cell: dv.getFloat32(16, true),
        data: new Int16Array(buf, 20, w * h)
      };
    }).catch(function () {});
  } catch (e) {}
})();
function roofAt(x, y) {
  var R = G.roofMap;
  if (!R) return null;
  var gx = Math.floor((x - R.x0) / R.cell), gy = Math.floor((y - R.y0) / R.cell);
  if (gx < 0 || gy < 0 || gx >= R.w || gy >= R.h) return null;
  var q = R.data[gy * R.w + gx];
  return q === -32768 ? null : q / 10;
}
function roofAboveGround(x, y, minLift) {
  var r = roofAt(x, y);
  if (r === null) return null;
  if (r < baseHeight(x, y) + (minLift === undefined ? 0.8 : minLift)) return null;
  return r;
}
/* 从校园真实三角网格提取的墙面点：每点含位置、墙面切线方向、真实顶/底高度。
   按 4m 网格分桶，攀爬时只查身边几格，66k 点也不会拖慢每帧。 */
(function loadWallMap() {
  try {
    var b64 = window.__hgWallGzip;
    if (!b64 || typeof DecompressionStream === 'undefined') return;
    var bin = atob(b64), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    var stream = new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'));
    new Response(stream).arrayBuffer().then(function (buf) {
      var dv = new DataView(buf);
      var n = dv.getUint32(0, true), rec = dv.getUint32(4, true);
      if (rec !== 20 || buf.byteLength !== 8 + n * rec) return;
      var pts = new Float32Array(n * 5), buckets = Object.create(null), B = 4;
      for (var i = 0; i < n; i++) {
        var o = 8 + i * rec;
        var x = dv.getFloat32(o, true), y = dv.getFloat32(o + 4, true);
        pts[i * 5] = x; pts[i * 5 + 1] = y;
        pts[i * 5 + 2] = dv.getFloat32(o + 8, true);
        pts[i * 5 + 3] = dv.getFloat32(o + 12, true);
        pts[i * 5 + 4] = dv.getInt16(o + 16, true) / 100; // top
        var k = Math.floor(x / B) + ',' + Math.floor(y / B);
        (buckets[k] || (buckets[k] = [])).push(i);
      }
      G.wallMap = { pts: pts, buckets: buckets, cell: B, n: n };
    }).catch(function () {});
  } catch (e) {}
})();
function nearbyWalls(x, y) {
  var W = G.wallMap;
  if (!W) return null;
  var out = [], B = W.cell;
  var gx = Math.floor(x / B), gy = Math.floor(y / B);
  for (var i = -1; i <= 1; i++) for (var j = -1; j <= 1; j++) {
    var arr = W.buckets[(gx + i) + ',' + (gy + j)];
    if (arr) for (var k = 0; k < arr.length; k++) out.push(arr[k]);
  }
  return out;
}
/* 真正的墙面攀爬：找面前 1.2m 内、朝向与来向相对的真实墙点，
   用它的切线作为沿墙方向、它的顶高作为翻越高度。 */
function findClimb(x, y, dx, dy) {
  if (G.climbCd > 0 || G.onRoof || G.riding || G.pilot || G.onFrog) return null;
  return findClimbRaw(x, y, dx, dy, G.z);
}
function findClimbRaw(x, y, dx, dy, zRef) {
  if (!G.wallMap) return null;
  var len = Math.hypot(dx, dy);
  if (len < 0.05) return null;
  dx /= len; dy /= len;
  var idxs = nearbyWalls(x, y);
  if (!idxs) return null;
  var P = G.wallMap.pts, best = null, bestScore = -1e9;
  for (var a = 0; a < idxs.length; a++) {
    var i = idxs[a], wx = P[i * 5], wy = P[i * 5 + 1];
    var tx = P[i * 5 + 2], ty = P[i * 5 + 3], top = P[i * 5 + 4];
    var vx = wx - x, vy = wy - y, dist = Math.hypot(vx, vy);
    if (dist > 2.4 || dist < 0.1) continue;
    if (top < zRef + 1.0 || top > 60) continue;
    // Wall must be in front of the cat and roughly facing it.
    var fwd = (vx * dx + vy * dy) / dist;
    if (fwd < 0.35) continue;
    // Tangent must be perpendicular to the approach (a wall we walk into head-on).
    var cross = Math.abs(tx * dy - ty * dx);
    if (cross < 0.55) continue;
    // Wall must be reachable: no walkable gap right in front of the wall point.
    var score = cross * 2 - dist - Math.abs(top - zRef) * 0.05;
    if (score > bestScore) {
      bestScore = score;
      // Outward normal = the side of the wall the cat is on.
      var nx = ty, ny = -tx;
      if ((x - wx) * nx + (y - wy) * ny < 0) { nx = -nx; ny = -ny; }
      // nx,ny = outward normal (toward the cat). Tangent = (tx,ty).
      best = { nx: nx, ny: ny, tx: tx, ty: ty, top: top, x: wx + nx * 0.46, y: wy + ny * 0.46, dist: dist };
    }
  }
  return best;
}
function startClimb(w) {
  if (!w) return;
  /* 贴到真实墙面上：把猫放到墙点外侧 0.46m，留出身体厚度不穿模。 */
  G.x = w.x; G.y = w.y;
  G.climbing = true; G.climbNx = w.nx; G.climbNy = w.ny;
  G.climbTx = w.tx; G.climbTy = w.ty;
  G.climbTop = w.top; G.climbCd = 0;
  G.grounded = false; G.onRoof = false; G.gliding = false; G.sprinting = false;
  G.vx = 0; G.vy = 0; G.vz = 0;
  G.yaw = ((Math.atan2(-w.nx, -w.ny) / RAD) % 360 + 360) % 360;
}
function leaveClimb(leap) {
  if (!G.climbing) return;
  var nx = G.climbNx, ny = G.climbNy;
  G.climbing = false; G.climbCd = 0.28; G.climbTop = 0;
  G.grounded = false;
  if (leap) { G.vx = nx * 3.1; G.vy = ny * 3.1; G.vz = 3.0; }
  else { G.vx = nx * 1.2; G.vy = ny * 1.2; G.vz = 0; }
}

var engineCanvas = null;
function engineAspect() {
  try {
    var c = engineCanvas || (engineCanvas = $('world'));
    var w = c && c.clientWidth, h = c && c.clientHeight;
    if (w > 0 && h > 0) return w / h;
  } catch (e) {}
  return innerWidth / innerHeight;
}
function engineFov(aspect, cycle) {
  var fy;
  if (cycle && cycle.wide) fy = clamp(0.90 + 0.07 * (aspect - 1.60), 0.80, 1.04);
  else if (cycle) fy = clamp(1.28 + 0.34 * (aspect - 1.55), 0.815, 1.67);
  else fy = Math.min(2.68, Math.max(1.56, aspect * 1.46));
  return 2 * Math.atan(1 / fy);
}

/* ============================================================
   3. 数学 / 投影
   ============================================================ */
function perspective(fovy, aspect, near, far) {
  var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0
  ]);
}
function lookAt(eye, center, up) {
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  var z = norm(sub(eye, center)), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1
  ]);
}
function camDir(yawDeg, pitch) {
  var a = yawDeg * RAD, h = pitch;
  return [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), -Math.sin(h)];
}
var catRenderer = null;
function projectPoint(P, V, p) {
  var x = p[0], y = p[1], z = p[2];
  var vx = V[0] * x + V[4] * y + V[8] * z + V[12];
  var vy = V[1] * x + V[5] * y + V[9] * z + V[13];
  var vz = V[2] * x + V[6] * y + V[10] * z + V[14];
  var vw = V[3] * x + V[7] * y + V[11] * z + V[15];
  var cx = P[0] * vx + P[4] * vy + P[8] * vz + P[12] * vw;
  var cy = P[1] * vx + P[5] * vy + P[9] * vz + P[13] * vw;
  var cw = P[3] * vx + P[7] * vy + P[11] * vz + P[15] * vw;
  if (cw <= 0.01) return null;
  return [((cx / cw) * 0.5 + 0.5) * innerWidth, (1 - ((cy / cw) * 0.5 + 0.5)) * innerHeight, cw];
}

/* ============================================================
   4. 道具/碰撞规则
   ============================================================ */
var ITEM_DEFS = {
  '垃圾袋': { good: true, r: 0.24, h: 0.55, label: '垃圾袋' },
  '纸箱':   { good: true, r: 0.29, h: 0.46, label: '纸箱' },
  '奶茶杯': { good: true, r: 0.11, h: 0.30, label: '奶茶杯', solid: false },
  '枯树枝': { good: true, r: 0.18, h: 0.20, label: '枯树枝', solid: false },
  '旧报纸': { good: true, r: 0.15, h: 0.10, label: '旧报纸', solid: false },
  '塑料瓶': { good: true, r: 0.12, h: 0.25, label: '塑料瓶', solid: false },
  '落叶堆': { good: true, r: 0.18, h: 0.12, label: '落叶堆', solid: false },
  '花盆':   { good: false, r: 0.27, h: 0.78, label: '花盆' },
  '路灯':   { good: false, r: 0.12, h: 2.35, label: '路灯' },
  '共享单车': { good: false, r: 0.52, h: 1.02, label: '共享单车' },
  '路牌':   { good: false, r: 0.11, h: 1.70, label: '路牌' },
  '长椅':   { good: false, r: 0.78, h: 0.56, label: '长椅' },
  '垃圾桶': { good: false, r: 0.27, h: 0.72, label: '垃圾桶' },
  '指示牌': { good: false, r: 0.11, h: 1.85, label: '指示牌' },
  /* 华农专属公物：拆了会招来更多校卫队，但差事奖励更高。 */
  '校训石': { good: false, r: 0.62, h: 1.25, label: '校训石', exclusive: true, reward: 3 },
  '校门石狮': { good: false, r: 0.36, h: 1.35, label: '校门石狮', exclusive: true, reward: 4 },
  '华农路标': { good: false, r: 0.5, h: 2.15, label: '华农路标', exclusive: true, reward: 3 }
};
var GOOD_KINDS = Object.keys(ITEM_DEFS).filter(function (k) { return ITEM_DEFS[k].good; });
var BAD_KINDS = Object.keys(ITEM_DEFS).filter(function (k) { return !ITEM_DEFS[k].good && !ITEM_DEFS[k].exclusive; });
var EXCLUSIVE_KINDS = Object.keys(ITEM_DEFS).filter(function (k) { return ITEM_DEFS[k].exclusive; });
var EXCLUSIVE_COUNT = 2;
var ITEMS = [];
var VEHICLES = [];
var PEOPLE = [];
var PEOPLE_TARGET = 8;
var PEOPLE_LAST_SPAWN = 0;
/* 固定路人点位：围绕具名地标离线选出的可站立点；猫走近才刷出，走远就收掉。 */
var PED_SPOTS = null;
var PED_SPAWN_DIST = 34;
var PED_DESPAWN_DIST = 55;
var PED_AUTO_NEXT = 0;
/* 肤色倍率：保留原模型明暗，只改变肤色。最后一个是最深的小麦棕。 */
var SKIN_TINTS = [[1, 1, 1], [0.94, 0.86, 0.78], [0.80, 0.68, 0.58], [0.63, 0.48, 0.38], [0.46, 0.35, 0.28]];
var PED_NAMES_CN = ['林小满', '周雨桐', '陈嘉豪', '梁可欣', '黄思远', '吴梓涵', '刘子墨', '张若溪', '郑一诺', '何安然', '许星河', '谢知夏', '邓景行', '罗予安', '苏念', '宋知微'];
var PED_NAMES_EN = ['Alex', 'Mia', 'Jordan', 'Chloe', 'Ethan', 'Maya', 'Leo', 'Nora', 'Sam', 'Ivy', 'Noah', 'Zoe', 'Aiden', 'Grace', 'Ryan', 'Lily', 'Caleb', 'Naomi', 'Oliver', 'Ruby'];
var PED_NAME_BAG_CN = [], PED_NAME_BAG_EN = [], PED_SERIAL = 0;
function shuffleBag(a) {
  for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
function pickPersonName(serial) {
  var useEn = serial % 2 === 1;
  var bag = useEn ? PED_NAME_BAG_EN : PED_NAME_BAG_CN, pool = useEn ? PED_NAMES_EN : PED_NAMES_CN;
  if (!bag.length) { for (var i = 0; i < pool.length; i++) bag.push(pool[i]); shuffleBag(bag); }
  return bag.pop();
}
function pickPersonSkin(serial) {
  if (serial === 0 || serial % 4 === 2) return 4; // 每组至少一位深肤色，之后也持续出现
  return Math.floor(Math.random() * SKIN_TINTS.length);
}
var PERSON_SHADOW_GEO = null, PERSON_SHADOW_MAT = null;
var itemPool = 8;
function bodyR() { return G.onFrog ? 0.82 : (G.pilot ? 1.0 : (G.riding ? RIDE_BODY_R : BODY_R)); }

function makeItemMeta(kind) {
  var d = ITEM_DEFS[kind];
  return { kind: kind, good: d.good, r: d.r, h: d.h, solid: d.solid !== false, label: d.label,
           exclusive: !!d.exclusive, reward: d.reward || 1 };
}
function itemTop(it) { return it.z + it.h; }
function itemContains(it, x, y, extra) {
  return Math.hypot(it.x - x, it.y - y) <= it.r + (extra || bodyR());
}
function itemBlockAt(x, y, zRef) {
  for (var i = 0; i < ITEMS.length; i++) {
    var it = ITEMS[i];
    if (it.broken || !it.solid) continue;
    if (!itemContains(it, x, y, bodyR())) continue;
    if (itemTop(it) > zRef + 0.06) return it;
  }
  return null;
}
/* 地面高度：地形 + 可站立的 3D 道具顶面（跳上去不会落进道具内部）。 */
function groundAt(x, y, zRef) {
  var z = baseHeight(x, y);
  var roof = roofAt(x, y);
  if (roof !== null && roof <= zRef + 0.06 && roof > z) z = roof;
  for (var i = 0; i < ITEMS.length; i++) {
    var it = ITEMS[i];
    if (it.broken || !it.solid) continue;
    if (Math.hypot(it.x - x, it.y - y) > it.r + bodyR()) continue;
    var top = itemTop(it);
    if (top <= zRef + 0.06 && top > z) z = top;
  }
  return z;
}
/* 一点点的窄空洞允许跨过（桥面伸缩缝、地图数据接缝），宽建筑仍过不去。 */
/* 新物品/行人只生成在猫视线能直穿的空地上，避免刷在建筑背面/里面。 */
function hasClearSight(x1, y1, x2, y2) {
  var dx = x2 - x1, dy = y2 - y1;
  var dist = Math.hypot(dx, dy);
  if (dist < 0.5) return true;
  var steps = Math.ceil(dist / 0.65);
  for (var i = 1; i < steps; i++) {
    var t = i / steps;
    if (!walkablePoint(x1 + dx * t, y1 + dy * t)) return false;
  }
  return true;
}
/* 覆盖层没有校园引擎的深度缓冲，只能用可通行网格近似遮挡。
   但水体、桥肩、路缘和花坛边也是“不可通行”，不应该挡住远处的东西。
   只在下面两种情况下算遮挡：
   1. 该点地面明显低于眼睛和目标（水面/桥下/低洼），不算；
   2. 不可通行区域在视线垂直方向上有足够宽度（是建筑/墙体，不是窄栏杆）。 */
function sightBlocked(ex, ey, tx, ty, ez, tz) {
  var dx = tx - ex, dy = ty - ey;
  var dist = Math.hypot(dx, dy);
  if (dist < 2.2) return false;
  if (typeof ez !== 'number') ez = baseHeight(ex, ey) + 1.6;
  if (typeof tz !== 'number') tz = baseHeight(tx, ty) + 0.6;
  var low = Math.min(ez, tz) - 2.4;
  var nx = -dy / (dist || 1), ny = dx / (dist || 1);
  var steps = Math.ceil(dist / 0.6);
  for (var i = 1; i < steps; i++) {
    var t = i / steps, s = t * dist;
    if (s < 0.9 || s > dist - 0.45) continue;
    var x = ex + dx * t, y = ey + dy * t;
    if (walkablePoint(x, y)) continue;
    if (baseHeight(x, y) < low) continue; // 水面/桥下，不挡视线
    /* 视线两侧各看 1.2m，只有大部分都不可通行才算墙。桥栏杆/路缘这种窄条会放行。 */
    var wide = 0;
    for (var k = -2; k <= 2; k++) {
      if (!walkablePoint(x + nx * k * 0.6, y + ny * k * 0.6)) wide++;
    }
    if (wide >= 4) return true;
  }
  return false;
}
function updateOcclusion(eye) {
  var i, d, ez = eye[2];
  for (i = 0; i < ITEMS.length; i++) {
    var it = ITEMS[i];
    d = Math.hypot(it.x - eye[0], it.y - eye[1]);
    it.occluded = d < 26 && sightBlocked(eye[0], eye[1], it.x, it.y, ez, it.z + 0.5);
  }
  for (i = 0; i < VEHICLES.length; i++) {
    var v = VEHICLES[i];
    d = Math.hypot(v.x - eye[0], v.y - eye[1]);
    v.occluded = d < 50 && sightBlocked(eye[0], eye[1], v.x, v.y, ez, v.z + 0.9);
  }
  for (i = 0; i < PEOPLE.length; i++) {
    var p = PEOPLE[i];
    p.occluded = sightBlocked(eye[0], eye[1], p.x, p.y, ez, p.z + p.height * 0.55);
  }
  if (G.riding) G.riding.occluded = G.catOccluded;
}
function gapAhead(x, y, dx, dy) {
  if (!dx && !dy) return false;
  for (var d = 0.25; d <= 2.2; d += 0.25) {
    if (walkablePoint(x + dx * d, y + dy * d)) return true;
  }
  return false;
}
function staticClear(x, y, dx, dy) {
  if (!walkablePoint(x, y)) return gapAhead(x, y, dx, dy);
  for (var i = 0; i < 4; i++) {
    var a = i * PI / 2;
    if (!walkablePoint(x + Math.cos(a) * bodyR(), y + Math.sin(a) * bodyR())) return false;
  }
  return true;
}
function vehicleBlockAt(x, y, zRef) {
  for (var i = 0; i < VEHICLES.length; i++) {
    var v = VEHICLES[i];
    if (v.hidden || v.broken) continue;
    if (v.z + 1.45 < zRef) continue; // 猫在屋顶/高处，停下来的是楼下的车
    if (Math.hypot(v.x - x, v.y - y) <= VEHICLE_R + bodyR()) return v;
  }
  return null;
}
function personBlockAt(x, y, zRef) {
  for (var i = 0; i < PEOPLE.length; i++) {
    var p = PEOPLE[i];
    if (p.petT > 0) continue; // 正在蹭猫/互动中的路人允许贴近
    if (Math.abs(p.z - zRef) > 1.8) continue;
    if (Math.hypot(p.x - x, p.y - y) <= 0.34 + bodyR()) return p;
  }
  return null;
}
function canMoveTo(x, y, zRef, dx, dy) {
  if (itemBlockAt(x, y, zRef)) return false;
  if (vehicleBlockAt(x, y, zRef)) return false;
  if (personBlockAt(x, y, zRef)) return false;
  if (G.onRoof) {
    /* 屋顶模式：允许走到没有屋顶的边缘（随后下落）；但不能走进更高的屋顶/墙体。 */
    var rr = roofAt(x, y);
    return rr === null || rr <= zRef + 0.42;
  }
  if (G.grounded && baseHeight(x, y) > zRef + 0.42) return false; // 高台不能凭空走上去，需要跳
  return staticClear(x, y, dx, dy);
}

/* ============================================================
   5. 相机
   ============================================================ */
function isUprightNow() {
  if (G.climbing) return true;
  if (G.upright === null || G.upright === undefined) return !!(COATS[G.cat] && COATS[G.cat].upright);
  return !!G.upright;
}
function rideLift() { return G.riding ? RIDE_SEAT : 0; }
function cameraFocusHeight() {
  if (G.onFrog) return 1.78;
  if (G.pilot) return 1.28;
  return rideLift() + ((G.riding || isUprightNow()) ? 0.62 : 0.44);
}
function firstEyeHeight() {
  if (G.onFrog) return 2.05;
  if (G.pilot) return 1.65;
  return rideLift() + ((G.riding || isUprightNow()) ? 0.78 : 0.46);
}
function cameraArmLimit(want) {
  var focus = [G.x, G.y, G.z + cameraFocusHeight()];
  var dir = camDir(G.camYaw, G.pitch);
  var lim = want;
  /* 从焦点向外小步采样；一旦墙/地面挡住就把手臂收在障碍物之前，绝不允许穿进墙里再兜底成 0.34。 */
  for (var t = 0.10; t <= want; t += 0.08) {
    var px = focus[0] - dir[0] * t;
    var py = focus[1] - dir[1] * t;
    var pz = focus[2] - dir[2] * t;
    var gz = baseHeight(px, py);
    var rh = roofAt(px, py);
    var blocked = false;
    if (pz < gz + 0.30) blocked = true;                                  // 低于地面/路面
    else if (!walkablePoint(px, py) && !(rh !== null && pz >= rh + 0.20)) blocked = true; // 墙/楼体内部；高过屋顶则放行，翻上屋顶后镜头不被压成 0
    /* 牌坊/屋檐这类可通行的头顶屋顶不算障碍，只有脚下地面不可行走且低于屋顶才拦。 */
    if (blocked) { lim = Math.max(0.05, t - 0.14); break; }
  }
  return lim;
}
function updateCamera(dt) {
  G.camDist = lerp(G.camDist, G.camDistTarget, Math.min(1, dt * 11));
  if (G.view === 3) {
    var sprintKickTarget = G.pilot ? ((PLANE.airborne || Math.abs(PLANE.speed) > 6) ? 0.42 : 0.1)
      : (G.riding ? (G.sprinting ? 0.34 : (G.rideThrottle > 0.1 ? 0.12 : 0)) : (G.sprinting ? 0.34 : 0));
    G.camSprintKick = lerp(G.camSprintKick, sprintKickTarget, Math.min(1, dt * 5));
    var want = G.camDist + G.camSprintKick;
    if (G.pilot) want *= 1.9;
    else if (G.onFrog) want = G.camDist * 1.45 + 0.4;
    if (G.climbing) {
      /* 攀爬时镜头固定在墙外侧开阔处（camYaw 已对准墙面），不做 2D 碰撞收缩，否则门洞/屋檐下会被压到 0。 */
      G.camArm = lerp(G.camArm, want, Math.min(1, dt * 6));
    } else {
      var lim = cameraArmLimit(Math.max(G.camArm, want));
      if (G.camArm > lim) G.camArm = lim;
      else {
        G.camArm += (want - G.camArm) * Math.min(1, dt * 9);
        if (G.camArm > lim) G.camArm = lim;
      }
    }
    G.camArm = clamp(G.camArm, 0.05, want);
  } else {
    G.camSprintKick = 0;
  }
}
function cameraPose() {
  if (G.view === 1) {
    var eye1 = [G.x, G.y, G.z + firstEyeHeight()];
    var dir1 = camDir(G.camYaw, G.pitch);
    return { eye: eye1, dir: dir1, focus: eye1, dist: 0 };
  }
  var focus = [G.x, G.y, G.z + cameraFocusHeight()];
  var dir = camDir(G.camYaw, G.pitch);
  var eye = [focus[0] - dir[0] * G.camArm, focus[1] - dir[1] * G.camArm, focus[2] - dir[2] * G.camArm];
  /* 砸东西/撞墙时的相机震动：短促、只抖眼睛不抖准星。 */
  if (G.shakeT > 0) {
    var k = G.shakeT / G.shakeMax;
    var amp = G.shakeAmp * k * k;
    eye[0] += Math.sin(performance.now() * 0.055) * amp;
    eye[1] += Math.cos(performance.now() * 0.062) * amp * 0.8;
    eye[2] += Math.sin(performance.now() * 0.071 + 1.3) * amp * 0.55;
  }
  return { eye: eye, dir: dir, focus: focus, dist: G.camArm };
}
function cameraShake(amp, dur) {
  if (!G.running) return;
  G.shakeAmp = Math.max(G.shakeAmp || 0, amp);
  G.shakeMax = dur;
  G.shakeT = dur;
}
function recenterCamera() {
  G.camYaw = G.yaw;
  if (G.running) toast('镜头已回正');
}

/* ============================================================
   6. 渲染同步：覆盖层永远在校园引擎同一次 draw 后绘制
   ============================================================ */
var rawCampusDraw = null, hookInstalled = false;
function installRenderHook() {
  if (hookInstalled || !window.campusRenderer) return;
  rawCampusDraw = window.campusRenderer.draw;
  window.campusRenderer.draw = function (viewArg, seasonArg, movingArg, rigArg, minutesArg, cycleArg) {
    var t0 = performance.now();
    var ret = rawCampusDraw.apply(this, arguments);
    G.engineMs = performance.now() - t0;
    G.engineDraws++;
    if (G.running) {
      var t1 = performance.now();
      try { renderOverlay(viewArg, cycleArg); } catch (e) { console.error('overlay', e); }
      G.overlayMs = performance.now() - t1;
    }
    return ret;
  };
  hookInstalled = true;
}
function syncEngineView() {
  var cam = cameraPose();
  /* 引擎内部：eye = focus - forward * d；把 focus 放到前方 18m，d=18。 */
  var focus = [
    cam.eye[0] + cam.dir[0] * 18,
    cam.eye[1] + cam.dir[1] * 18,
    cam.eye[2] + cam.dir[2] * 18
  ];
  var seasonArg = (typeof season !== 'undefined') ? season : G.season;
  var minutesArg = (typeof minutes !== 'undefined') ? minutes : 940;
  try {
    view = [focus[0], focus[1], focus[2], 18, G.camYaw, G.pitch / RAD];
    /* 关键：在同一个游戏帧里同步画校园 + 覆盖层。
       不再依赖引擎自己的 rAF 合并请求——它会让校园 30fps、猫 60fps，产生撕裂和抽搐。 */
    /* movingArg 决定引擎的地形流式预算（moving=true 会压到最低 LOD → 站立时脚下地面不生成）。
       这里按“真实是否在移动”传：静止/慢走时用满预算把周围地形加载出来，跑动时才降档保帧率。 */
    var engMoving = Math.abs(G.speed) > 0.25 || !!G.climbing || !!G.gliding || !!G.riding;
    if (rawCampusDraw && window.campusRenderer) {
      var t0 = performance.now();
      rawCampusDraw.call(window.campusRenderer, view, seasonArg, engMoving, 0, minutesArg, null);
      G.engineMs = performance.now() - t0;
      G.engineDraws++;
      var t1 = performance.now();
      renderOverlay(view, null);
      G.overlayMs = performance.now() - t1;
    }
  } catch (e) { console.error('syncEngineView', e); }
}
function renderOverlay(viewArg, cycleArg) {
  if (!viewArg || !catRenderer) return;
  var aspect = engineAspect();
  var fov = engineFov(aspect, cycleArg);
  var Pm = perspective(fov, aspect, 0.03, 900);
  var yaw = viewArg[4] * RAD, pitch = viewArg[5] * RAD;
  var dir = [Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), -Math.sin(pitch)];
  var eye = [
    viewArg[0] - dir[0] * viewArg[3],
    viewArg[1] - dir[1] * viewArg[3],
    viewArg[2] - dir[2] * viewArg[3]
  ];
  var V = lookAt(eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]], [0, 0, 1]);
  var distToCat = Math.hypot(eye[0] - G.x, eye[1] - G.y, eye[2] - (G.z + cameraFocusHeight()));
  G.catOccluded = sightBlocked(eye[0], eye[1], G.x, G.y, eye[2], G.z + cameraFocusHeight());
  for (var oi = 0; oi < ITEMS.length; oi++) {
    var oit = ITEMS[oi];
    if (oit._prop) oit._prop.visible = !oit.broken && !oit.occluded;
  }
  for (var opi = 0; opi < PEOPLE.length; opi++) {
    var opp = PEOPLE[opi];
    if (opp.mesh) opp.mesh.visible = !opp.occluded;
    if (opp.shadow) opp.shadow.visible = !opp.occluded;
  }
  /* 镜头贴墙时手臂可能收得很短，只要没缩到猫身体里就继续显示；攀爬时也不因遮挡检查隐藏。 */
  var catVisible = G.view === 3 && distToCat > 0.40 && (G.climbing || !G.catOccluded);
  var spd = Math.abs(G.speed);
  var riding = !!G.riding;
  var catX = G.x, catY = G.y, catZ = G.z + rideLift();
  if (G.pilot) {
    var pry = PLANE.yaw * RAD;
    catX = PLANE.x + Math.sin(pry) * PLANE.seatY;
    catY = PLANE.y + Math.cos(pry) * PLANE.seatY;
    catZ = PLANE.z + PLANE.seatZ;
  } else if (G.onFrog) {
    var fry = FROG.yaw * RAD;
    catX = FROG.x - Math.sin(fry) * 0.16;
    catY = FROG.y - Math.cos(fry) * 0.16;
    catZ = FROG.z + 1.33 + (FROG.bounce || 0);
  }
  catRenderer.draw({
    coat: G.cat,
    position: [catX, catY, catZ],
    yaw: G.yaw,
    eye: eye,
    view: V,
    proj: Pm,
    sun: [0.5, 0.3, 0.8],
    gait: G.gait,
    speed: (riding || G.pilot || G.onFrog) ? 0 : Math.min(1, spd / 4.2),
    sprint: (riding || G.climbing || G.gliding || G.pilot || G.onFrog || !G.sprinting) ? 0 : 1,
    air: (G.climbing || G.pilot || G.onFrog) ? 0 : (!G.grounded ? (G.vz > 0 ? 1 : -1) : 0),
    tilt: (riding || G.pilot || G.onFrog) ? 0 : (!G.grounded ? clamp(G.vz * 0.045, -0.24, 0.20) : (G.sprinting ? -0.18 : 0)),
    land: G.landT > 0 ? G.landT / 0.18 : 0,
    attack: !riding && !G.pilot && !G.onFrog && G.attackT > 0,
    upright: (riding || G.climbing || G.pilot || G.onFrog) ? true : G.upright,
    climbing: G.climbing,
    gliding: G.gliding,
    model: G.model,
    ground: G.pilot ? PLANE.z : (G.onFrog ? FROG.z : groundAt(G.x, G.y, G.z)),
    time: performance.now() / 1000,
    visible: true,
    hideCat: !catVisible
  });
  for (var vi = 0; vi < VEHICLES.length; vi++) {
    var mv = VEHICLES[vi];
    if (!mv.mesh) continue;
    if (mv === G.riding) {
      var rr = G.yaw * RAD;
      mv.mesh.visible = !G.catOccluded;
      mv.mesh.position.set(G.x + Math.sin(rr) * RIDE_SCOOTER_FWD, G.y + Math.cos(rr) * RIDE_SCOOTER_FWD, G.z);
      mv.mesh.rotation.z = -rr;
    } else {
      var md = Math.hypot(mv.x - G.x, mv.y - G.y);
      var show = !mv.hidden && !mv.broken && md < VEHICLE_RENDER_DIST && !mv.occluded;
      mv.mesh.visible = show;
      if (show) {
        mv.mesh.position.set(mv.x, mv.y, mv.z);
        mv.mesh.rotation.z = -mv.yaw * RAD;
      }
    }
  }
  G.lastCam = { viewArg: viewArg.slice(), cycle: cycleArg, eye: eye, dir: dir, V: V, Pm: Pm };
  updateShadowDOM(Pm, V, distToCat);
  var now = performance.now();
  if (now - G.labelLast > 65) {
    G.labelLast = now;
    updateOcclusion(eye);
    updateItemLabels(Pm, V);
    updateVehicleLabels(Pm, V);
    updatePeopleLabels(Pm, V);
    updateCrosshair();
  }
}
function updateShadowDOM(Pm, V, dist) {
  var el = $('catShadow');
  if (!el) return;
  if (G.view !== 3 || dist < 0.70 || (G.catOccluded && !G.climbing)) { el.style.opacity = '0'; return; }
  var sxp = G.x, syp = G.y;
  if (G.riding) { var shr = G.yaw * RAD; sxp += Math.sin(shr) * RIDE_SCOOTER_FWD; syp += Math.cos(shr) * RIDE_SCOOTER_FWD; }
  var s = projectPoint(Pm, V, [sxp, syp, groundAt(sxp, syp, G.z) + 0.012]);
  if (!s) { el.style.opacity = '0'; return; }
  var h = Math.max(0, G.z - baseHeight(G.x, G.y));
  var k = clamp(h / 1.5, 0, 1);
  var w = clamp(310 / Math.max(0.9, dist), 38, 185) * (1 + k * 0.35) * (G.pilot ? 3.2 : (G.onFrog ? 2.0 : (G.riding ? 1.55 : 1)));
  el.style.width = w.toFixed(0) + 'px';
  el.style.height = (w * 0.39).toFixed(0) + 'px';
  el.style.transform = 'translate(' + s[0].toFixed(0) + 'px,' + s[1].toFixed(0) + 'px) translate(-50%,-50%)';
  el.style.opacity = (0.68 * (1 - k * 0.68)).toFixed(2);
}

/* ============================================================
   7. 角色控制器
   ============================================================ */
function updateMovement(dt) {
  var c = COATS[G.cat] || { speed: 1 };
  var rawF = (keys['w'] || keys['arrowup'] ? 1 : 0) - (keys['s'] || keys['arrowdown'] ? 1 : 0) - joy.y;
  var rawR = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0) + joy.x;
  var len = Math.hypot(rawF, rawR);
  var mag = Math.min(1, len);
  var moving = len > 0.06;
  var shifting = !!(keys['shift'] || G.touchSprint);
  var dirX = 0, dirY = 0, targetVx = 0, targetVy = 0, accel = 0;
  var wantSprint = false, boosting = false;
  var inputX = 0, inputY = 0;
  if (moving) {
    var cy0 = G.camYaw * RAD, f0 = rawF / len, r0 = rawR / len;
    inputX = Math.sin(cy0) * f0 + Math.cos(cy0) * r0;
    inputY = Math.cos(cy0) * f0 - Math.sin(cy0) * r0;
    var il = Math.hypot(inputX, inputY) || 1;
    inputX /= il; inputY /= il;
  }
  if (!G.riding && !G.pilot) {
    if (G.climbCd > 0) G.climbCd = Math.max(0, G.climbCd - dt);
    if (!G.grounded) G.onRoof = false;
  }

  if (G.pilot) { updatePlaneMove(dt, rawF, rawR, shifting); return; }
  if (G.onFrog) { updateFrogMove(dt, rawF, rawR, shifting, moving, inputX, inputY, mag, c); return; }

  if (G.riding) {
    /* 电动车：W/S 油门与刹车，A/D 转向，Shift 电门加速；不在这里做左右平移。 */
    var veh = G.riding;
    var throttle = clamp(rawF, -1, 1), steer = clamp(rawR, -1, 1);
    var yr = G.yaw * RAD, hx = Math.sin(yr), hy = Math.cos(yr);
    var forward = G.vx * hx + G.vy * hy;
    if (Math.abs(steer) > 0.06 && Math.abs(forward) > 0.30) {
      var sf = clamp(Math.abs(forward) / 5.5, 0.32, 1);
      var turn = steer * 112 * sf * dt;
      if (forward < -0.2) turn = -turn;
      G.yaw = ((G.yaw + turn) % 360 + 360) % 360;
      if (G.view === 1) G.camYaw = ((G.camYaw + turn) % 360 + 360) % 360;
      yr = G.yaw * RAD; hx = Math.sin(yr); hy = Math.cos(yr);
      forward = G.vx * hx + G.vy * hy;
    }
    G.rideThrottle = throttle;
    boosting = shifting && throttle > 0.05 && G.battery > 0.5;
    /* 没电时不直接钉死 15km/h：像没电助力一样在 22–25km/h 之间轻微浮动。 */
    var emptyCap = 6.5 + 0.34 * Math.sin(performance.now() / 760) + 0.10 * Math.sin(performance.now() / 1770 + 1.7);
    var maxRide = boosting ? RIDE_BOOST_SPEED : (G.battery > 0.5 ? RIDE_TOP_SPEED : emptyCap);
    var target = 0;
    if (throttle > 0.05) target = maxRide * throttle;
    else if (throttle < -0.05) {
      if (forward > 0.5) target = 0;
      else target = -2.6 * (-throttle);
    }
    accel = throttle > 0.05 ? (boosting ? 20.0 : 12.0) : (throttle < -0.05 && forward > 0.5 ? 11.0 : 2.4);
    dirX = Math.sin(G.yaw * RAD); dirY = Math.cos(G.yaw * RAD);
    targetVx = dirX * target; targetVy = dirY * target;
    G.sprinting = boosting;
    /* 电量是电池：骑行只耗电，停车才会慢慢回充。 */
    if (boosting) G.battery = Math.max(0, G.battery - 9 * dt);
    else if (throttle > 0.05) G.battery = Math.max(0, G.battery - 0.85 * dt);
    veh.battery = G.battery;
    G.stamina = Math.min(100, G.stamina + dt * 10 * effStaminaRegen());
  } else if (G.climbing) {
    /* 原神式贴墙：W/S 上下，A/D 沿墙横移；到屋顶翻上去，没体力就松爪。 */
    var csu = effStaminaUse();
    /* 攀爬时把镜头慢慢转到正面朝墙（相机落在墙外侧开阔处），避免被门洞/墙体夹住看不到猫。 */
    var cyWant = ((Math.atan2(-G.climbNx, -G.climbNy) / RAD) % 360 + 360) % 360;
    G.camYaw = ((G.camYaw + angleDiff(cyWant, G.camYaw) * Math.min(1, dt * 5)) % 360 + 360) % 360;
    G.pitch = lerp(G.pitch, 12 * RAD, Math.min(1, dt * 2.5));
    G.vx = G.vy = G.vz = 0; G.speed = 0; G.grounded = false; G.sprinting = false; G.onRoof = false;
    if (rawF > 0.1) { G.z += 1.9 * dt; G.stamina = Math.max(0, G.stamina - dt * 4.6 * csu); }
    else if (rawF < -0.1) { G.z -= 2.4 * dt; G.stamina = Math.max(0, G.stamina - dt * 3.2 * csu); }
    if (Math.abs(rawR) > 0.1) {
      // 用真实墙面切线横移；方向按镜头右方对齐。
      var tx = G.climbTx || -G.climbNy, ty = G.climbTy || G.climbNx;
      var crx = Math.cos(G.camYaw * RAD), cry = -Math.sin(G.camYaw * RAD);
      var sgn = (tx * crx + ty * cry) * rawR >= 0 ? 1 : -1;
      var clx = G.x + tx * sgn * 1.35 * dt, cly = G.y + ty * sgn * 1.35 * dt;
      G.x = clx; G.y = cly; G.stamina = Math.max(0, G.stamina - dt * 1.4 * csu);
    }
    if (G.z >= G.climbTop - 0.12) {
      // 到墙顶：向墙内逐步找一块真实屋顶面并吸附高度，避免跨过窄屋脊落到另一侧或悬空。
      var landed = false;
      for (var ls = 0.35; ls <= 1.05; ls += 0.10) {
        var lx = G.x - G.climbNx * ls, ly = G.y - G.climbNy * ls;
        var rtop = roofAt(lx, ly);
        if (rtop !== null && Math.abs(rtop - G.climbTop) < 1.8) {
          G.x = lx; G.y = ly; G.z = rtop; landed = true; break;
        }
      }
      if (!landed) { G.x -= G.climbNx * 0.50; G.y -= G.climbNy * 0.50; G.z = G.climbTop; }
      G.climbing = false; G.grounded = true; G.onRoof = true;
      G.vx = G.vy = G.vz = 0; G.climbCd = 0.25;
      toast('翻上墙头');
    }
    if (G.climbing && rawF < -0.1 && G.z <= baseHeight(G.x, G.y) + 0.12) {
      G.climbing = false; G.grounded = true; G.z = groundAt(G.x, G.y, G.z); G.climbCd = 0.2;
    }
    if (G.climbing && G.stamina <= 0) {
      G.climbing = false; G.climbCd = 0.3; G.grounded = false;
      toast('体力耗尽，抓不住了');
    }
    if (G.jumpBuf > 0) G.jumpBuf = Math.max(0, G.jumpBuf - dt);
    if (G.landT > 0) G.landT -= dt;
    if (G.attackT > 0) G.attackT -= dt;
    if (G.attackCd > 0) G.attackCd -= dt;
    G.gait += dt * (1.6 + (Math.abs(rawF) > 0.1 ? 2.2 : 0));
    return;
  } else {
    if (G.grounded) G.gliding = false;
    /* 原神式冲刺：
       - 按住 Shift 持续冲刺并消耗体力；有 WASD 时朝镜头相对方向冲刺，只按 Shift 时自动朝镜头前方直跑。
       - 移动始终由 WASD 相对镜头控制（不再用 A/D 旋转镜头），松开即停、落地自动续冲。
       - 起跳后空中不消耗体力，保留水平动量；落地时若仍按住 Shift 会自然接上冲刺。
       - 体力耗尽进入力竭（sprintExhausted），恢复到 SPRINT_RECOVER 才能再次冲刺。 */
    var canSprint = shifting && G.grounded && !G.gliding && G.stamina > 0 && !G.sprintExhausted;
    wantSprint = canSprint;
    if (wantSprint) {
      var sx, sy;
      if (moving) {
        sx = inputX; sy = inputY;
      } else {
        sx = Math.sin(G.camYaw * RAD); sy = Math.cos(G.camYaw * RAD);
      }
      var targetYawS = Math.atan2(sx, sy) / RAD;
      G.yaw += angleDiff(targetYawS, G.yaw) * Math.min(1, dt * (moving ? 15 : 11));
      G.yaw = ((G.yaw % 360) + 360) % 360;
      dirX = Math.sin(G.yaw * RAD); dirY = Math.cos(G.yaw * RAD);
      var bsp = 7.4 * effSpeed(c);
      targetVx = dirX * bsp; targetVy = dirY * bsp;
      accel = 26;
      if (G.climbCd <= 0) {
        var cw = findClimb(G.x, G.y, dirX, dirY);
        if (cw) { startClimb(cw); return; }
      }
    } else if (G.gliding) {
      var gx, gy;
      if (moving) { gx = inputX; gy = inputY; }
      else { gx = Math.sin(G.yaw * RAD); gy = Math.cos(G.yaw * RAD); }
      G.yaw += angleDiff(Math.atan2(gx, gy) / RAD, G.yaw) * Math.min(1, dt * 2.8);
      G.yaw = ((G.yaw % 360) + 360) % 360;
      dirX = gx; dirY = gy;
      var gsp = 3.2 * effSpeed(c);
      targetVx = gx * gsp; targetVy = gy * gsp;
      accel = 5;
    } else {
      if (moving) {
        dirX = inputX; dirY = inputY;
        var targetYaw = Math.atan2(dirX, dirY) / RAD;
        G.yaw += angleDiff(targetYaw, G.yaw) * Math.min(1, dt * 13);
        G.yaw = ((G.yaw % 360) + 360) % 360;
      }
      var maxSp = 2.6 * effSpeed(c);
      if (!G.grounded) {
        /* 空中保留冲刺/起跳的动量，只给很轻的转向与阻力。 */
        var curSp = Math.hypot(G.vx, G.vy);
        if (moving) {
          var airSp = Math.max(curSp, maxSp);
          targetVx = inputX * airSp; targetVy = inputY * airSp;
          accel = 2.8;
        } else {
          targetVx = G.vx; targetVy = G.vy;
          accel = 0.1;
        }
      } else {
        targetVx = moving ? dirX * maxSp * mag : 0;
        targetVy = moving ? dirY * maxSp * mag : 0;
        accel = moving ? 16 : 20;
      }
      if (moving && G.grounded && G.climbCd <= 0) {
        var w = findClimb(G.x, G.y, dirX, dirY);
        if (w) { startClimb(w); return; }
      }
    }
  }

  var k = Math.min(1, dt * accel);
  G.vx += (targetVx - G.vx) * k;
  G.vy += (targetVy - G.vy) * k;
  G.speed = Math.hypot(G.vx, G.vy);
  if (!moving && !G.riding && G.grounded && G.speed < 0.035) { G.vx = 0; G.vy = 0; G.speed = 0; }
  if (!G.riding) {
    var wasSprint = G.sprinting;
    G.sprinting = wantSprint && G.speed > 1.0 && !G.gliding && G.grounded;
    if (G.gliding) {
      G.stamina = Math.max(0, G.stamina - dt * 5.0 * effStaminaUse());
      G.sprinting = false;
      G.sprintRegenT = 0;
      if (G.stamina <= 0) { G.gliding = false; G.sprintExhausted = true; G.sprintLock = true; }
    } else if (G.sprinting) {
      G.stamina = Math.max(0, G.stamina - dt * SPRINT_STAMINA * effStaminaUse());
      G.sprintRegenT = 0;
      if (G.stamina <= 0) {
        G.stamina = 0; G.sprintExhausted = true; G.sprintLock = true; G.sprinting = false;
        toast('体力耗尽，慢下来喘口气');
      }
    } else {
      /* 停止消耗后短暂延迟再回体力；回到阈值才解除力竭。 */
      G.sprintRegenT = (G.sprintRegenT || 0) + dt;
      if (G.sprintRegenT >= SPRINT_REGEN_DELAY) {
        G.stamina = Math.min(100, G.stamina + dt * SPRINT_REGEN * effStaminaRegen());
      }
      if (G.sprintExhausted && G.stamina >= SPRINT_RECOVER) G.sprintExhausted = false;
      G.sprintLock = G.sprintExhausted;
    }
    if (G.sprinting && !wasSprint) boostWhoosh();
  } else {
    G.sprinting = boosting;
  }

  /* 位置推进：速度矢量 + 滑动碰撞 + 小步长防穿墙。 */
  var dx = G.vx * dt, dy = G.vy * dt;
  var steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.10));
  var sx = dx / steps, sy = dy / steps;
  for (var q = 0; q < steps; q++) {
    var nx = G.x + sx, ny = G.y + sy;
    if (Math.abs(sx) + Math.abs(sy) < 0.00002) break;
    /* 步行冲刺撞到实体道具：本帧就撞碎并穿过去。骑车时不触发这个步行规则。 */
    if (G.sprinting && !G.riding) {
      var hitItem = itemBlockAt(nx, ny, G.z);
      if (hitItem) breakItem(hitItem);
    }
    if (canMoveTo(nx, ny, G.z, sx, sy)) { G.x = nx; G.y = ny; }
    else if (canMoveTo(nx, G.y, G.z, sx, 0)) { G.x = nx; G.vy *= 0.25; }
    else if (canMoveTo(G.x, ny, G.z, 0, sy)) { G.y = ny; G.vx *= 0.25; }
    else { G.vx *= 0.15; G.vy *= 0.15; break; }
  }

  /* 垂直：地面/道具顶面支撑。 */
  if (G.grounded) {
    var gz = groundAt(G.x, G.y, G.z);
    if (gz < G.z - 0.24) {
      G.grounded = false; G.vz = 0; G.coyote = COYOTE;
    } else {
      G.z = gz; G.coyote = COYOTE;
    }
  }
  if (!G.grounded) {
    if (G.gliding) {
      /* 滑翔：下降速度收向 -1.15m/s，水平仍由输入控制。 */
      G.vz += (-1.15 - G.vz) * Math.min(1, dt * 8);
    } else {
      G.vz -= GRAV * dt;
    }
    G.z += G.vz * dt;
    var lg = groundAt(G.x, G.y, G.z);
    if (G.vz <= 0 && G.z <= lg) {
      G.z = lg; G.vz = 0; G.grounded = true; G.landT = 0.16; G.coyote = COYOTE; G.gliding = false;
      if (!G.riding) meow(0.16);
      if (G.jumpBuf > 0) { G.jumpBuf = 0; doJump(); }
    } else if (G.coyote > 0) {
      G.coyote = Math.max(0, G.coyote - dt);
    }
  }
  if (G.jumpBuf > 0) G.jumpBuf = Math.max(0, G.jumpBuf - dt);
  if (G.landT > 0) G.landT -= dt;
  if (G.attackT > 0) G.attackT -= dt;
  if (G.attackCd > 0) G.attackCd -= dt;
  if (!G.riding) {
    var rr = roofAt(G.x, G.y);
    G.onRoof = G.grounded && rr !== null && Math.abs(G.z - rr) < 0.7 && rr > baseHeight(G.x, G.y) + 0.7;
    if (G.onRoof) G.gliding = false;
  }

  G.gait += dt * (2.2 + Math.abs(G.speed) * (G.riding ? 0.6 : 3.0) + (G.sprinting && !G.riding ? 5.0 : 0));
  /* 步行脚步声：按步频触发 */
  if (G.grounded && !G.riding && Math.abs(G.speed) > 0.35) {
    var ph = G.gait % (Math.PI * 2);
    if (ph < dt * (2.2 + Math.abs(G.speed) * 3.0)) footstep();
  }
  if (G.riding) updateMotorAudio(G.rideThrottle, G.speed, boosting);
  else updateMotorAudio(0, 0, false);
}
function doJump() {
  if (!G.running) return;
  var c = COATS[G.cat] || { jump: 1 };
  var h = (G.riding ? 0.55 : 1.02) * effJump(c);
  G.vz = Math.sqrt(2 * GRAV * h);
  G.grounded = false;
  G.coyote = 0;
  G.landT = 0;
  if (!G.riding) meow(0.42);
}
function jump() {
  if (!G.running) return;
  if (G.pilot) {
    if (!PLANE.airborne) {
      if (PLANE.speed > 6.2) takeOff();
      else toast('先按住 W 加速到 6 m/s 以上，再按 Space 起飞');
    }
    return; /* 飞行中 Space 由 updatePlaneMove 直接读取按键作为拉升 */
  }
  if (G.onFrog) {
    if (G.grounded || G.coyote > 0) {
      G.vz = 5.6; G.grounded = false; G.coyote = 0; G.jumpBuf = 0;
      meow(0.14); frogLaugh(0.3);
    }
    return;
  }
  if (G.climbing) { leaveClimb(true); return; }
  if (G.gliding) { G.gliding = false; return; }
  if (G.grounded || G.coyote > 0) { doJump(); return; }
  /* 空中按跳：像原神的滑翔翼一样打开叶子滑翔。 */
  if (!G.riding && G.stamina > 0.5 && G.vz <= 0.3 && (G.z - groundAt(G.x, G.y, G.z)) > 0.35) {
    G.gliding = true; G.vz = Math.min(G.vz, -0.4); G.sprintLock = false;
    return;
  }
  G.jumpBuf = JUMP_BUF;
}
function updateAfterMove(dt, now) {
  /* 步行冲刺擦过小件垃圾/道具：也撞碎。骑车时由电动车碰撞规则处理。 */
  if (G.sprinting && !G.riding) {
    for (var i = 0; i < ITEMS.length; i++) {
      var it = ITEMS[i];
      if (it.broken) continue;
      if (Math.hypot(it.x - G.x, it.y - G.y) < it.r + BODY_R + 0.18) breakItem(it);
    }
  }
  updateItems(now);
}

/* ============================================================
   8. 物品：可破坏道具、标签、刷新
   ============================================================ */
function pickKind(good) {
  var list = good ? GOOD_KINDS : BAD_KINDS;
  return list[Math.floor(Math.random() * list.length)];
}
function randomItemSpot() {
  for (var tries = 0; tries < 36; tries++) {
    var a = Math.random() * PI * 2;
    var r = 5.8 + Math.random() * 12.5;
    var x = G.x + Math.sin(a) * r, y = G.y + Math.cos(a) * r;
    if (!walkablePoint(x, y)) continue;
    if (Math.hypot(x - G.x, y - G.y) < 4.6) continue;
    if (!hasClearSight(G.x, G.y, x, y)) continue;
    var ok = true;
    for (var i = 0; i < ITEMS.length; i++) {
      if (Math.hypot(ITEMS[i].x - x, ITEMS[i].y - y) < 2.15) { ok = false; break; }
    }
    if (ok) {
      for (var vi = 0; vi < VEHICLES.length; vi++) {
        if (Math.hypot(VEHICLES[vi].x - x, VEHICLES[vi].y - y) < 2.2) { ok = false; break; }
      }
    }
    if (!ok) continue;
    return [x, y, baseHeight(x, y)];
  }
  return null;
}
function makeItem(kind, good, x, y, z) {
  var meta = makeItemMeta(kind);
  return {
    x: x, y: y, z: z, kind: kind, good: good, label: meta.label,
    r: meta.r, h: meta.h, solid: meta.solid, exclusive: meta.exclusive, reward: meta.reward,
    broken: false, respawnAt: 0, el: null, _prop: null, _propKind: null
  };
}
function seedItems() {
  ITEMS = [];
  var total = itemPool;
  var goodCount = 4;
  var spots = [];
  for (var k = 0; k < total; k++) {
    var good = k < goodCount;
    var kind = pickKind(good);
    var spot = randomItemSpot();
    if (!spot) continue;
    var it = makeItem(kind, good, spot[0], spot[1], spot[2]);
    ITEMS.push(it);
  }
  // 华农专属公物：固定放 2 件，靠近猫生成，拆掉奖励更高。
  for (var e = 0; e < EXCLUSIVE_COUNT; e++) {
    var ek = EXCLUSIVE_KINDS[e % EXCLUSIVE_KINDS.length];
    var es = randomItemSpot();
    if (!es) continue;
    ITEMS.push(makeItem(ek, false, es[0], es[1], es[2]));
  }
  rebuildItemLabels();
  if (window.CatChaos) CatChaos.syncItems(ITEMS);
}
function rebuildItemLabels() {
  var box = $('hgLabels');
  if (!box) return;
  box.innerHTML = '';
  ITEMS.forEach(function (it) {
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'hg-label ' + (it.good ? 'good' : (it.exclusive ? 'bad exclusive' : 'bad'));
    el.innerHTML = '<span class="dot"></span>' + it.label + (it.exclusive ? '<small>专属</small>' : '<small>J</small>');
    el.onclick = function (e) { e.stopPropagation(); tryAttackAt(it); };
    box.appendChild(el);
    it.el = el;
  });
}
function updateItemLabels(Pm, V) {
  var box = $('hgLabels');
  if (!box) return;
  for (var i = 0; i < ITEMS.length; i++) {
    var it = ITEMS[i], el = it.el;
    if (!el) continue;
    if (it.broken || it.occluded) { el.style.display = 'none'; continue; }
    var d = Math.hypot(it.x - G.x, it.y - G.y);
    if (d > 9.5) { el.style.display = 'none'; continue; }
    var p = projectPoint(Pm, V, [it.x, it.y, it.z + (it.h || 0.6) + 0.28]);
    if (!p || p[0] < -70 || p[0] > innerWidth + 70 || p[1] < -40 || p[1] > innerHeight + 40) {
      el.style.display = 'none'; continue;
    }
    el.style.display = 'flex';
    el.style.transform = 'translate(' + p[0].toFixed(0) + 'px,' + p[1].toFixed(0) + 'px) translate(-50%,-50%)';
    el.style.opacity = d < 6 ? '1' : '0.65';
  }
}
function placeItem(it, good) {
  var spot = randomItemSpot();
  if (spot) { it.x = spot[0]; it.y = spot[1]; it.z = spot[2]; }
  if (it.exclusive) {
    /* 专属公物刷新时保持种类和奖励，只换位置。 */
    var em = makeItemMeta(it.kind);
    it.good = em.good; it.label = em.label; it.r = em.r; it.h = em.h; it.solid = em.solid;
    it.reward = em.reward; it.broken = false;
    if (it.el) {
      it.el.className = 'hg-label bad exclusive';
      it.el.innerHTML = '<span class="dot"></span>' + it.label + '<small>J</small>';
    }
    return;
  }
  if (good !== undefined) it.good = good;
  var kind = pickKind(it.good);
  var meta = makeItemMeta(kind);
  it.kind = kind; it.label = meta.label; it.r = meta.r; it.h = meta.h; it.solid = meta.solid;
  it.exclusive = false; it.reward = 1;
  it.broken = false;
  if (it.el) {
    it.el.className = 'hg-label ' + (it.good ? 'good' : 'bad');
    it.el.innerHTML = '<span class="dot"></span>' + it.label + '<small>J</small>';
  }
}
function updateItems(now) {
  var changed = false;
  for (var i = 0; i < ITEMS.length; i++) {
    var it = ITEMS[i];
    if (it.broken && now >= it.respawnAt) {
      placeItem(it, Math.random() < 0.58);
      changed = true;
    } else if (!it.broken && Math.hypot(it.x - G.x, it.y - G.y) > 38) {
      var oldKind = it.kind;
      placeItem(it, it.good); // 远处未碎道具换到附近
      it.kind = oldKind;
      var meta = makeItemMeta(oldKind);
      it.label = meta.label; it.r = meta.r; it.h = meta.h; it.solid = meta.solid;
      if (it.el) it.el.innerHTML = '<span class="dot"></span>' + it.label + '<small>J</small>';
      changed = true;
    }
  }
  if (changed) {
    if (window.CatChaos) CatChaos.syncItems(ITEMS);
  }
}
/* ============================================================
   8b. 校园补给：小鱼干 / 猫薄荷 / 猫罐头（靠近自动拾取）
   ============================================================ */
var PICKUP_DEFS = {
  fish: { name: '小鱼干', color: '#ffd34e' },
  mint: { name: '猫薄荷', color: '#7cf2a0' },
  can:  { name: '猫罐头', color: '#ff9c6b' }
};
var PICKUPS = [];
var PICKUP_RESPAWN = 22000;
var PICKUP_KINDS = ['mint', 'fish', 'can', 'fish', 'fish'];
function pickupMesh(kind) {
  if (!catRenderer || !T) return null;
  var g = new T.Group();
  var mat;
  if (kind === 'fish') {
    mat = new T.MeshStandardMaterial({ color: 0xffc94d, emissive: 0x8a5a00, emissiveIntensity: 0.9, roughness: 0.35 });
    var body = new T.Mesh(new T.SphereGeometry(0.13, 10, 8), mat);
    body.scale.set(1.7, 0.85, 0.6);
    g.add(body);
    var tail = new T.Mesh(new T.ConeGeometry(0.09, 0.16, 4), mat);
    tail.rotation.z = Math.PI / 2; tail.position.x = -0.27;
    g.add(tail);
  } else if (kind === 'mint') {
    mat = new T.MeshStandardMaterial({ color: 0x66e08a, emissive: 0x1f7a3a, emissiveIntensity: 0.9, roughness: 0.4 });
    var leaf = new T.Mesh(new T.ConeGeometry(0.11, 0.3, 5), mat);
    leaf.scale.set(1, 1, 0.45); leaf.rotation.x = Math.PI / 2;
    g.add(leaf);
    var leaf2 = new T.Mesh(new T.ConeGeometry(0.11, 0.3, 5), mat);
    leaf2.scale.set(1, 1, 0.45); leaf2.position.z = -0.04; leaf2.rotation.x = Math.PI / 2; leaf2.rotation.z = 2.2;
    g.add(leaf2);
  } else {
    mat = new T.MeshStandardMaterial({ color: 0xff9c6b, emissive: 0x7a2f0a, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.2 });
    var can = new T.Mesh(new T.CylinderGeometry(0.11, 0.11, 0.18, 12), mat);
    can.rotation.x = Math.PI / 2;
    g.add(can);
  }
  /* 底部发光圆环（XY 平面水平贴地，世界是 Z-up）。 */
  var ringCol = kind === 'mint' ? 0x7cf2a0 : (kind === 'can' ? 0xffa07a : 0xffd76a);
  var ring = new T.Mesh(new T.RingGeometry(0.24, 0.34, 20), new T.MeshBasicMaterial({ color: ringCol, transparent: true, opacity: 0.55, depthWrite: false, side: T.DoubleSide }));
  g.add(ring);
  return g;
}
function placePickup(pk, now) {
  for (var t = 0; t < 40; t++) {
    var a = Math.random() * PI * 2, r = 5.5 + Math.random() * 12;
    var x = G.x + Math.sin(a) * r, y = G.y + Math.cos(a) * r;
    if (!walkablePoint(x, y) || !hasClearSight(G.x, G.y, x, y)) continue;
    if (vehicleBlockAt(x, y, baseHeight(x, y))) continue;
    var ok = true;
    for (var i = 0; i < ITEMS.length; i++) {
      var it = ITEMS[i];
      if (!it.broken && Math.hypot(it.x - x, it.y - y) < it.r + 0.8) { ok = false; break; }
    }
    if (!ok) continue;
    for (var j = 0; j < PICKUPS.length; j++) {
      var o = PICKUPS[j];
      if (o !== pk && o.active && Math.hypot(o.x - x, o.y - y) < 3.0) { ok = false; break; }
    }
    if (!ok) continue;
    pk.x = x; pk.y = y; pk.z = baseHeight(x, y);
    return true;
  }
  pk.x = G.x + 3.0; pk.y = G.y + 3.0; pk.z = baseHeight(pk.x, pk.y);
  return false;
}
function seedPickups() {
  if (!catRenderer) return;
  if (!PICKUPS.length) {
    for (var i = 0; i < PICKUP_KINDS.length; i++) {
      var mesh = pickupMesh(PICKUP_KINDS[i]);
      if (!mesh) continue;
      if (catRenderer.scene) catRenderer.scene.add(mesh);
      PICKUPS.push({ kind: PICKUP_KINDS[i], x: 0, y: 0, z: 0, active: true, respawnAt: 0, mesh: mesh, phase: Math.random() * 6 });
    }
  }
  for (var k = 0; k < PICKUPS.length; k++) {
    PICKUPS[k].active = true; PICKUPS[k].respawnAt = 0;
    placePickup(PICKUPS[k], performance.now());
  }
}
function collectPickup(pk, now) {
  pk.active = false; pk.respawnAt = now + PICKUP_RESPAWN;
  var def = PICKUP_DEFS[pk.kind];
  if (pk.kind === 'fish') {
    var ff = 4 + Math.floor(Math.random() * 3);
    G.fish += ff; G.merit += 1;
    toast('拾取「' + def.name + '」 · 小鱼干 +' + ff);
  } else if (pk.kind === 'mint') {
    G.mintUntil = now + 12000;
    G.stamina = Math.min(100, G.stamina + 25);
    toast('拾取「猫薄荷」· 12 秒内移动加速，冲刺/攀爬体力消耗减半');
  } else {
    G.health = Math.min(100, G.health + 30);
    G.stamina = 100;
    toast('拾取「猫罐头」· 生命 +30 · 体力回满');
  }
  pickupChime();
  missionEvent('pickup');
  renderHud(true);
}
function updatePickups(dt, now) {
  for (var i = 0; i < PICKUPS.length; i++) {
    var pk = PICKUPS[i];
    if (!pk.active) {
      if (pk.mesh) pk.mesh.visible = false;
      if (now >= pk.respawnAt) { pk.active = true; placePickup(pk, now); pk.phase = Math.random() * 6; }
      continue;
    }
    var d = Math.hypot(pk.x - G.x, pk.y - G.y);
    if (d > 42 || Math.abs(pk.z - G.z) > 8) { placePickup(pk, now); pk.phase = Math.random() * 6; }
    if (d < 1.15 && Math.abs(pk.z - G.z) < 2.2) { collectPickup(pk, now); continue; }
    if (pk.mesh) {
      pk.mesh.visible = true;
      pk.mesh.position.set(pk.x, pk.y, pk.z + 0.55 + Math.sin(now / 420 + pk.phase) * 0.09);
      pk.mesh.rotation.z = now * 0.0018 + pk.phase;
    }
  }
}
/* ============================================================
   8c. 新玩法：集齐零件在环岛拼装飞机 & 隐藏奶蛙坐骑
   ============================================================ */
var PLANE_PARTS_DEFS = [
  { id: 'wing', name: '机翼', hint: '牌坊环岛东北侧', x: -120, y: -512 },
  { id: 'engine', name: '引擎', hint: '牌坊环岛西南侧', x: -146, y: -532 },
  { id: 'tail', name: '尾翼', hint: '牌坊环岛东南侧', x: -122, y: -538 }
];
var PLANE_PARTS = [];
var PLANE = {
  built: false, x: PLANE_HOME.x, y: PLANE_HOME.y, z: 0, yaw: 90, speed: 0, vz: 0,
  airborne: false, bank: 0, pitch: 0, propAngle: 0, mesh: null, prop: null, padMesh: null,
  seatY: 0.16, seatZ: 1.00, assembledAt: 0, lowWarnT: 0, autoCamT: 0
};
var FROG = {
  x: FROG_HOME.x, y: FROG_HOME.y, z: 0, yaw: 120, mesh: null, laughT: 2.5, laughBurst: 0,
  nearNotified: false, rideDist: 0, stepT: 0, _rideMission: false, bounce: 0
};
function walkableSnap(x, y) {
  if (walkablePoint(x, y)) return [x, y];
  for (var r = 1.0; r <= 30; r += 1.0) {
    for (var a = 0; a < 20; a++) {
      var ang = a / 20 * Math.PI * 2;
      var nx = x + Math.sin(ang) * r, ny = y + Math.cos(ang) * r;
      if (walkablePoint(nx, ny)) return [nx, ny];
    }
  }
  return [x, y];
}
function fMat(col, opts) {
  var o = { color: col, roughness: 0.62, metalness: 0.08 };
  if (opts) for (var k in opts) o[k] = opts[k];
  return new T.MeshStandardMaterial(o);
}
function fMesh(geo, mat) { var m = new T.Mesh(geo, mat); m.frustumCulled = false; return m; }

function buildPartMesh(def) {
  if (!catRenderer || !T) return null;
  var g = new T.Group();
  var glow = fMat(0xffd45e, { emissive: 0xb47a12, emissiveIntensity: 1.0, roughness: 0.35, metalness: 0.25 });
  var red = fMat(0xf2604a, { emissive: 0x7a1f14, emissiveIntensity: 0.7, roughness: 0.4 });
  var dark = fMat(0x3a3d47, { roughness: 0.45, metalness: 0.45 });
  if (def.id === 'wing') {
    var w = fMesh(new T.BoxGeometry(1.15, 0.30, 0.06), glow); w.position.z = 0.05; g.add(w);
    var stripe = fMesh(new T.BoxGeometry(1.18, 0.07, 0.068), red); stripe.position.set(0, 0.10, 0.05); g.add(stripe);
    var tip = fMesh(new T.SphereGeometry(0.15, 10, 8), glow); tip.scale.set(0.8, 1, 0.5); tip.position.set(0.57, 0, 0.05); g.add(tip);
  } else if (def.id === 'engine') {
    var cowl = fMesh(new T.CylinderGeometry(0.24, 0.20, 0.42, 14), red); cowl.rotation.x = Math.PI / 2; cowl.position.z = 0.06; g.add(cowl);
    var hub = fMesh(new T.ConeGeometry(0.11, 0.20, 10), dark); hub.rotation.x = Math.PI / 2; hub.position.set(0, 0.30, 0.06); g.add(hub);
    var blade1 = fMesh(new T.BoxGeometry(0.07, 0.04, 0.78), dark); blade1.position.set(0, 0.34, 0.06); g.add(blade1);
    var blade2 = fMesh(new T.BoxGeometry(0.78, 0.04, 0.07), dark); blade2.position.set(0, 0.34, 0.06); g.add(blade2);
  } else {
    var fin = fMesh(new T.BoxGeometry(0.07, 0.52, 0.62), red); fin.position.z = 0.32; g.add(fin);
    var stab = fMesh(new T.BoxGeometry(1.05, 0.26, 0.06), glow); stab.position.z = 0.06; g.add(stab);
    var tip2 = fMesh(new T.SphereGeometry(0.13, 10, 8), red); tip2.position.set(0, 0, 0.66); g.add(tip2);
  }
  var ring = new T.Mesh(new T.RingGeometry(0.42, 0.58, 24), new T.MeshBasicMaterial({ color: 0xffd45e, transparent: true, opacity: 0.6, depthWrite: false, side: T.DoubleSide }));
  g.add(ring);
  return g;
}
function buildPadMesh() {
  if (!catRenderer || !T) return null;
  var g = new T.Group();
  var ring = new T.Mesh(new T.RingGeometry(2.4, 3.05, 30), new T.MeshBasicMaterial({ color: 0xffd45e, transparent: true, opacity: 0.5, depthWrite: false, side: T.DoubleSide }));
  g.add(ring);
  var ring2 = new T.Mesh(new T.RingGeometry(0.9, 1.15, 22), new T.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.55, depthWrite: false, side: T.DoubleSide }));
  g.add(ring2);
  /* 十字记号：提示这是拼装点 */
  var bar1 = new T.Mesh(new T.PlaneGeometry(0.22, 2.2), new T.MeshBasicMaterial({ color: 0xffd45e, transparent: true, opacity: 0.6, depthWrite: false, side: T.DoubleSide }));
  g.add(bar1);
  var bar2 = bar1.clone(); bar2.rotation.z = Math.PI / 2; g.add(bar2);
  return g;
}
function buildPlaneMesh() {
  if (!catRenderer || !T) return null;
  var g = new T.Group();
  var red = fMat(0xef5b43, { roughness: 0.42, metalness: 0.15 });
  var cream = fMat(0xffdf8c, { roughness: 0.5, metalness: 0.08 });
  var dark = fMat(0x33363f, { roughness: 0.45, metalness: 0.4 });
  var cyan = fMat(0x9fe8f0, { roughness: 0.22, metalness: 0.05, emissive: 0x24505a, emissiveIntensity: 0.6 });
  function add(geo, mat, x, y, z) { var m = fMesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; }
  /* 机身（沿 +Y 向前，+Z 向上） */
  var fus = add(new T.CylinderGeometry(0.36, 0.30, 2.9, 16), red, 0, 0.1, 1.02); fus.rotation.x = Math.PI / 2;
  var nose = add(new T.CylinderGeometry(0.37, 0.37, 0.34, 16), cream, 0, 1.66, 1.02); nose.rotation.x = Math.PI / 2;
  var belly = add(new T.SphereGeometry(0.32, 14, 10), cream, 0, 0.15, 0.72); belly.scale.set(1, 2.0, 0.55);
  /* 座舱 */
  var pit = add(new T.SphereGeometry(0.30, 14, 10), dark, 0, 0.22, 1.26); pit.scale.set(1, 1.15, 0.35);
  add(new T.TorusGeometry(0.32, 0.055, 8, 18), cyan, 0, 0.22, 1.33);
  /* 主翼 */
  add(new T.BoxGeometry(4.8, 0.86, 0.11), cream, 0, 0.34, 1.06);
  add(new T.BoxGeometry(4.82, 0.14, 0.12), red, 0, 0.56, 1.06);
  add(new T.BoxGeometry(4.82, 0.14, 0.12), red, 0, 0.12, 1.06);
  add(new T.SphereGeometry(0.30, 12, 10), cream, -2.40, 0.34, 1.06).scale.set(0.6, 1.45, 0.22);
  add(new T.SphereGeometry(0.30, 12, 10), cream, 2.40, 0.34, 1.06).scale.set(0.6, 1.45, 0.22);
  /* 尾翼 */
  add(new T.BoxGeometry(1.65, 0.52, 0.08), cream, 0, -1.42, 1.22);
  add(new T.BoxGeometry(0.08, 0.66, 0.66), red, 0, -1.44, 1.55);
  add(new T.SphereGeometry(0.14, 10, 8), cream, 0, -1.52, 1.88).scale.set(0.6, 1.6, 0.7);
  /* 螺旋桨 */
  var prop = new T.Group();
  prop.position.set(0, 1.98, 1.02);
  var hub = fMesh(new T.ConeGeometry(0.11, 0.26, 12), dark); hub.rotation.x = Math.PI / 2; prop.add(hub);
  var b1 = fMesh(new T.BoxGeometry(0.11, 0.05, 1.56), dark); b1.position.y = 0.08; prop.add(b1);
  var b2 = fMesh(new T.BoxGeometry(1.56, 0.05, 0.11), cream); b2.position.y = 0.08; prop.add(b2);
  var tipA = fMesh(new T.SphereGeometry(0.055, 8, 6), cyan); tipA.position.set(0, 0.08, 0.78); prop.add(tipA);
  var tipB = fMesh(new T.SphereGeometry(0.055, 8, 6), cyan); tipB.position.set(0, 0.08, -0.78); prop.add(tipB);
  g.add(prop);
  g.userData.prop = prop;
  /* 起落架 */
  [-0.82, 0.82].forEach(function (sx) {
    add(new T.CylinderGeometry(0.04, 0.04, 0.5, 8), dark, sx, -0.38, 0.62);
    var wheel = add(new T.CylinderGeometry(0.17, 0.17, 0.12, 14), dark, sx, -0.38, 0.37); wheel.rotation.z = Math.PI / 2;
  });
  add(new T.CylinderGeometry(0.04, 0.04, 0.42, 8), dark, 0, 1.05, 0.62);
  var fwheel = add(new T.CylinderGeometry(0.14, 0.14, 0.10, 14), dark, 0, 1.05, 0.38); fwheel.rotation.z = Math.PI / 2;
  return g;
}
function buildFrogMesh() {
  if (!catRenderer || !T) return null;
  var g = new T.Group();
  var yellow = fMat(0xf2cf4e, { roughness: 0.8 });
  var cream = fMat(0xf8ebac, { roughness: 0.85 });
  var olive = fMat(0xb99d35, { roughness: 0.82 });
  var eyeMat = fMat(0xb8c96a, { roughness: 0.4 });
  var pupilMat = fMat(0x121212, { roughness: 0.22 });
  var mouthMat = fMat(0x6b5722, { roughness: 0.6 });
  /* No.00 奶蛙：梨形高个身体、奶油肚皮、浅绿圈大眼、小嘴、橄榄黄短手捧肚、短腿大脚 */
  var prof = [[0.16, 0.10], [0.36, 0.22], [0.49, 0.48], [0.52, 0.72], [0.47, 0.98], [0.38, 1.20], [0.27, 1.38], [0.13, 1.48], [0.0, 1.50]].map(function (p) { return new T.Vector2(p[0], p[1]); });
  var bodyGeo = new T.LatheGeometry(prof, 26);
  bodyGeo.rotateX(Math.PI / 2);
  var body = fMesh(bodyGeo, yellow); body.scale.set(1, 1.02, 1); g.add(body);
  var belly = fMesh(new T.SphereGeometry(0.34, 16, 12), cream);
  belly.scale.set(0.95, 0.42, 1.38); belly.position.set(0, 0.38, 0.70); g.add(belly);
  var eyes = [];
  [-1, 1].forEach(function (sgn) {
    var eg = new T.Group(); eg.position.set(sgn * 0.21, 0.26, 1.44);
    var ball = fMesh(new T.SphereGeometry(0.175, 16, 12), eyeMat); eg.add(ball);
    var pup = fMesh(new T.SphereGeometry(0.085, 12, 10), pupilMat); pup.position.set(sgn * 0.012, 0.135, 0); pup.scale.set(1, 0.7, 1); eg.add(pup);
    g.add(eg); eyes.push(eg);
  });
  var mGeo = new T.TorusGeometry(0.20, 0.012, 6, 14, Math.PI * 0.52);
  mGeo.rotateZ(-Math.PI / 2 - Math.PI * 0.26); mGeo.rotateX(Math.PI / 2);
  var mouth = fMesh(mGeo, mouthMat); mouth.position.set(0, 0.45, 1.12); g.add(mouth);
  function makeArm(sgn) {
    var ag = new T.Group(); ag.position.set(sgn * 0.44, 0.20, 1.02);
    var upper = fMesh(new T.CylinderGeometry(0.085, 0.095, 0.34, 10), olive);
    upper.rotation.x = Math.PI / 2.4; upper.rotation.z = sgn * 0.5; upper.position.set(-sgn * 0.10, 0.14, -0.14); ag.add(upper);
    var hand = fMesh(new T.SphereGeometry(0.13, 12, 10), olive); hand.scale.set(1, 0.8, 1.05); hand.position.set(-sgn * 0.16, 0.26, -0.24); ag.add(hand);
    for (var ti = -1; ti <= 1; ti++) {
      var finger = fMesh(new T.SphereGeometry(0.045, 8, 6), olive);
      finger.position.set(-sgn * 0.14 + ti * 0.065, 0.345, -0.29); ag.add(finger);
    }
    return ag;
  }
  var armL = makeArm(-1), armR = makeArm(1); g.add(armL); g.add(armR);
  function makeLeg(sgn) {
    var lg = new T.Group(); lg.position.set(sgn * 0.24, -0.02, 0.30);
    var leg = fMesh(new T.CylinderGeometry(0.115, 0.13, 0.30, 10), yellow); leg.position.z = -0.15; lg.add(leg);
    var foot = fMesh(new T.SphereGeometry(0.16, 14, 10), olive); foot.scale.set(1.35, 1.75, 0.42); foot.position.set(0, 0.10, -0.29); lg.add(foot);
    for (var ti = -1; ti <= 1; ti++) {
      var toe = fMesh(new T.SphereGeometry(0.052, 8, 6), olive);
      toe.position.set(ti * 0.085, 0.315, -0.335); lg.add(toe);
    }
    return lg;
  }
  var legL = makeLeg(-1), legR = makeLeg(1); g.add(legL); g.add(legR);
  g.userData = { body: body, belly: belly, eyes: eyes, armL: armL, armR: armR, legL: legL, legR: legR };
  return g;
}
function seedFun() {
  if (!catRenderer) return;
  var fp = walkableSnap(FROG_HOME.x, FROG_HOME.y);
  FROG.x = fp[0]; FROG.y = fp[1]; FROG.z = baseHeight(FROG.x, FROG.y); FROG.yaw = 120;
  FROG.laughT = 2.5; FROG.laughBurst = 0; FROG.nearNotified = false; FROG.rideDist = 0; FROG.stepT = 0; FROG._rideMission = false;
  if (!FROG.mesh) {
    FROG.mesh = buildFrogMesh();
    if (FROG.mesh && catRenderer.scene) catRenderer.scene.add(FROG.mesh);
  }
  if (FROG.mesh) {
    FROG.mesh.visible = true;
    FROG.mesh.position.set(FROG.x, FROG.y, FROG.z);
    FROG.mesh.rotation.z = -FROG.yaw * RAD;
  }
  PLANE.built = false; PLANE.airborne = false; PLANE.speed = 0; PLANE.vz = 0; PLANE.yaw = 90; PLANE.bank = 0; PLANE.pitch = 0; PLANE.lowWarnT = 0;
  var pp = walkableSnap(PLANE_HOME.x, PLANE_HOME.y);
  PLANE.x = pp[0]; PLANE.y = pp[1]; PLANE.z = baseHeight(PLANE.x, PLANE.y);
  if (PLANE.mesh) PLANE.mesh.visible = false;
  if (!PLANE.padMesh) {
    PLANE.padMesh = buildPadMesh();
    if (PLANE.padMesh && catRenderer.scene) catRenderer.scene.add(PLANE.padMesh);
  }
  if (PLANE.padMesh) { PLANE.padMesh.visible = false; PLANE.padMesh.position.set(PLANE.x, PLANE.y, PLANE.z + 0.06); }
  G.parts = { wing: false, engine: false, tail: false };
  G.planeBuilt = false; G.planeGrounded = true; G.onFrog = false; G.pilot = false; G.frogFound = false;
  G.sprintExhausted = false; G.sprintLock = false; G.sprintRegenT = 0;
  if (!PLANE_PARTS.length) {
    for (var i = 0; i < PLANE_PARTS_DEFS.length; i++) {
      var def = PLANE_PARTS_DEFS[i];
      var mesh = buildPartMesh(def);
      if (mesh && catRenderer.scene) catRenderer.scene.add(mesh);
      PLANE_PARTS.push({ id: def.id, name: def.name, hint: def.hint, x: 0, y: 0, z: 0, collected: false, mesh: mesh, phase: i * 2.1 });
    }
  }
  for (var j = 0; j < PLANE_PARTS.length; j++) {
    var pt = PLANE_PARTS[j];
    pt.collected = false;
    var snap = walkableSnap(PLANE_PARTS_DEFS[j].x, PLANE_PARTS_DEFS[j].y);
    pt.x = snap[0]; pt.y = snap[1]; pt.z = baseHeight(pt.x, pt.y);
    if (pt.mesh) pt.mesh.visible = true;
  }
}
function partCount() { return (G.parts.wing ? 1 : 0) + (G.parts.engine ? 1 : 0) + (G.parts.tail ? 1 : 0); }
function allPartsCollected() { return !!(G.parts.wing && G.parts.engine && G.parts.tail); }
function collectPart(pt) {
  if (pt.collected) return;
  pt.collected = true; G.parts[pt.id] = true;
  if (pt.mesh) pt.mesh.visible = false;
  pickupChime();
  var cnt = partCount();
  toast('获得飞机零件「' + pt.name + '」 (' + cnt + '/3)');
  missionEvent('part');
  if (cnt >= 3) {
    showBanner('零件集齐！', '去牌坊门前的环岛拼装你的小飞机');
    toast('飞机零件集齐！去牌坊门前的环岛拼装飞机吧');
  }
  renderHud(true);
}
function assemblePlane() {
  if (G.planeBuilt) return;
  G.planeBuilt = true; PLANE.built = true;
  if (!PLANE.mesh) {
    PLANE.mesh = buildPlaneMesh();
    if (PLANE.mesh && catRenderer && catRenderer.scene) {
      catRenderer.scene.add(PLANE.mesh);
      PLANE.prop = PLANE.mesh.userData.prop;
    }
  }
  PLANE.airborne = false; PLANE.speed = 0; PLANE.vz = 0; PLANE.yaw = 90; PLANE.bank = 0; PLANE.pitch = 0;
  PLANE.z = baseHeight(PLANE.x, PLANE.y);
  PLANE.assembledAt = performance.now();
  pickupChime(); boostWhoosh();
  showBanner('飞机拼装完成！', '靠近按 R 登机 · W 油门 · Space 起飞 · A/D 转向 · Shift 加速');
  toast('飞机在环岛拼装完成！靠近按 R 登机');
  missionEvent('plane');
  renderHud(true);
}
function startPilot() {
  if (!PLANE.built || G.pilot) return;
  if (G.riding) endRide(true);
  if (G.onFrog) return;
  if (G.climbing) return;
  if (Math.hypot(PLANE.x - G.x, PLANE.y - G.y) > 5.2) { toast('走近环岛旁的飞机再按 R 登机'); return; }
  if (Math.abs(PLANE.z - G.z) > 3.2) { toast('先走到飞机旁边'); return; }
  G.pilot = true; G.vx = G.vy = G.vz = 0; G.speed = 0; G.grounded = true; G.gliding = false; G.climbing = false; G.sprinting = false;
  G.x = PLANE.x; G.y = PLANE.y; G.z = PLANE.z; G.yaw = PLANE.yaw;
  PLANE.airborne = false; PLANE.speed = 0; PLANE.vz = 0;
  G.camYaw = PLANE.yaw; G.camDistTarget = 5.8; G.pitch = 16 * RAD;
  G.lastDragAt = -1e9;
  toast('登机成功 · 按住 W 加速到 6m/s 以上，再按 Space 起飞');
  renderHud(true); refreshRideButtons();
}
function exitPilot() {
  if (!G.pilot) return;
  if (PLANE.airborne && (PLANE.z - baseHeight(PLANE.x, PLANE.y) > 1.8 || Math.abs(PLANE.speed) > 3.5)) {
    toast('空中不能下机，减速并按 S 降落到地面');
    return;
  }
  G.pilot = false; PLANE.speed = 0; PLANE.vz = 0; PLANE.airborne = false; PLANE.bank = 0; PLANE.pitch = 0;
  var best = null;
  for (var a = 0; a < 12; a++) {
    var ang = a / 12 * Math.PI * 2;
    var x = PLANE.x + Math.sin(ang) * 2.6, y = PLANE.y + Math.cos(ang) * 2.6;
    if (walkablePoint(x, y)) { best = [x, y]; break; }
  }
  if (!best) best = [PLANE.x, PLANE.y];
  G.x = best[0]; G.y = best[1]; G.z = groundAt(G.x, G.y, PLANE.z + 0.5);
  G.vx = G.vy = G.vz = 0; G.grounded = true; G.onRoof = false;
  G.camDistTarget = 4.0;
  toast('已下机'); refreshRideButtons();
}
function takeOff() {
  if (PLANE.airborne || !G.pilot) return;
  PLANE.airborne = true; PLANE.vz = 3.2; PLANE.speed = Math.max(PLANE.speed, 7.2);
  G.grounded = false;
  boostWhoosh();
  showBanner('起飞！', 'Space 拉升 · S 俯冲/减速 · A/D 转向 · Shift 加速 · R 下机');
  toast('起飞成功！');
  missionEvent('plane');
}
function updatePlaneMove(dt, rawF, rawR, shifting) {
  var throttle = clamp(rawF, -1, 1), steer = clamp(rawR, -1, 1);
  var terrain = Math.max(baseHeight(PLANE.x, PLANE.y), roofAt(PLANE.x, PLANE.y) || -999);
  if (!PLANE.airborne) {
    var accel;
    if (throttle > 0.05) accel = 5.2 * throttle;
    else if (throttle < -0.05) accel = PLANE.speed > 0.5 ? -8.0 : -2.2;
    else accel = -Math.sign(PLANE.speed) * 2.4;
    PLANE.speed = clamp(PLANE.speed + accel * dt, -2.2, shifting ? 10.5 : 8.6);
    if (Math.abs(throttle) <= 0.05 && Math.abs(PLANE.speed) < 0.15) PLANE.speed = 0;
    var yawRate = steer * 78 * dt * clamp(Math.abs(PLANE.speed) / 4.2, 0, 1) * (PLANE.speed < 0 ? -1 : 1);
    PLANE.yaw = ((PLANE.yaw + yawRate) % 360 + 360) % 360;
    var ry = PLANE.yaw * RAD, hx = Math.sin(ry), hy = Math.cos(ry);
    if (Math.abs(PLANE.speed) > 0.02) {
      var nx = PLANE.x + hx * PLANE.speed * dt, ny = PLANE.y + hy * PLANE.speed * dt;
      if (canMoveTo(nx, ny, terrain, hx, hy)) { PLANE.x = nx; PLANE.y = ny; }
      else if (canMoveTo(nx, PLANE.y, terrain, hx, 0)) { PLANE.x = nx; PLANE.speed *= 0.92; }
      else if (canMoveTo(PLANE.x, ny, terrain, 0, hy)) { PLANE.y = ny; PLANE.speed *= 0.92; }
      else { PLANE.speed *= 0.35; }
    }
    PLANE.z = groundAt(PLANE.x, PLANE.y, PLANE.z + 0.6);
    PLANE.bank = lerp(PLANE.bank, 0, Math.min(1, dt * 6));
    PLANE.pitch = lerp(PLANE.pitch, 0, Math.min(1, dt * 6));
    if (throttle > 0.05 && PLANE.speed > 6.2 && keys[' ']) takeOff();
  } else {
    /* 飞行：W 加速 / S 减速俯冲 / Space 拉升 / Shift 加速；松开油门缓慢下沉。 */
    var top = shifting ? 19.0 : 13.6, minSp = 4.6, targetSp;
    if (throttle > 0.05) targetSp = top;
    else if (throttle < -0.05) targetSp = minSp;
    else targetSp = clamp(PLANE.speed, minSp, 11.5);
    PLANE.speed += (targetSp - PLANE.speed) * Math.min(1, dt * (throttle > 0.05 ? 1.6 : 1.3));
    var turn = steer * 68 * dt * clamp(PLANE.speed / 12, 0.35, 1);
    PLANE.yaw = ((PLANE.yaw + turn) % 360 + 360) % 360;
    var targetVz = -0.85;
    if (keys[' '] || G.touchJump) targetVz = 3.8;
    if (throttle < -0.05) targetVz = -3.2;
    PLANE.vz += (targetVz - PLANE.vz) * Math.min(1, dt * 2.4);
    var ry2 = PLANE.yaw * RAD, fx = Math.sin(ry2), fy = Math.cos(ry2);
    var nx2 = PLANE.x + fx * PLANE.speed * dt, ny2 = PLANE.y + fy * PLANE.speed * dt;
    var nz2 = PLANE.z + PLANE.vz * dt;
    var rh2 = roofAt(nx2, ny2);
    if (rh2 !== null && PLANE.z < rh2 - 0.2 && nz2 < rh2 - 0.2) {
      PLANE.speed *= 0.45; PLANE.vz = Math.max(PLANE.vz, 2.4); PLANE.z += 0.5;
      if (PLANE.lowWarnT <= 0) { toast('差点撞上建筑，拉起！'); PLANE.lowWarnT = 1.2; }
    } else {
      PLANE.x = nx2; PLANE.y = ny2; PLANE.z = Math.min(nz2, 72);
    }
    var terr2 = Math.max(baseHeight(PLANE.x, PLANE.y), roofAt(PLANE.x, PLANE.y) || -999);
    if (PLANE.z < terr2 + 0.06) {
      PLANE.z = terr2;
      if (PLANE.vz < -4.5) {
        PLANE.vz = 1.8; PLANE.speed *= 0.6;
        if (PLANE.lowWarnT <= 0) { toast('落地有点重，再稳稳降落一次'); PLANE.lowWarnT = 1.0; }
      } else {
        PLANE.airborne = false; PLANE.vz = 0; PLANE.pitch = 0; PLANE.bank = 0;
        toast('平稳落地');
      }
    }
    PLANE.bank = lerp(PLANE.bank, -steer * 0.5, Math.min(1, dt * 4));
    PLANE.pitch = lerp(PLANE.pitch, clamp(PLANE.vz * 0.12, -0.35, 0.32), Math.min(1, dt * 4));
  }
  if (PLANE.lowWarnT > 0) PLANE.lowWarnT -= dt;
  G.x = PLANE.x; G.y = PLANE.y; G.z = PLANE.z;
  G.yaw = PLANE.yaw; G.speed = Math.abs(PLANE.speed);
  G.vx = Math.sin(PLANE.yaw * RAD) * PLANE.speed; G.vy = Math.cos(PLANE.yaw * RAD) * PLANE.speed;
  G.sprinting = false; G.grounded = !PLANE.airborne; G.onRoof = false; G.gliding = false; G.vz = PLANE.vz;
  G.gait += dt * (2 + Math.abs(PLANE.speed) * 0.8);
  if (G.view === 3 && performance.now() - (G.lastDragAt || -1e9) > 700) {
    G.camYaw = ((G.camYaw + angleDiff(G.yaw, G.camYaw) * Math.min(1, dt * 1.9)) % 360 + 360) % 360;
  }
  updatePlaneAudio();
}
function startFrogRide() {
  if (G.onFrog || G.pilot || !G.running) return;
  if (G.riding) endRide(true);
  if (!G.grounded) { toast('落地后再靠近奶蛙'); return; }
  if (Math.hypot(FROG.x - G.x, FROG.y - G.y) > 4.6) { toast('再靠近奶蛙一点'); return; }
  G.onFrog = true; G.frogFound = true;
  G.x = FROG.x; G.y = FROG.y; G.z = FROG.z;
  G.vx = G.vy = G.vz = 0; G.speed = 0; G.grounded = true; G.climbing = false; G.gliding = false;
  FROG.rideDist = 0; FROG.laughBurst = 1.0; FROG._rideMission = false;
  frogLaugh(0.8);
  showBanner('奶蛙坐骑', 'WASD 移动 · Shift 狂奔 · Space 大跳 · R 下来');
  toast('你坐上了奶蛙的肩膀！WASD 带它走走吧');
  missionEvent('frog');
  renderHud(true); refreshRideButtons();
}
function endFrogRide() {
  if (!G.onFrog) return;
  G.onFrog = false;
  var best = null;
  for (var a = 0; a < 12; a++) {
    var ang = a / 12 * Math.PI * 2;
    var x = FROG.x + Math.sin(ang) * 1.7, y = FROG.y + Math.cos(ang) * 1.7;
    if (walkablePoint(x, y)) { best = [x, y]; break; }
  }
  if (!best) best = [FROG.x, FROG.y];
  G.x = best[0]; G.y = best[1]; G.z = groundAt(G.x, G.y, G.z + 0.5); G.grounded = true;
  G.vx = G.vy = G.vz = 0;
  toast('已从奶蛙肩上下来'); refreshRideButtons();
}
function updateFrogMove(dt, rawF, rawR, shifting, moving, inputX, inputY, mag, c) {
  var speedBase = (shifting ? 7.0 : 4.6) * (0.85 + 0.15 * (c.speed || 1));
  var tvx = 0, tvy = 0, acc = 0;
  if (moving) {
    var tyaw = Math.atan2(inputX, inputY) / RAD;
    G.yaw += angleDiff(tyaw, G.yaw) * Math.min(1, dt * 9);
    G.yaw = ((G.yaw % 360) + 360) % 360;
    var fx = Math.sin(G.yaw * RAD), fy = Math.cos(G.yaw * RAD);
    tvx = fx * speedBase * mag; tvy = fy * speedBase * mag; acc = G.grounded ? 14 : 5;
  } else acc = G.grounded ? 16 : 4;
  var k = Math.min(1, dt * acc);
  G.vx += (tvx - G.vx) * k; G.vy += (tvy - G.vy) * k;
  G.speed = Math.hypot(G.vx, G.vy);
  var steps = Math.max(1, Math.ceil(Math.max(Math.abs(G.vx * dt), Math.abs(G.vy * dt)) / 0.12));
  var sx = G.vx * dt / steps, sy = G.vy * dt / steps;
  for (var q = 0; q < steps; q++) {
    var nx = G.x + sx, ny = G.y + sy;
    if (canMoveTo(nx, ny, G.z, sx, sy)) { G.x = nx; G.y = ny; }
    else if (canMoveTo(nx, G.y, G.z, sx, 0)) { G.x = nx; G.vy *= 0.3; }
    else if (canMoveTo(G.x, ny, G.z, 0, sy)) { G.y = ny; G.vx *= 0.3; }
    else { G.vx *= 0.2; G.vy *= 0.2; break; }
  }
  if (G.grounded) {
    var gz = groundAt(G.x, G.y, G.z);
    if (gz < G.z - 0.28) { G.grounded = false; G.vz = 0; G.coyote = COYOTE; }
    else G.z = gz;
  }
  if (!G.grounded) {
    G.vz -= GRAV * dt;
    G.z += G.vz * dt;
    var lg = groundAt(G.x, G.y, G.z);
    if (G.vz <= 0 && G.z <= lg) { G.z = lg; G.vz = 0; G.grounded = true; G.landT = 0.2; }
  }
  if (G.jumpBuf > 0) G.jumpBuf = 0;
  if (G.landT > 0) G.landT -= dt;
  if (G.attackT > 0) G.attackT -= dt;
  if (G.attackCd > 0) G.attackCd -= dt;
  G.gait += dt * (2.4 + Math.abs(G.speed) * 2.2);
  FROG.x = G.x; FROG.y = G.y; FROG.z = G.z; FROG.yaw = G.yaw;
  G.onRoof = false;
  FROG.rideDist += Math.hypot(G.vx, G.vy) * dt;
  if (FROG.rideDist > 8 && !FROG._rideMission) { FROG._rideMission = true; missionEvent('frogride'); }
  if (G.grounded && Math.abs(G.speed) > 1.0) {
    FROG.stepT += dt * (1.4 + Math.abs(G.speed) * 0.5);
    if (FROG.stepT > 0.85) { FROG.stepT = 0; frogLaugh(0.25); }
  }
  if (G.view === 3 && performance.now() - (G.lastDragAt || -1e9) > 700) {
    G.camYaw = ((G.camYaw + angleDiff(G.yaw, G.camYaw) * Math.min(1, dt * 1.6)) % 360 + 360) % 360;
  }
  G.sprinting = !!(shifting && moving && G.grounded);
}
function updateFun(dt, now) {
  if (!catRenderer) return;
  /* ---- 奶蛙：笑声线索、待机动画、提示 ---- */
  var fdist = Math.hypot(FROG.x - G.x, FROG.y - G.y);
  if (!G.onFrog) {
    if (fdist < 28) {
      FROG.laughT -= dt;
      if (FROG.laughT <= 0) {
        FROG.laughT = 3.4 + Math.random() * 1.8;
        FROG.laughBurst = 0.85;
        frogLaugh(clamp(1 - fdist / 32, 0.22, 0.82));
        if (!FROG.nearNotified) {
          FROG.nearNotified = true;
          toast('附近传来「哈哈哈」的笑声……树丛角落里好像藏着什么');
        }
      }
    }
  }
  if (FROG.laughBurst > 0) FROG.laughBurst -= dt;
  if (FROG.mesh) {
    var fm = FROG.mesh, fu = fm.userData, mounted = G.onFrog;
    fm.position.set(FROG.x, FROG.y, FROG.z);
    fm.rotation.z = -FROG.yaw * RAD;
    var spd = mounted ? Math.abs(G.speed) : 0;
    var laughing = (FROG.laughBurst || 0) > 0;
    var bounce = mounted ? Math.abs(Math.sin(G.gait)) * 0.07 * clamp(spd / 4, 0, 1) : 0;
    var giggle = laughing ? Math.abs(Math.sin(now * 0.024)) * 0.04 : 0;
    FROG.bounce = bounce + giggle;
    fm.position.z = FROG.z + bounce + giggle;
    if (fu.body) fu.body.scale.z = 1 + (laughing ? Math.sin(now * 0.05) * 0.018 : 0);
    if (fu.belly) fu.belly.scale.z = 1.38 + (laughing ? Math.sin(now * 0.03) * 0.06 : Math.sin(now * 0.003) * 0.02);
    if (fu.eyes) {
      var bl = (Math.sin(now * 0.0011 + 2.1) > 0.985) ? 0.15 : (laughing ? 0.55 : 1);
      for (var ei = 0; ei < fu.eyes.length; ei++) fu.eyes[ei].scale.z = bl;
    }
    if (fu.armL) {
      fu.armL.rotation.x = laughing ? Math.sin(now * 0.025) * 0.22 : (mounted ? Math.sin(G.gait) * 0.18 : 0);
      fu.armR.rotation.x = laughing ? Math.sin(now * 0.025 + 0.6) * 0.22 : (mounted ? -Math.sin(G.gait) * 0.18 : 0);
    }
    if (fu.legL) {
      var lsw = mounted ? Math.sin(G.gait) * 0.5 * clamp(spd / 3, 0, 1) : 0;
      fu.legL.rotation.x = lsw; fu.legR.rotation.x = -lsw;
    }
  }
  /* ---- 飞机零件 / 拼装点 / 飞机同步 ---- */
  if (!G.pilot) {
    for (var i = 0; i < PLANE_PARTS.length; i++) {
      var pt = PLANE_PARTS[i];
      if (pt.collected) { if (pt.mesh) pt.mesh.visible = false; continue; }
      if (pt.mesh) {
        pt.mesh.visible = true;
        pt.mesh.position.set(pt.x, pt.y, pt.z + 1.05 + Math.sin(now / 480 + pt.phase) * 0.12);
        pt.mesh.rotation.z = now * 0.0014 + pt.phase;
      }
      if (G.running && !G.planeBuilt && Math.hypot(pt.x - G.x, pt.y - G.y) < 1.7 && Math.abs(pt.z - G.z) < 2.8) collectPart(pt);
    }
    if (G.running && !G.planeBuilt && allPartsCollected() && G.grounded) {
      if (Math.hypot(PLANE.x - G.x, PLANE.y - G.y) < 5.6 && Math.abs(PLANE.z - G.z) < 3.2) assemblePlane();
    }
  } else {
    for (var i2 = 0; i2 < PLANE_PARTS.length; i2++) if (!PLANE_PARTS[i2].collected && PLANE_PARTS[i2].mesh) PLANE_PARTS[i2].mesh.visible = false;
  }
  if (PLANE.padMesh) {
    PLANE.padMesh.visible = !G.planeBuilt && allPartsCollected();
    if (PLANE.padMesh.visible) {
      PLANE.padMesh.position.set(PLANE.x, PLANE.y, PLANE.z + 0.06);
      PLANE.padMesh.rotation.z = now * 0.0006;
    }
  }
  if (PLANE.mesh) {
    if (PLANE.built) {
      PLANE.mesh.visible = true;
      PLANE.mesh.position.set(PLANE.x, PLANE.y, PLANE.z);
      PLANE.mesh.rotation.set(PLANE.pitch, PLANE.bank, -PLANE.yaw * RAD);
      PLANE.propAngle += dt * (G.pilot ? 30 + Math.abs(PLANE.speed) * 2.0 : 1.2);
      if (PLANE.prop) PLANE.prop.rotation.y = PLANE.propAngle;
    } else {
      PLANE.mesh.visible = false;
    }
  }
}

/* ---------- 共享电动车：原版停车点 / 原版小蓝电动车模型 ---------- */
var VEHICLE_LABEL_H = 1.35;
function ensureOriginalModels() {
  return !!(window.SCAUModels && SCAUModels.ensure());
}
function seedVehicles() {
  VEHICLES = [];
  var modelsOk = ensureOriginalModels();
  var stops = (typeof rideStops !== 'undefined' && rideStops) ? rideStops : [];
  if (!stops.length) {
    var sp = getSpawns();
    stops = sp.map(function (s, i) { return ['站点' + (i + 1), i, s]; });
  }
  function addVehicle(typeKey, bx, by, rawYaw, stop, idx) {
    var type = BIKE_TYPES[typeKey];
    var yaw = ((rawYaw % 360) + 360) % 360;
    var ry = yaw * RAD;
    var side = typeKey === 'blue' ? -0.72 : 0.72;
    var x = bx + Math.cos(ry) * side, y = by - Math.sin(ry) * side;
    if (!walkablePoint(x, y)) return false;
    for (var vi = 0; vi < VEHICLES.length; vi++) {
      if (Math.hypot(VEHICLES[vi].x - x, VEHICLES[vi].y - y) < 1.15) return false;
    }
    var v = {
      kind: RIDE_KIND, name: type.name, color: type.color, paint: type.paint,
      x: x, y: y, z: baseHeight(x, y), yaw: yaw, hidden: false, broken: false,
      battery: 100, r: VEHICLE_R, h: 1.4, el: null, mesh: null, vehicle: true,
      home: idx, station: stop[1], stopLabel: stop[0]
    };
    if (modelsOk && window.SCAUModels) {
      v.mesh = SCAUModels.makeBikeMesh(type.color);
      if (v.mesh && catRenderer && catRenderer.scene) {
        v.mesh.visible = false;
        catRenderer.scene.add(v.mesh);
      }
    }
    VEHICLES.push(v);
    return true;
  }
  for (var i = 0; i < stops.length; i++) {
    var stop = stops[i];
    if (!stop || !stop[2]) continue;
    var bx = +stop[2][0], by = +stop[2][1];
    var rawYaw = +stop[2][2] || 0;
    if (!walkablePoint(bx, by)) {
      var nc = nearestNavClear(bx, by);
      bx = nc[0]; by = nc[1];
    }
    var before = VEHICLES.length;
    addVehicle('blue', bx, by, rawYaw, stop, i);
    addVehicle('yellow', bx, by, rawYaw, stop, i);
    if (VEHICLES.length === before) {
      /* 窄停车带只容得下一辆时，优先保留蓝车。 */
      var tmp = { blue: false, yellow: false };
      var rx = Math.cos(rawYaw * RAD), ryv = -Math.sin(rawYaw * RAD);
      (function () {
        var type = BIKE_TYPES.blue;
        if (!walkablePoint(bx, by)) return;
        var v = {
          kind: RIDE_KIND, name: type.name, color: type.color, paint: type.paint,
          x: bx, y: by, z: baseHeight(bx, by), yaw: ((rawYaw % 360) + 360) % 360,
          hidden: false, broken: false, battery: 100, r: VEHICLE_R, h: 1.4,
          el: null, mesh: null, vehicle: true, home: i, station: stop[1], stopLabel: stop[0]
        };
        if (modelsOk && window.SCAUModels) {
          v.mesh = SCAUModels.makeBikeMesh('blue');
          if (v.mesh && catRenderer && catRenderer.scene) { v.mesh.visible = false; catRenderer.scene.add(v.mesh); }
        }
        VEHICLES.push(v);
      })();
    }
  }
  rebuildVehicleLabels();
  G.nearestRide = nearestVehicle(6.0);
}
function rebuildVehicleLabels() {
  var box = $('hgVehicleLabels');
  if (!box) return;
  box.innerHTML = '';
  VEHICLES.forEach(function (v) {
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'hg-label veh ' + (v.color === 'yellow' ? 'veh-y' : 'veh-b');
    el.innerHTML = '<span class="dot"></span>' + v.name + '<small>骑</small>';
    el.onclick = function (e) { e.stopPropagation(); tryMountAt(v); };
    box.appendChild(el);
    v.el = el;
  });
}
function updateVehicleLabels(Pm, V) {
  for (var i = 0; i < VEHICLES.length; i++) {
    var v = VEHICLES[i], el = v.el;
    if (!el) continue;
    if (v.hidden || v.broken || v.occluded) { el.style.display = 'none'; continue; }
    var d = Math.hypot(v.x - G.x, v.y - G.y);
    if (d > 18) { el.style.display = 'none'; continue; }
    var p = projectPoint(Pm, V, [v.x, v.y, v.z + VEHICLE_LABEL_H]);
    if (!p || p[0] < -80 || p[0] > innerWidth + 80 || p[1] < -40 || p[1] > innerHeight + 40) {
      el.style.display = 'none'; continue;
    }
    el.style.display = 'flex';
    el.style.transform = 'translate(' + p[0].toFixed(0) + 'px,' + p[1].toFixed(0) + 'px) translate(-50%,-50%)';
    el.style.opacity = d < 9 ? '1' : '0.62';
  }
}
function nearestVehicle(maxDist) {
  var best = null, bd = maxDist || 6.0;
  for (var i = 0; i < VEHICLES.length; i++) {
    var v = VEHICLES[i];
    if (v.hidden || v.broken || v.occluded) continue;
    var d = Math.hypot(v.x - G.x, v.y - G.y);
    if (d < bd) { bd = d; best = v; }
  }
  return best;
}
function refreshRideButtons() {
  var vb = document.querySelector('#hgAbilities [data-act="view"]');
  if (vb) vb.innerHTML = '<span>视角</span><small>Q</small>';
  var sb = document.querySelector('#hgAbilities [data-act="stand"]');
  if (sb) sb.innerHTML = G.pilot ? '<span>下机</span><small>R</small>' : (G.onFrog ? '<span>下来</span><small>R</small>' : (G.riding ? '<span>下车</span><small>R</small>' : '<span>立</span><small>F</small>'));
  var ab = document.querySelector('#hgAbilities [data-act="attackBtn"]');
  if (ab) ab.innerHTML = (G.riding || G.pilot || G.onFrog) ? '<span>铃</span><small>J</small>' : '<span>拆</span><small>J</small>';
}
function startRide(veh) {
  if (!G.running || G.riding || !veh || veh.hidden) return;
  if (!G.grounded) { toast('落地后再上车'); return; }
  if (Math.hypot(veh.x - G.x, veh.y - G.y) > 6.2) { toast('走近共享电动车再骑'); return; }
  G.riding = veh;
  veh.hidden = true;
  veh.battery = (typeof veh.battery === 'number' ? veh.battery : 100);
  G.battery = veh.battery;
  G.x = veh.x; G.y = veh.y; G.z = veh.z; G.yaw = veh.yaw;
  G.vx = G.vy = G.vz = 0; G.grounded = true; G.coyote = 0; G.jumpBuf = 0; G.landT = 0;
  G.sprinting = false; G.attackT = 0; G.rideThrottle = 0;
  G.ridePrevDist = G.camDistTarget;
  G.camYaw = G.yaw; G.pitch = 12 * RAD;
  G.camDistTarget = 5.2; G.camDist = Math.max(G.camDist, 4.4);
  refreshRideButtons();
  updateCrosshair();
  renderHud(true);
  toast('骑上' + veh.name + ' · W 加速 · A/D 转向 · Shift 加速 · R 下车');
}
function endRide(force) {
  if (!G.riding) return;
  var veh = G.riding;
  if (!force && Math.abs(G.speed) > 2.2) { toast('先按 S 刹车再下车'); return; }
  var oldX = G.x, oldY = G.y, oldYaw = G.yaw;
  veh.x = oldX + Math.sin(oldYaw * RAD) * RIDE_SCOOTER_FWD;
  veh.y = oldY + Math.cos(oldYaw * RAD) * RIDE_SCOOTER_FWD;
  veh.z = groundAt(veh.x, veh.y, G.z); veh.yaw = oldYaw;
  veh.battery = G.battery; veh.hidden = false;
  G.riding = null;
  G.rideThrottle = 0;
  /* 下车时把猫放到车侧，避免和刚停下的车重叠。 */
  var yr = oldYaw * RAD;
  var side = Math.cos(yr) * 0.96, sideY = -Math.sin(yr) * 0.96;
  var cands = [[oldX + side, oldY + sideY], [oldX - side, oldY - sideY],
    [oldX - Math.sin(yr) * 1.1, oldY - Math.cos(yr) * 1.1]];
  for (var ci = 0; ci < cands.length; ci++) {
    var cx = cands[ci][0], cy = cands[ci][1];
    if (!walkablePoint(cx, cy)) continue;
    if (itemBlockAt(cx, cy, G.z) || vehicleBlockAt(cx, cy, G.z)) continue;
    G.x = cx; G.y = cy; break;
  }
  G.z = groundAt(G.x, G.y, G.z);
  G.vx = G.vy = G.vz = 0; G.grounded = true; G.sprinting = false;
  G.camDistTarget = clamp(G.ridePrevDist || 4.0, 2.2, 7.0);
  refreshRideButtons();
  updateCrosshair();
  renderHud(true);
  toast('从' + veh.name + '下车了');
}
function tryMountAt(veh) {
  if (!G.running || G.riding || !veh) return;
  if (veh.hidden) return;
  if (Math.hypot(veh.x - G.x, veh.y - G.y) > 6.2) { toast('走近共享电动车再骑'); return; }
  startRide(veh);
}
function toggleRide() {
  if (!G.running) return;
  if (G.pilot) { exitPilot(); return; }
  if (G.onFrog) { endFrogRide(); return; }
  if (G.riding) { endRide(false); return; }
  if (PLANE.built && Math.hypot(PLANE.x - G.x, PLANE.y - G.y) < 5.2) { startPilot(); return; }
  if (Math.hypot(FROG.x - G.x, FROG.y - G.y) < 4.6 && Math.abs(FROG.z - G.z) < 2.6) { startFrogRide(); return; }
  var v = nearestVehicle(6.0);
  if (v) startRide(v); else {
    if (!G.planeBuilt && Math.hypot(PLANE.x - G.x, PLANE.y - G.y) < 14) toast('环岛拼装点：还缺 ' + (3 - partCount()) + ' 件飞机零件（小地图金点）');
    else toast('附近没有可骑的载具');
  }
}
function updateRidePrompt() {
  var pr = $('hgRidePrompt');
  if (!pr) return;
  if (!G.running) { pr.classList.remove('on'); return; }
  if (G.pilot) {
    pr.classList.add('on');
    pr.innerHTML = '<b>小飞机</b> ' + Math.round(Math.abs(PLANE.speed) * 3.6) + ' km/h · 高度 ' + Math.max(0, PLANE.z - baseHeight(PLANE.x, PLANE.y)).toFixed(1) + 'm · '
      + (PLANE.airborne ? 'W 加速 · S 俯冲/减速 · Space 拉升 · A/D 转向 · Shift 加速 · R 下机' : 'W 油门 · 速度≥6m/s 按 Space 起飞 · A/D 转向 · S 刹车 · R 下机')
      + '<small>点这里或按 R 下机</small>';
    return;
  }
  if (G.onFrog) {
    pr.classList.add('on');
    pr.innerHTML = '<b>奶蛙</b> 哈哈哈！WASD 移动 · Shift 狂奔 · Space 大跳 · R 下来<small>你正坐在奶蛙肩上 · 点这里或按 R 下来</small>';
    return;
  }
  if (G.riding) {
    pr.classList.add('on');
    pr.innerHTML = '<b>' + G.riding.name + '</b> ' + Math.round(Math.abs(G.speed) * 3.6) + ' km/h · W 加速 · A/D 转向 · S 刹车 · Shift 加速 · R 下车'
      + '<small>' + (G.view === 1 ? '猫眼' : '第三人称') + ' · 点这里或按 R 下车</small>';
    return;
  }
  var pdist = Math.hypot(PLANE.x - G.x, PLANE.y - G.y);
  if (PLANE.built && pdist < 5.2) {
    pr.classList.add('on');
    pr.innerHTML = '<b>小飞机</b> 按 R 登机<small>W 油门 · A/D 转向 · Space 起飞 · Shift 加速 · 点这里也可以</small>';
    return;
  }
  if (!G.planeBuilt && allPartsCollected() && pdist < 7.0) {
    pr.classList.add('on');
    pr.innerHTML = '<b>环岛拼装点</b> 零件已集齐，走到花坛旁自动拼装飞机<small>拼好后按 R 登机</small>';
    return;
  }
  if (!G.planeBuilt && !allPartsCollected() && pdist < 10) {
    pr.classList.add('on');
    pr.innerHTML = '<b>环岛拼装点</b> 还缺 ' + (3 - partCount()) + ' 件飞机零件<small>机翼 / 引擎 / 尾翼散落在牌坊周边 · 小地图金点</small>';
    return;
  }
  var fdist = Math.hypot(FROG.x - G.x, FROG.y - G.y);
  if (fdist < 6.5 && Math.abs(FROG.z - G.z) < 2.6) {
    if (!G.frogFound) {
      G.frogFound = true;
      showBanner('发现奶蛙！', '靠近按 R 坐到它的肩膀上');
      toast('找到奶蛙了！靠近按 R 坐上它的肩膀');
      missionEvent('frog');
      frogLaugh(0.7);
    }
    if (fdist < 4.6) {
      pr.classList.add('on');
      pr.innerHTML = '<b>奶蛙</b> 按 R 坐到它肩上<small>哈哈哈 · 点这里也可以</small>';
      return;
    }
  }
  var v = nearestVehicle(6.0);
  G.nearestRide = v;
  if (v) {
    pr.classList.add('on');
    pr.innerHTML = '<b>' + v.name + '</b> 按 R 骑上去<small>电量 ' + Math.round(v.battery) + '% · 点这里也可以</small>';
  } else {
    pr.classList.remove('on');
  }
}

/* ---------- 行人：从原版校园 life 网格抽出的人形，围绕猫刷出并走动 ---------- */
function attachBikeMeshes() {
  if (!window.SCAUModels || !SCAUModels.ready || !catRenderer || !catRenderer.scene) return;
  for (var i = 0; i < VEHICLES.length; i++) {
    var v = VEHICLES[i];
    if (v.mesh) continue;
    v.mesh = SCAUModels.makeBikeMesh(v.color);
    if (v.mesh) { v.mesh.visible = false; catRenderer.scene.add(v.mesh); }
  }
}
/* 在具名地标周围找固定可站立点。每个地标最多 3 个点：第 1 个站着，后 2 个在附近走动。 */
function ensurePedSpots() {
  if (PED_SPOTS) return PED_SPOTS;
  if (!window.__simSites || !window.__simSites.length) return null;
  var sites = getSpawns(), reel = getReel();
  var wanted = [17, 0, 6, 18, 16, 15, 12, 14, 13, 19, 4, 5, 21, 2];
  var out = [], id = 0;
  for (var wi = 0; wi < wanted.length; wi++) {
    var i = wanted[wi], site = sites[i];
    if (!site) continue;
    var sx = +site[0], sy = +site[1];
    if (!isFinite(sx) || !isFinite(sy)) continue;
    var picked = [];
    for (var ring = 3; ring <= 32 && picked.length < 3; ring += 1.5) {
      for (var ai = 0; ai < 24 && picked.length < 3; ai++) {
        var a = (ai * 15 + i * 37) * RAD;
        var x = sx + Math.sin(a) * ring, y = sy + Math.cos(a) * ring;
        if (!walkablePoint(x, y)) continue;
        var ok = true;
        for (var c = 0; c < picked.length; c++) {
          if (Math.hypot(picked[c].x - x, picked[c].y - y) < 4.0) { ok = false; break; }
        }
        if (ok) for (var vi = 0; vi < VEHICLES.length; vi++) {
          if (Math.hypot(VEHICLES[vi].x - x, VEHICLES[vi].y - y) < 2.0) { ok = false; break; }
        }
        if (ok) for (var ii = 0; ii < ITEMS.length; ii++) {
          if (Math.hypot(ITEMS[ii].x - x, ITEMS[ii].y - y) < 1.5) { ok = false; break; }
        }
        if (!ok) continue;
        picked.push({ x: x, y: y });
      }
    }
    var title = (reel[i] && reel[i].title) || (i === 17 ? '华农牌坊' : '校园');
    for (var k = 0; k < picked.length; k++) {
      out.push({
        id: id++, site: i, siteName: title,
        x: picked[k].x, y: picked[k].y,
        stand: (k === 0), active: false, nextAt: 0
      });
    }
  }
  PED_SPOTS = out;
  return out;
}
function spawnPerson(now, spot) {
  if (!window.SCAUModels || !SCAUModels.ready || !SCAUModels.people.length) return false;
  if (!spot || spot.active) return false;
  var modelIdx = Math.floor(Math.random() * SCAUModels.people.length);
  var model = SCAUModels.people[modelIdx];
  var variant = Math.floor(Math.random() * model.geos.length);
  var serial = PED_SERIAL++;
  var skinIdx = pickPersonSkin(serial);
  var mesh = SCAUModels.makePersonMesh(modelIdx, variant);
  if (!mesh) return false;
  mesh.material = SCAUModels.makeWalkerMaterial(model.height, SKIN_TINTS[skinIdx]);
  mesh.userData.walk = 0;
  var p = {
    x: spot.x, y: spot.y, z: baseHeight(spot.x, spot.y), yaw: Math.random() * 360,
    homeX: spot.x, homeY: spot.y, spot: spot, stand: !!spot.stand,
    approach: false, approachStart: 0, autoPet: false,
    modelIdx: modelIdx, count: 1, height: model.height, name: pickPersonName(serial), skinIdx: skinIdx,
    speed: 0.95 + Math.random() * 0.6, idle: spot.stand ? 9999 : 0.15 + Math.random() * 0.6,
    targetX: spot.x, targetY: spot.y, phase: Math.random() * 6, petT: 0, cooldown: 0,
    walkAmt: 0, mesh: mesh, shadow: null, labelEl: null, labelMode: ''
  };
  spot.active = true;
  if (!p.stand) choosePersonTarget(p);
  if (!PERSON_SHADOW_GEO) {
    PERSON_SHADOW_GEO = new T.CircleGeometry(0.38, 14);
    PERSON_SHADOW_MAT = new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26, depthWrite: false });
  }
  mesh.onBeforeRender = function () {
    var sh = mesh.material && mesh.material.userData && mesh.material.userData.walker;
    if (sh) {
      sh.uniforms.uPhase.value = p.phase;
      sh.uniforms.uWalk.value = p.walkAmt;
    }
  };
  p.shadow = new T.Mesh(PERSON_SHADOW_GEO, PERSON_SHADOW_MAT);
  p.shadow.position.set(p.x, p.y, p.z + 0.02);
  catRenderer.scene.add(mesh);
  catRenderer.scene.add(p.shadow);
  var box = $('hgPeopleLabels');
  if (box) {
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'hg-label person';
    el.style.display = 'none';
    el.onclick = function (e) { e.stopPropagation(); openDialog(p); };
    box.appendChild(el);
    p.labelEl = el;
  }
  PEOPLE.push(p);
  return true;
}
function removePerson(p, index) {
  if (p.spot) p.spot.active = false;
  if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
  if (p.shadow && p.shadow.parent) p.shadow.parent.remove(p.shadow);
  if (p.labelEl && p.labelEl.parent) p.labelEl.parent.remove(p.labelEl);
  PEOPLE.splice(index, 1);
}
function choosePersonTarget(p) {
  if (p.stand || !p.spot) { p.targetX = p.homeX; p.targetY = p.homeY; return; }
  for (var t = 0; t < 20; t++) {
    var a = Math.random() * PI * 2, r = 1.6 + Math.random() * 4.6;
    var x = p.homeX + Math.sin(a) * r, y = p.homeY + Math.cos(a) * r;
    if (walkablePoint(x, y)) { p.targetX = x; p.targetY = y; return; }
  }
  p.targetX = p.homeX; p.targetY = p.homeY;
}
function startProactiveApproach(now) {
  if (DIALOG.open || G.riding || G.climbing || G.onRoof) return null;
  var cand = null, cd = 1e9;
  for (var i = 0; i < PEOPLE.length; i++) {
    var p = PEOPLE[i];
    if (p.stand || p.approach || p.petT > 0) continue;
    var d = Math.hypot(p.x - G.x, p.y - G.y);
    if (d > 11 || d < 2.6) continue;
    if (d < cd) { cd = d; cand = p; }
  }
  if (!cand) return null;
  cand.approach = true; cand.approachStart = now; cand.idle = 0;
  return cand;
}
/* 路人避让：按身体半径检查墙体，且不穿过道具、车辆和其他路人，避免穿模。 */
function pedClear(nx, ny, np) {
  if (!walkablePoint(nx, ny)) return false;
  for (var i = 0; i < 4; i++) {
    var a = i * PI / 2;
    if (!walkablePoint(nx + Math.cos(a) * 0.22, ny + Math.sin(a) * 0.22)) return false;
  }
  for (var k = 0; k < PEOPLE.length; k++) {
    var o = PEOPLE[k];
    if (o === np) continue;
    if (Math.hypot(o.x - nx, o.y - ny) < 0.62) return false;
  }
  for (var vi = 0; vi < VEHICLES.length; vi++) {
    var v = VEHICLES[vi];
    if (v.hidden || v.broken) continue;
    if (Math.hypot(v.x - nx, v.y - ny) < 0.9) return false;
  }
  for (var ii = 0; ii < ITEMS.length; ii++) {
    var it = ITEMS[ii];
    if (it.broken) continue;
    if (Math.hypot(it.x - nx, it.y - ny) < it.r + 0.35) return false;
  }
  return true;
}
function updatePeople(dt, now) {
  if (!window.SCAUModels || !SCAUModels.ready) {
    if (window.SCAUModels && SCAUModels.ensure()) attachBikeMeshes();
    else return;
  }
  ensurePedSpots();
  /* 猫离开这个地标后收掉行人，并记一个短暂冷却；下次走近再刷出来。 */
  for (var i = PEOPLE.length - 1; i >= 0; i--) {
    var p = PEOPLE[i];
    var sp = p.spot;
    var far = Math.hypot(p.x - G.x, p.y - G.y) > PED_DESPAWN_DIST;
    if (sp) far = far || Math.hypot(sp.x - G.x, sp.y - G.y) > PED_DESPAWN_DIST;
    if (far) {
      if (DIALOG.person === p) closeDialog();
      if (sp) { sp.nextAt = now + 2500 + Math.random() * 3500; }
      removePerson(p, i);
    }
  }
  /* 只在猫走近固定点位时，从最近的地点逐个刷出，直到达到本局人数上限。 */
  if (PEOPLE.length < PEOPLE_TARGET && now - PEOPLE_LAST_SPAWN > 650 && PED_SPOTS) {
    var best = null, bd = 1e9;
    for (var si = 0; si < PED_SPOTS.length; si++) {
      var s = PED_SPOTS[si];
      if (s.active || now < s.nextAt) continue;
      var d = Math.hypot(s.x - G.x, s.y - G.y);
      if (d < 2.4 || d > PED_SPAWN_DIST) continue;
      if (!hasClearSight(G.x, G.y, s.x, s.y)) continue;
      if (d < bd) { bd = d; best = s; }
    }
    if (best && spawnPerson(now, best)) PEOPLE_LAST_SPAWN = now;
  }
  /* 走来走去的路人偶尔会主动过来蹭猫；站着的路人只在猫靠近时转头看它。 */
  if (now > PED_AUTO_NEXT) {
    PED_AUTO_NEXT = now + 16000 + Math.random() * 22000;
    startProactiveApproach(now);
  }
  for (var k = 0; k < PEOPLE.length; k++) {
    var np = PEOPLE[k];
    var dcat = Math.hypot(np.x - G.x, np.y - G.y);
    if (np.approach) {
      if (dcat <= 1.9) {
        np.approach = false; np.autoPet = true; np.petT = 2.4; np.idle = 0;
        var gotFish = Math.random() < Math.min(0.5, 0.10 + 0.08 * effLuck(COATS[G.cat] || {}));
        G.merit += 1; if (gotFish) G.fish += 1;
        toast(np.name + ' 主动过来蹭了蹭你 · 猫德 +1' + (gotFish ? ' · 小鱼干 +1' : ''));
        renderHud(true);
      } else if (G.riding || G.climbing || G.onRoof || now - np.approachStart > 10000 ||
                 Math.hypot(np.x - np.homeX, np.y - np.homeY) > 22) {
        np.approach = false; np.idle = 0; choosePersonTarget(np);
      } else {
        np.targetX = G.x; np.targetY = G.y; np.idle = 0;
      }
    }
    if (np.petT > 0) {
      np.petT -= dt;
      np.yaw += angleDiff(Math.atan2(G.x - np.x, G.y - np.y) / RAD, np.yaw) * Math.min(1, dt * 7);
      np.phase += dt * 1.6;
      if (np.petT <= 0 && np.autoPet) { np.autoPet = false; np.idle = 0; choosePersonTarget(np); }
    } else if (np.stand) {
      /* 驻足路人：不移动，猫靠近时慢慢转向猫。 */
      if (dcat < 8) np.yaw += angleDiff(Math.atan2(G.x - np.x, G.y - np.y) / RAD, np.yaw) * Math.min(1, dt * 2.2);
      np.phase += dt * 1.1;
    } else if (np.idle > 0) {
      np.idle -= dt;
      np.phase += dt * 1.2;
      if (dcat < 5) np.yaw += angleDiff(Math.atan2(G.x - np.x, G.y - np.y) / RAD, np.yaw) * Math.min(1, dt * 2.5);
      if (np.idle <= 0) choosePersonTarget(np);
    } else {
      var dx = np.targetX - np.x, dy = np.targetY - np.y;
      var dist = Math.hypot(dx, dy);
      if (dist < 0.35) {
        np.idle = 1.0 + Math.random() * 3.5;
        choosePersonTarget(np);
      } else {
        var step = Math.min(dist, np.speed * dt * (np.approach ? 1.25 : 1));
        var nx = np.x + dx / dist * step, ny = np.y + dy / dist * step;
        if (!pedClear(nx, ny, np)) {
          np.idle = 0.25;
          choosePersonTarget(np);
        } else {
          np.x = nx; np.y = ny; np.z = baseHeight(nx, ny);
          var ty = Math.atan2(dx, dy) / RAD;
          np.yaw += angleDiff(ty, np.yaw) * Math.min(1, dt * 5.5);
        }
      }
      np.phase += dt * (4.2 + np.speed * 2.2);
    }
    var movingNow = np.petT <= 0 && np.idle <= 0 && !np.stand;
    np.walkAmt += ((movingNow ? 1 : 0) - np.walkAmt) * Math.min(1, dt * 7);
    var bob = np.idle > 0 ? Math.sin(np.phase) * 0.008 : Math.abs(Math.sin(np.phase)) * 0.028;
    np.mesh.position.set(np.x, np.y, np.z + bob);
    np.mesh.rotation.z = -np.yaw * RAD;
    np.shadow.position.set(np.x, np.y, np.z + 0.02);
    np.shadow.visible = true;
  }
}
function updatePeopleLabels(Pm, V) {
  for (var i = 0; i < PEOPLE.length; i++) {
    var p = PEOPLE[i], el = p.labelEl;
    if (!el) continue;
    if (p.occluded) { el.style.display = 'none'; continue; }
    var d = Math.hypot(p.x - G.x, p.y - G.y);
    if (d > 10) { el.style.display = 'none'; continue; }
    var pr = projectPoint(Pm, V, [p.x, p.y, p.z + p.height + 0.25]);
    if (!pr || pr[0] < -80 || pr[0] > innerWidth + 80 || pr[1] < -60 || pr[1] > innerHeight + 50) {
      el.style.display = 'none'; continue;
    }
    el.style.display = 'flex';
    el.style.transform = 'translate(' + pr[0].toFixed(0) + 'px,' + pr[1].toFixed(0) + 'px) translate(-50%,-50%)';
    el.style.opacity = d < 7 ? '1' : '0.65';
    var mode = p.petT > 0 ? 'pet' : 'normal';
    if (p.labelMode !== mode) {
      p.labelMode = mode;
      el.innerHTML = mode === 'pet'
        ? '<span class="dot"></span>' + p.name + '<small>喵</small>'
        : '<span class="dot"></span>' + p.name + '<small>T</small>';
    }
  }
}
var DIALOG = { open: false, person: null, node: null };
var NPC_LINES = {
  greet: ['这猫又来了。', '今天的课好长啊。', '同学，你也是来撸猫的吗？', '华农的春天真好看。', '在等校车，顺便撸猫。'],
  chat: ['我读园艺的，天天在温室里。', '食堂三楼的烧腊饭不错。', '紫荆花开的时候桥上人最多。', '刚在图书馆坐到闭馆。', '期末周，谁都别惹我。'],
  pet: ['猫猫真乖，摸摸头。', '你这只猫，今天也在巡校呀。', '喵～', '好啦好啦，给你一条小鱼干。'],
  gift: ['我也没什么好东西，这根火腿肠给你吧。', '下次别偷我外卖了啊。'],
  task: ['帮我把这几份传单发完？', '你能帮我找找丢的校园卡吗？', '替我去教学楼看看门开了没。'],
  done: ['谢谢啦，回头请你吃烤肠。', '你比校卫队靠谱多了。']
};
function pickLine(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function closeDialog() {
  DIALOG.open = false; DIALOG.person = null; DIALOG.node = null;
  var el = $('hgDialog');
  if (el) el.classList.remove('on');
}
function openDialog(p) {
  if (!p || !G.running) return;
  if (p.occluded) { toast(p.name + '被建筑挡住了，绕过去再聊'); return; }
  if (Math.hypot(p.x - G.x, p.y - G.y) > 3.8) { toast('走近一点再和' + p.name + '说话'); return; }
  if (G.riding) { toast('先下车再聊天'); return; }
  DIALOG.open = true; DIALOG.person = p;
  if (p.affinity === undefined) p.affinity = 0;
  if (p.daily === undefined) p.daily = 0;
  p.petT = 1.6; p.idle = p.stand ? 9999 : 0;
  p.approach = false; p.autoPet = false;
  p.labelMode = '';
  p.yaw = ((Math.atan2(G.x - p.x, G.y - p.y) / RAD) % 360 + 360) % 360;
  renderDialog(pickLine(NPC_LINES.greet), p);
  meow(0.3);
}
function dialogNode(text) {
  var el = $('hgDialogBody');
  if (el) el.innerHTML = '<div class="hg-dlg-line">' + text + '</div>';
}
function renderDialog(greeting, p) {
  var el = $('hgDialog');
  if (!el) return;
  el.classList.add('on');
  if ($('hgDialogName')) $('hgDialogName').textContent = p.name;
  if ($('hgDialogAff')) $('hgDialogAff').textContent = '好感 ' + Math.max(0, p.affinity || 0);
  var body = $('hgDialogBody');
  if (body) {
    body.innerHTML = '<div class="hg-dlg-line">' + (greeting || '……') + '</div>' +
      '<div class="hg-dlg-opts">' +
      '<button type="button" data-dlg="chat">聊天</button>' +
      '<button type="button" data-dlg="pet">撸猫</button>' +
      '<button type="button" data-dlg="gift">送小鱼干</button>' +
      '<button type="button" data-dlg="task">问差事</button>' +
      '<button type="button" data-dlg="bye">再见</button>' +
      '</div>';
    var btns = body.querySelectorAll('[data-dlg]');
    for (var i = 0; i < btns.length; i++) {
      (function (b) {
        b.onclick = function () { dialogAction(b.dataset.dlg); };
      })(btns[i]);
    }
  }
}
function dialogAction(act) {
  var p = DIALOG.person;
  if (!p || !G.running) { closeDialog(); return; }
  if (act === 'bye') { closeDialog(); toast(p.name + '：下次再来玩啊。'); return; }
  if (act === 'chat') {
    p.affinity = (p.affinity || 0) + 1;
    dialogTick('chat');
    if (p.affinity === 1) {
      G.merit += 1;
      renderDialog(pickLine(NPC_LINES.chat), p);
      toast(p.name + '：' + pickLine(NPC_LINES.chat));
    } else if (p.affinity === 3) {
      G.fish += 2;
      renderDialog('熟了以后，' + p.name + '开始跟你分享校园八卦，还塞给你 2 条小鱼干。', p);
    } else {
      renderDialog(pickLine(NPC_LINES.chat), p);
    }
    renderHud(true);
    return;
  }
  if (act === 'pet') {
    var now = performance.now();
    if (now < (p.cooldown || 0)) { dialogNode(p.name + '：刚摸过啦，让我歇会儿。'); return; }
    p.cooldown = now + 14000;
    p.petT = 2.6;
    G.merit += 2;
    var petLuck = effLuck(COATS[G.cat] || {});
    var gotFish = Math.random() < Math.min(0.72, 0.22 + 0.14 * petLuck);
    if (gotFish) G.fish += 1;
    G.health = Math.min(100, G.health + 4);
    p.affinity = (p.affinity || 0) + 1;
    renderDialog(pickLine(NPC_LINES.pet) + ' · 猫德 +2' + (gotFish ? ' · 小鱼干 +1' : ''), p);
    meow(0.5);
    renderHud(true);
    return;
  }
  if (act === 'gift') {
    if (G.fish < 1) { dialogNode('你还没有小鱼干。去拆垃圾或者帮帮别人吧。'); return; }
    if ((p.daily || 0) >= 1) { dialogNode(p.name + '：今天已经收过你的礼物啦。'); return; }
    G.fish -= 1;
    p.daily = (p.daily || 0) + 1;
    p.affinity = (p.affinity || 0) + 2;
    var gift = p.affinity >= 4 ? 2 : 1;
    G.merit += gift;
    renderDialog(pickLine(NPC_LINES.gift) + ' · 猫德 +' + gift, p);
    renderHud(true);
    return;
  }
  if (act === 'task') {
    if (p.taskDone) { dialogNode(p.name + '：' + pickLine(NPC_LINES.done)); return; }
    if (!p.task) {
      var tasks = [
        { id: 'trash', text: '帮我清理 2 件垃圾，教学楼那边太乱了。', goal: 2, type: 'good', reward: 18 },
        { id: 'dents', text: '替我在墙上留个记号，砸 1 个坑就行（别拆楼）。', goal: 1, type: 'dent', reward: 16 },
        { id: 'fish', text: '陪我聊够 3 句，我请你吃烤肠。', goal: 3, type: 'chat', reward: 14 }
      ];
      p.task = tasks[Math.floor(Math.random() * tasks.length)];
      p.taskProgress = 0;
    }
    renderDialog('（' + p.name + '的委托）' + p.task.text + '　进度 ' + (p.taskProgress || 0) + '/' + p.task.goal, p);
    return;
  }
}
function dialogTick(type) {
  if (!DIALOG.open || !DIALOG.person) return;
  var p = DIALOG.person;
  if (p.task && p.task.type === type && !p.taskDone) {
    p.taskProgress = (p.taskProgress || 0) + 1;
    if (p.taskProgress >= p.task.goal) {
      p.taskDone = true;
      G.fish += p.task.reward;
      G.merit += 2;
      renderDialog('委托完成：「' + p.task.text + '」 · 小鱼干 +' + p.task.reward, p);
      toast('完成 ' + p.name + ' 的委托 · 小鱼干 +' + p.task.reward);
      renderHud(true);
    } else if (DIALOG.open) {
      dialogNode('（' + p.name + '的委托）' + p.task.text + '　进度 ' + p.taskProgress + '/' + p.task.goal);
    }
  }
}
function interactNearestPerson() {
  if (!G.running) return;
  if (DIALOG.open) { closeDialog(); return; }
  var best = null, bd = 3.8;
  for (var i = 0; i < PEOPLE.length; i++) {
    if (PEOPLE[i].occluded) continue;
    var d = Math.hypot(PEOPLE[i].x - G.x, PEOPLE[i].y - G.y);
    if (d < bd) { bd = d; best = PEOPLE[i]; }
  }
  if (best) openDialog(best);
  else toast('附近没有人，去找找路边的人影');
}

function attackReach() {
  var c = COATS[G.cat] || { power: 1 };
  return 1.55 + effPower(c) * 0.45;
}
function tryAttackAt(it) {
  if (!G.running || !it || it.broken) return;
  if (G.riding) { ringBell(); return; }
  if (Math.hypot(it.x - G.x, it.y - G.y) > attackReach()) { toast('太远了，靠近再拆'); return; }
  attackItem(it);
}
function attackItem(it) {
  if (!G.running || G.riding || !it || it.broken) return;
  G.attackT = 0.28;
  G.attackCd = 0.24;
  breakItem(it);
}
function attack() {
  if (!G.running || G.attackCd > 0) return;
  if (G.pilot || G.onFrog || G.riding) { ringBell(); return; }
  G.attackT = 0.28;
  G.attackCd = 0.24;
  flashHit();
  meow(0.45);
  var reach = attackReach(), best = null, bd = reach;
  for (var i = 0; i < ITEMS.length; i++) {
    var it = ITEMS[i];
    if (it.broken) continue;
    var d = Math.hypot(it.x - G.x, it.y - G.y);
    if (d < bd) { bd = d; best = it; }
  }
  if (best) { breakItem(best); return; }
  if (tryBuildingHit()) return;
  toast('附近没有能拆的东西');
}

/* ============================================================
   9.2 建筑砸坑：自由攻击建筑留下坑洞，但不会把整栋楼拆掉
   ============================================================ */
var BUILDING_DENTS = [];
var DENT_TEX = null;
function dentTexture() {
  if (DENT_TEX) return DENT_TEX;
  try {
    var cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    var g = cv.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    var gr = g.createRadialGradient(64, 64, 4, 64, 64, 60);
    gr.addColorStop(0, 'rgba(22,16,12,0.94)');
    gr.addColorStop(0.34, 'rgba(52,38,28,0.82)');
    gr.addColorStop(0.7, 'rgba(104,84,62,0.32)');
    gr.addColorStop(1, 'rgba(120,100,78,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
    // radial cracks
    g.strokeStyle = 'rgba(20,14,10,0.85)';
    for (var i = 0; i < 9; i++) {
      var a = i / 9 * Math.PI * 2 + (i % 2) * 0.28;
      g.lineWidth = 1.6 + (i % 3) * 0.7;
      g.beginPath(); g.moveTo(64 + Math.cos(a) * 6, 64 + Math.sin(a) * 6);
      g.lineTo(64 + Math.cos(a + 0.18) * 26, 64 + Math.sin(a + 0.18) * 26);
      g.lineTo(64 + Math.cos(a - 0.12) * 52, 64 + Math.sin(a - 0.12) * 52);
      g.stroke();
    }
    // small debris dots
    g.fillStyle = 'rgba(30,22,16,0.7)';
    for (var j = 0; j < 26; j++) {
      var r = 10 + Math.random() * 46, an = Math.random() * Math.PI * 2;
      g.beginPath(); g.arc(64 + Math.cos(an) * r, 64 + Math.sin(an) * r, 1 + Math.random() * 2.2, 0, Math.PI * 2); g.fill();
    }
    DENT_TEX = new THREE.CanvasTexture(cv);
    DENT_TEX.needsUpdate = true;
    DENT_TEX.colorSpace = THREE.SRGBColorSpace;
  } catch (e) { DENT_TEX = null; }
  return DENT_TEX;
}
function buildingHitProbe() {
  /* 从猫向前 2.4m 内找一面真实墙：用墙面点云 + 法线判断是否对着墙。 */
  var yaw = G.yaw * RAD, dx = Math.sin(yaw), dy = Math.cos(yaw);
  var idxs = nearbyWalls(G.x, G.y);
  if (!idxs) return null;
  var P = G.wallMap.pts, best = null, bestD = 2.8;
  for (var a = 0; a < idxs.length; a++) {
    var i = idxs[a], wx = P[i * 5], wy = P[i * 5 + 1];
    var vx = wx - G.x, vy = wy - G.y, d = Math.hypot(vx, vy);
    if (d < 0.35 || d > bestD) continue;
    if ((vx * dx + vy * dy) / (d || 1) < 0.55) continue;
    var top = P[i * 5 + 4];
    if (top < G.z + 0.4) continue;
    best = { x: wx, y: wy, top: top, dist: d }; bestD = d;
  }
  return best;
}
function tryBuildingHit() {
  if (G.riding || !G.wallMap) return false;
  var hit = buildingHitProbe();
  if (!hit) return false;
  addDent(hit);
  return true;
}
function addDent(hit) {
  if (!window.THREE || !catRenderer || !catRenderer.scene) return;
  var tex = dentTexture();
  if (!tex) return;
  var z = G.z + 0.72;
  if (hit.top < z + 0.3) z = Math.max(G.z + 0.4, hit.top - 0.3);
  var mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.95 });
  var size = 0.9 + Math.random() * 0.7;
  var mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  // 贴花平面法线朝猫（世界 Z 向上），稍微离开墙面避免 z-fighting。
  var nx = G.x - hit.x, ny = G.y - hit.y, nl = Math.hypot(nx, ny) || 1;
  nx /= nl; ny /= nl;
  mesh.position.set(hit.x + nx * 0.06, hit.y + ny * 0.06, z);
  mesh.up.set(0, 0, 1);
  mesh.lookAt(hit.x + nx * 2, hit.y + ny * 2, z);
  mesh.renderOrder = 5;
  catRenderer.scene.add(mesh);
  BUILDING_DENTS.push({ mesh: mesh, x: hit.x, y: hit.y, z: z, born: performance.now() });
  if (BUILDING_DENTS.length > 90) {
    var old = BUILDING_DENTS.shift();
    try { old.mesh.geometry.dispose(); old.mesh.material.dispose(); catRenderer.scene.remove(old.mesh); } catch (e) {}
  }
  G.dents = (G.dents || 0) + 1;
  G.heat = Math.min(5, G.heat + 0.22);
  G.lastBadAt = performance.now();
  dialogTick('dent');
  toast('砸出一个坑 · 墙没塌');
  crashSound(1);
  cameraShake(0.14, 0.26);
  hitStop(0.06);
  flashHit();
  return true;
}

/* ============================================================
   9. 破坏、猫德、小鱼干、通缉
   ============================================================ */
var MISSIONS = [
  { type: 'good', goal: 3, title: '校园大扫除', desc: '打碎 3 件垃圾，先挣点小鱼干。', reward: 30 },
  { type: 'bad', goal: 2, title: '公物克星', desc: '打碎 2 件公物，看看会惹谁来。', reward: 45 },
  { type: 'evade', goal: 1, title: '甩掉校卫队', desc: '把通缉压回 0 星，别让无人机一直跟着你。', reward: 85 },
  { type: 'exclusive', goal: 1, title: '专属公物', desc: '拆掉 1 件华农专属公物（石狮/校训石/路标）。', reward: 120 },
  { type: 'bad', goal: 4, title: '大闹华农', desc: '再拆 4 件公物，把通缉拉满。', reward: 110 },
  { type: 'good', goal: 4, title: '猫德修复', desc: '清理 4 件垃圾，顺手把通缉降下来。', reward: 70 },
  { type: 'pickup', goal: 3, title: '校园寻宝', desc: '去捡 3 个发光补给（小鱼干 / 猫薄荷 / 猫罐头），靠近自动拾取。', reward: 70 },
  { type: 'climb', goal: 1, title: '屋顶侦察', desc: '按住 Shift 冲刺撞向墙面爬上去，翻上任意屋顶看看。', reward: 90 },
  { type: 'pickup', goal: 4, title: '补给达人', desc: '再捡 4 个发光补给，猫薄荷加速等你来拿。', reward: 95 },
  { type: 'part', goal: 3, title: '飞机零件', desc: '在牌坊周边找回 3 件发光飞机零件（机翼 / 引擎 / 尾翼），小地图有金点。', reward: 90 },
  { type: 'plane', goal: 1, title: '环岛拼装', desc: '集齐零件后走到牌坊门前的环岛拼装飞机，靠近按 R 登机起飞。', reward: 140 },
  { type: 'frog', goal: 1, title: '寻找奶蛙', desc: '学校偏僻的树丛角落里藏着一只奶蛙，靠近会听到哈哈哈的笑声。', reward: 110 },
  { type: 'frogride', goal: 1, title: '奶蛙坐骑', desc: '找到奶蛙后按 R 坐到它肩上，带着它走一段路。', reward: 140 }
];
var bannerTimer = 0, toastTimer = 0;
function currentMission() { return MISSIONS[G.missionIdx % MISSIONS.length]; }
function showBanner(title, desc) {
  var el = $('hgBanner'); if (!el) return;
  if ($('hgBannerTitle')) $('hgBannerTitle').textContent = title;
  if ($('hgBannerDesc')) $('hgBannerDesc').textContent = desc || '';
  el.classList.add('on');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(function () { el.classList.remove('on'); }, 2600);
}
function toast(s) {
  var el = $('hgToast'); if (!el) return;
  el.textContent = s; el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('on'); }, 2200);
}
function renderMission() {
  var m = currentMission(), p = Math.min(G.missionProgress, m.goal);
  if ($('hgMissionTitle')) $('hgMissionTitle').textContent = m.title;
  if ($('hgMissionDesc')) $('hgMissionDesc').textContent = m.desc;
  if ($('hgMissionProg')) $('hgMissionProg').textContent = m.type === 'evade' ? (p ? '已甩掉' : '通缉中') : (p + '/' + m.goal);
  if ($('hgMissionBar')) $('hgMissionBar').style.width = Math.round(p / m.goal * 100) + '%';
}
function initMissions() {
  G.missionIdx = 0; G.missionProgress = 0; G.missionEvadeArmed = false;
  renderMission();
}
function missionEvent(type) {
  var m = currentMission();
  if (m.type !== type) return;
  G.missionProgress++;
  if (G.missionProgress < m.goal) { renderMission(); return; }
  G.fish += m.reward;
  G.heat = Math.max(0, G.heat - 0.3);
  toast('差事完成：「' + m.title + '」 · 小鱼干 +' + m.reward);
  showBanner('差事完成', m.title + ' · 小鱼干 +' + m.reward);
  G.missionIdx = (G.missionIdx + 1) % MISSIONS.length;
  G.missionProgress = 0;
  G.missionEvadeArmed = false;
  var nm = currentMission();
  if (nm.type === 'evade' && G.heat < 0.8) { G.heat = 1.05; G.lastBadAt = performance.now(); }
  renderMission(); renderHud(true);
}
function missionTick() {
  var m = currentMission();
  if (m.type !== 'evade') return;
  if (G.heat > 0.25) G.missionEvadeArmed = true;
  if (G.missionEvadeArmed && G.heat <= 0.04) {
    G.missionProgress = m.goal;
    missionEvent('evade');
  }
}
function flashHit() {
  var el = $('hgHitFlash'); if (!el) return;
  el.classList.add('on');
  clearTimeout(flashHit.t);
  flashHit.t = setTimeout(function () { el.classList.remove('on'); }, 130);
}
function flashWanted() {
  var el = $('hgWantedFlash'); if (!el) return;
  el.classList.add('on');
  clearTimeout(flashWanted.t);
  flashWanted.t = setTimeout(function () { el.classList.remove('on'); }, 520);
}
function floatText(text, color, x, y) {
  var layer = $('hgFloatLayer'); if (!layer) return;
  var el = document.createElement('div');
  el.className = 'hg-float'; el.textContent = text; el.style.color = color || '#69e39f';
  el.style.left = x + 'px'; el.style.top = y + 'px';
  layer.appendChild(el);
  setTimeout(function () { el.remove(); }, 1000);
}
function breakItem(it) {
  if (!it || it.broken) return;
  var c = COATS[G.cat] || { good: 1, bad: 1, luck: 1 };
  it.broken = true; it.respawnAt = performance.now() + 8000;
  if (it.el) it.el.style.display = 'none';
  if (window.CatChaos) CatChaos.breakItem(it);
  G.breaks++;
  var screen = null;
  if (G.lastCam) screen = projectPoint(G.lastCam.Pm, G.lastCam.V, [it.x, it.y, it.z + 0.8]);
  /* 连拆：3.2 秒内连续拆物累加连击，每多 1 连小鱼干倍率 +0.25，最高 ×2.5。 */
  var nowB = performance.now();
  if (nowB < G.comboUntil) G.combo++; else G.combo = 1;
  G.comboUntil = nowB + 3200;
  var comboMul = 1 + Math.min(1.5, Math.max(0, G.combo - 1) * 0.25);
  var comboTag = G.combo >= 2 ? ' · 连拆 ×' + G.combo : '';
  if (it.good) {
    var mf = Math.max(1, Math.round(c.good || 1));
    var ff = Math.round(3 * (0.7 + effLuck(c) * 0.3) * comboMul);
    G.fish += ff; G.merit += mf; G.heat = Math.max(0, G.heat - 0.15);
    G.health = Math.min(100, G.health + 2);
    toast('清理「' + it.label + '」 · 猫德 +' + mf + ' · 小鱼干 +' + ff + comboTag);
    pickupChime();
    missionEvent('good');
    dialogTick('good');
    if (screen) floatText('+' + ff + ' 小鱼干' + (G.combo >= 2 ? ' 连拆×' + G.combo : ''), '#69e39f', screen[0], screen[1] - 10);
  } else {
    var bf = Math.max(1, Math.round(c.bad || 1));
    var xr = it.exclusive ? Math.round((it.reward || 3) * comboMul) : 1;
    G.fish += xr; G.merit -= 2 * bf;
    G.heat = Math.min(5, G.heat + (it.exclusive ? 1.4 : 0.8) + Math.max(0, bf - 1) * 0.4);
    G.lastBadAt = nowB;
    if (it.exclusive) {
      G.exclusiveBreaks = (G.exclusiveBreaks || 0) + 1;
      toast('拆了华农专属「' + it.label + '」 · 小鱼干 +' + xr + ' · 通缉大涨' + comboTag);
      missionEvent('exclusive');
    } else {
      toast('拆了「' + it.label + '」 · 猫德 -' + (2 * bf) + ' · 通缉上升' + comboTag);
      missionEvent('bad');
    }
    if (screen) floatText(it.exclusive ? '专属破坏 +' + xr + ' 鱼干' : '猫德 -' + 2 * bf, '#ff8b7a', screen[0], screen[1] - 10);
  }
  crashSound(it.good ? 0 : 1);
  hitStop(it.exclusive ? 0.085 : 0.055);
  cameraShake(it.exclusive ? 0.18 : 0.11, it.exclusive ? 0.30 : 0.22);
  flashHit();
  renderHud(true);
  refreshWanted(true);
}

/* ============================================================
   9.5 猫生升级：花小鱼干提升四项能力
   ============================================================ */
var UPGRADES = [
  { key: 'speed', name: '飞毛腿', desc: '每级移动与冲刺速度 +8%', base: 20, max: 5 },
  { key: 'jump',  name: '弹簧腿', desc: '每级跳跃高度 +10%',      base: 24, max: 5 },
  { key: 'power', name: '铁爪功', desc: '每级爪距 +0.35m，破坏更狠', base: 28, max: 5 },
  { key: 'luck',  name: '锦鲤运', desc: '每级鱼获与送礼掉率提升',   base: 26, max: 5 },
  { key: 'stamina', name: '持久力', desc: '每级体力消耗 -10%、体力恢复 +12%', base: 22, max: 5 }
];
function upgradeCost(u) { return Math.round(u.base * Math.pow(1.55, upLv(u.key))); }
function renderUpgrade() {
  var list = $('hgUpgList');
  if (!list) return;
  if ($('hgUpgFish')) $('hgUpgFish').textContent = G.fish;
  list.innerHTML = '';
  for (var i = 0; i < UPGRADES.length; i++) {
    (function (u) {
      var lv = upLv(u.key), cost = upgradeCost(u), full = lv >= u.max;
      var row = document.createElement('div');
      row.className = 'hg-upg-row';
      var pips = '';
      for (var p = 0; p < u.max; p++) pips += '<i class="' + (p < lv ? 'on' : '') + '"></i>';
      row.innerHTML = '<div class="hg-upg-info"><b>' + u.name + '　<small>Lv.' + lv + '/' + u.max + '</small></b>' +
        '<small>' + u.desc + '</small><div class="hg-upg-pips">' + pips + '</div></div>' +
        '<button class="hg-upg-buy" type="button"' + (full || G.fish < cost ? ' disabled' : '') + '>' +
        (full ? '已满级' : '升级') + (full ? '' : '<small>🐟 ' + cost + '</small>') + '</button>';
      var btn = row.querySelector('.hg-upg-buy');
      if (btn && !full) btn.onclick = function () { buyUpgrade(u); };
      list.appendChild(row);
    })(UPGRADES[i]);
  }
}
function buyUpgrade(u) {
  var cost = upgradeCost(u);
  if (upLv(u.key) >= u.max || G.fish < cost) return;
  G.fish -= cost;
  G.upgrades[u.key] = upLv(u.key) + 1;
  renderUpgrade(); renderHud(true); updateStats();
  toast(u.name + ' 升到 Lv.' + upLv(u.key) + '！');
  showBanner('升级成功', u.name + ' · Lv.' + upLv(u.key));
  levelUpFanfare();
}
function toggleUpgrade(force) {
  var el = $('hgUpgrade');
  if (!el) return;
  var on = typeof force === 'boolean' ? force : !el.classList.contains('on');
  el.classList.toggle('on', on);
  if (on) renderUpgrade();
}

/* ============================================================
   10. 通缉 / 校卫队无人机 / 生命 / 重生
   ============================================================ */
function newDrone() {
  var a = Math.random() * PI * 2;
  return {
    active: true,
    x: G.x + Math.sin(a) * 3.2, y: G.y + Math.cos(a) * 3.2, z: G.z + 1.6,
    vx: 0, vy: 0, cool: 2.2 + Math.random() * 1.6,
    phase: Math.random() * 6.28, yaw: 0, bob: 0, rotSpeed: 32 + Math.random() * 16
  };
}
function ensureDrones(n) {
  while (G.drones.length < n) G.drones.push(newDrone());
  if (G.drones.length > n) G.drones.length = n;
}
function refreshWanted(force) {
  var s = Math.min(5, Math.ceil(G.heat - 0.001));
  if (G.heat <= 0.04) s = 0;
  if (s !== G.stars || force) {
    var up = s > (G.stars || 0);
    G.stars = s;
    ensureDrones(s);
    if (up) {
      flashWanted();
      siren();
      toast('通缉 ' + s + ' 星 · 校卫队无人机出动');
      var starsEl = $('hgStars');
      if (starsEl) {
        var arr = starsEl.querySelectorAll('.hg-star');
        for (var i = 0; i < arr.length; i++) {
          if (i < s) {
            arr[i].classList.add('blink');
            (function (el) { setTimeout(function () { el.classList.remove('blink'); }, 1500); })(arr[i]);
          }
        }
      }
    }
  }
  var box = $('hgWanted');
  if (box) box.classList.toggle('on', G.stars > 0);
  var st = $('hgStars');
  if (st) {
    var list = st.querySelectorAll('.hg-star');
    for (var j = 0; j < list.length; j++) list[j].classList.toggle('on', j < G.stars);
  }
  if ($('hgWantedN')) $('hgWantedN').textContent = G.stars ? ('×' + G.stars) : '';
}
function playerHurt(amount) {
  if (G.invuln > 0 || G.health <= 0) return;
  G.health = Math.max(0, G.health - amount);
  G.lastHurtAt = performance.now();
  G.invuln = 0.35;
  flashHit();
  renderHud(true);
  if (G.health <= 0) arrest();
}
function arrest() {
  if (G.riding) endRide(true);
  G.heat = 0; G.stars = 0; G.drones = [];
  G.health = 100; G.invuln = 2.5;
  G.merit = Math.max(-999, G.merit - 10);
  G.fish = Math.max(0, G.fish - 10);
  showBanner('被校卫队请去喝茶了', '通缉清零 · 小鱼干 -10 · 猫德 -10');
  refreshWanted();
  renderHud(true);
  setTimeout(function () {
    var sp = getSpawns();
    spawnAt(sp.length ? Math.floor(Math.random() * sp.length) : 0);
    toast('出来又是一只好猫');
  }, 800);
}
function updatePursuit(dt, now) {
  if (G.invuln > 0) G.invuln = Math.max(0, G.invuln - dt);
  if (G.health > 0 && G.health < 100 && now - G.lastHurtAt > 3000) {
    G.health = Math.min(100, G.health + dt * 10);
  }
  if (G.heat > 0) {
    var nearest = 1e9;
    for (var i = 0; i < G.drones.length; i++) {
      nearest = Math.min(nearest, Math.hypot(G.drones[i].x - G.x, G.drones[i].y - G.y));
    }
    var since = now - G.lastBadAt;
    if (since > 6000) G.heat = Math.max(0, G.heat - dt * (nearest > 16 ? 0.19 : 0.085));
    if (nearest > 16 && since > 3500) G.heat = Math.max(0, G.heat - dt * 0.06);
  }
  refreshWanted(false);
  for (var d = 0; d < G.drones.length; d++) {
    var dr = G.drones[d];
    dr.active = true;
    dr.phase += dt * (0.5 + 0.07 * G.stars);
    /* 无人机在镜头前方左右巡弋，保证玩家能看见追捕者。 */
    var baseAng = G.camYaw * RAD;
    var ang = baseAng + Math.sin(dr.phase * 0.7 + d * 2.1) * 1.05;
    var rad = 3.2 + (d % 3) * 0.55;
    var tx = G.x + Math.sin(ang) * rad;
    var ty = G.y + Math.cos(ang) * rad;
    var tz = G.z + 1.55 + Math.sin(dr.phase * 1.7) * 0.12;
    var ax = (tx - dr.x) * 1.8, ay = (ty - dr.y) * 1.8;
    dr.vx = (dr.vx + ax * dt) * 0.955;
    dr.vy = (dr.vy + ay * dt) * 0.955;
    /* 难度提升：无人机更快、追击更紧、射速更高、伤害更高。 */
    var maxSp = 2.15 + 0.16 * G.stars;
    var sp = Math.hypot(dr.vx, dr.vy);
    if (sp > maxSp) { dr.vx *= maxSp / sp; dr.vy *= maxSp / sp; }
    dr.x += dr.vx * dt; dr.y += dr.vy * dt;
    dr.z += (tz - dr.z) * Math.min(1, dt * 2.6);
    dr.yaw = Math.atan2(G.x - dr.x, G.y - dr.y);
    dr.bob = Math.sin(now * 0.004 + d * 1.7) * 0.07;
    dr.cool -= dt;
    var hd = Math.hypot(dr.x - G.x, dr.y - G.y);
    if (hd < 10.8 && dr.cool <= 0 && G.health > 0) {
      dr.cool = 1.9 + Math.random() * 0.6;
      playerHurt(2.8 + G.stars * 0.6);
      droneZap();
      if (window.CatChaos) CatChaos.beam([dr.x, dr.y, dr.z - 0.25], [G.x, G.y, G.z + 0.38]);
    }
  }
  if (window.CatChaos) CatChaos.syncDrones(G.drones, now / 1000);
}

/* ============================================================
   11. 声音
   ============================================================ */
function audio() {
  var ac = window._hgAC;
  if (!ac) ac = window._hgAC = new (window.AudioContext || window.webkitAudioContext)();
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
function updateMotorAudio(throttle, speed, boost) {
  try {
    if (!G.riding && !window._hgMotor) return;
    var ac = window._hgAC;
    if (!ac) {
      if (!G.riding) return;
      ac = audio();
    }
    if (!window._hgMotor) {
      var o = ac.createOscillator(), o2 = ac.createOscillator();
      var g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = 'sawtooth'; o2.type = 'triangle';
      f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 0.7;
      g.gain.value = 0.0001;
      o.connect(f); o2.connect(f); f.connect(g); g.connect(ac.destination);
      o.start(); o2.start();
      window._hgMotor = { o: o, o2: o2, g: g, f: f, ac: ac };
    }
    var m = window._hgMotor, t = ac.currentTime;
    var target = G.riding ? (0.006 + 0.030 * Math.min(1, Math.abs(speed) / 14) + (boost ? 0.018 : 0)) : 0.0001;
    var base = 62 + Math.abs(speed) * 21 + (throttle > 0.05 ? 16 : 0);
    m.g.gain.setTargetAtTime(target, t, 0.07);
    m.o.frequency.setTargetAtTime(base, t, 0.07);
    m.o2.frequency.setTargetAtTime(base * 2.01, t, 0.07);
    m.f.frequency.setTargetAtTime(280 + Math.abs(speed) * 110, t, 0.07);
  } catch (e) {}
}
function meow(vol) {
  try {
    var ac = audio(), t = ac.currentTime;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(420, t);
    o.frequency.linearRampToValueAtTime(620, t + 0.08);
    o.frequency.linearRampToValueAtTime(320, t + 0.28);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 * (vol || 1), t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + 0.36);
  } catch (e) {}
}
function siren() {
  try {
    var ac = audio(), t = ac.currentTime;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(560, t);
    o.frequency.linearRampToValueAtTime(930, t + 0.22);
    o.frequency.linearRampToValueAtTime(560, t + 0.44);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.055, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + 0.52);
  } catch (e) {}
}
function crashSound(bad) {
  try {
    var ac = audio(), t = ac.currentTime;
    var len = Math.floor(ac.sampleRate * 0.24);
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var dat = buf.getChannelData(0);
    for (var i = 0; i < len; i++) dat[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.1);
    var src = ac.createBufferSource(); src.buffer = buf;
    var g = ac.createGain(); g.gain.value = bad ? 0.2 : 0.09;
    src.connect(g); g.connect(ac.destination); src.start(t);
    if (bad) {
      var o = ac.createOscillator(), og = ac.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(95, t);
      o.frequency.exponentialRampToValueAtTime(34, t + 0.19);
      og.gain.setValueAtTime(0.22, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(og); og.connect(ac.destination); o.start(t); o.stop(t + 0.24);
    }
  } catch (e) {}
}

function boostWhoosh() {
  try {
    var ac = audio(), t = ac.currentTime;
    var len = Math.floor(ac.sampleRate * 0.38);
    var buf = ac.createBuffer(1, len, ac.sampleRate), data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.setValueAtTime(420, t); f.frequency.exponentialRampToValueAtTime(1500, t + 0.3);
    f.Q.value = 1.1;
    var g = ac.createGain(); g.gain.value = 0.16;
    src.connect(f); f.connect(g); g.connect(ac.destination); src.start(t);
    src.stop(t + 0.4);
  } catch (e) {}
}
/* 奶蛙魔性笑声：三连降调“哈哈哈”，靠近才能听见。 */
function frogLaugh(vol) {
  try {
    var ac = audio(), t0 = ac.currentTime;
    var v = clamp(vol || 0.5, 0.05, 1);
    for (var i = 0; i < 3; i++) {
      var t = t0 + i * 0.15;
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sawtooth';
      var base = 330 - i * 38;
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * 0.62, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06 * v, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + 0.16);
    }
  } catch (e) {}
}
var _planeAudio = null;
function updatePlaneAudio() {
  try {
    if (!G.pilot && !window._hgPlaneAudio) return;
    var ac = window._hgAC;
    if (!ac) { if (!G.pilot) return; ac = audio(); }
    if (!window._hgPlaneAudio) {
      var o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = 'sawtooth';
      f.type = 'lowpass'; f.frequency.value = 520; f.Q.value = 0.8;
      g.gain.value = 0.0001;
      o.connect(f); f.connect(g); g.connect(ac.destination); o.start();
      window._hgPlaneAudio = { o: o, g: g, f: f, ac: ac };
    }
    var m = window._hgPlaneAudio, t = ac.currentTime;
    var target = G.pilot ? (0.004 + 0.026 * Math.min(1, Math.abs(PLANE.speed) / 16)) : 0.0001;
    var base = 84 + Math.abs(PLANE.speed) * 12 + (PLANE.airborne ? 30 : 8);
    m.g.gain.setTargetAtTime(target, t, 0.08);
    m.o.frequency.setTargetAtTime(base, t, 0.08);
    m.f.frequency.setTargetAtTime(380 + Math.abs(PLANE.speed) * 55, t, 0.08);
  } catch (e) {}
}
function ringBell() {
  if (G.attackCd > 0) return;
  G.attackCd = 0.28;
  try {
    var ac = audio(), t = ac.currentTime;
    for (var i = 0; i < 2; i++) {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(i ? 1760 : 1320, t + i * 0.14);
      g.gain.setValueAtTime(0.0001, t + i * 0.14);
      g.gain.exponentialRampToValueAtTime(0.05, t + i * 0.14 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.14 + 0.16);
      o.connect(g); g.connect(ac.destination);
      o.start(t + i * 0.14); o.stop(t + i * 0.14 + 0.17);
    }
  } catch (e) {}
}
/* ---------- 补充音效：脚步 / 拾取 / UI / 升级 / 激光 ---------- */
function footstep() {
  try {
    var ac = audio(), t = ac.currentTime;
    var len = Math.floor(ac.sampleRate * 0.07);
    var buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3) * 0.5;
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    var g = ac.createGain(); g.gain.value = 0.05;
    src.connect(f); f.connect(g); g.connect(ac.destination); src.start(t);
  } catch (e) {}
}
function pickupChime() {
  try {
    var ac = audio(), t = ac.currentTime;
    var notes = [784, 1047, 1319];
    for (var i = 0; i < notes.length; i++) {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = notes[i];
      g.gain.setValueAtTime(0.0001, t + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.045, t + i * 0.07 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.07 + 0.22);
      o.connect(g); g.connect(ac.destination);
      o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.24);
    }
  } catch (e) {}
}
function uiClick() {
  try {
    var ac = audio(), t = ac.currentTime;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(880, t);
    o.frequency.exponentialRampToValueAtTime(1320, t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.028, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + 0.1);
  } catch (e) {}
}
function levelUpFanfare() {
  try {
    var ac = audio(), t = ac.currentTime;
    var notes = [523, 659, 784, 1047, 1319];
    for (var i = 0; i < notes.length; i++) {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = 'triangle'; o.frequency.value = notes[i];
      g.gain.setValueAtTime(0.0001, t + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.05, t + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.4);
      o.connect(g); g.connect(ac.destination);
      o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.42);
    }
  } catch (e) {}
}
function droneZap() {
  try {
    var ac = audio(), t = ac.currentTime;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1400, t);
    o.frequency.exponentialRampToValueAtTime(180, t + 0.16);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + 0.22);
  } catch (e) {}
}
/* ---------- 舒缓背景音乐：柔和的 Am-F-C-G 和弦垫 + 轻快琶音 ---------- */
var HG_MUSIC = { on: true, pad: null, arp: null, chord: 0, step: 0, t: 0 };
var HG_CHORDS = [
  [220.0, 261.63, 329.63],   // Am
  [174.61, 220.0, 261.63],   // F
  [196.0, 246.94, 293.66],   // G
  [261.63, 329.63, 392.0]    // C
];
var HG_ARP = [440, 523.25, 659.25, 523.25, 587.33, 493.88, 392.0, 493.88];
function musicPad() {
  if (!HG_MUSIC.on || !window._hgAC) return;
  try {
    var ac = window._hgAC, t = HG_MUSIC.t;
    var ch = HG_CHORDS[HG_MUSIC.chord % HG_CHORDS.length];
    for (var i = 0; i < ch.length; i++) {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = ch[i];
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.016, t + 1.6);
      g.gain.linearRampToValueAtTime(0.012, t + 3.2);
      g.gain.linearRampToValueAtTime(0.0001, t + 4.6);
      var lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      o.connect(lp); lp.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + 4.7);
    }
    HG_MUSIC.chord++;
    HG_MUSIC.t += 4.4;
  } catch (e) {}
}
function musicArp() {
  if (!HG_MUSIC.on || !window._hgAC) return;
  try {
    var ac = window._hgAC, t = HG_MUSIC.t - 0.4;
    var f = HG_ARP[HG_MUSIC.step % HG_ARP.length];
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.02, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    var lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1600;
    o.connect(lp); lp.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + 1.0);
    HG_MUSIC.step++;
  } catch (e) {}
}
function musicTick() {
  if (!HG_MUSIC.on) return;
  if (HG_MUSIC.t === 0) { HG_MUSIC.t = audio().currentTime + 0.1; return; }
  if (audio().currentTime >= HG_MUSIC.t - 0.4) musicArp();
  if (audio().currentTime >= HG_MUSIC.t) musicPad();
}
function toggleMusic(force) {
  HG_MUSIC.on = (typeof force === 'boolean') ? force : !HG_MUSIC.on;
  var btn = $('hgMusicBtn');
  if (btn) {
    btn.textContent = HG_MUSIC.on ? '♪' : '♪̸';
    btn.classList.toggle('off', !HG_MUSIC.on);
  }
  if (HG_MUSIC.on) { try { audio(); } catch (e) {} }
}

/* ============================================================
   12. HUD / 小地图
   ============================================================ */
function renderHud(force) {
  if ($('hgCash')) $('hgCash').textContent = G.fish;
  var nowH = performance.now();
  var comboEl = $('hgCombo');
  if (comboEl) {
    var comboLeft = (G.comboUntil || 0) - nowH;
    if (G.combo >= 2 && comboLeft > 0) {
      var cmul = 1 + Math.min(1.5, (G.combo - 1) * 0.25);
      comboEl.textContent = '连拆 ×' + G.combo + ' · 鱼干 ×' + cmul.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
      comboEl.classList.add('on');
    } else comboEl.classList.remove('on');
  }
  var buffEl = $('hgBuff');
  if (buffEl) {
    var mintLeft = (G.mintUntil || 0) - nowH;
    if (mintLeft > 0) {
      buffEl.textContent = '猫薄荷加速 ' + Math.ceil(mintLeft / 1000) + 's · 体力减耗';
      buffEl.classList.add('on');
    } else buffEl.classList.remove('on');
  }
  var partsEl = $('hgParts');
  if (partsEl) {
    if (G.started && !G.pilot && !G.planeBuilt) {
      partsEl.textContent = allPartsCollected() ? '飞机零件已集齐 · 去环岛拼装' : ('飞机零件 ' + partCount() + '/3');
      partsEl.classList.add('on');
    } else if (G.started && !G.pilot && G.planeBuilt) {
      partsEl.textContent = '小飞机已就绪 · 环岛旁按 R 登机';
      partsEl.classList.add('on');
    } else partsEl.classList.remove('on');
  }
  if ($('hgMerit')) $('hgMerit').textContent = G.merit;
  if ($('hgMerit')) $('hgMerit').parentElement.classList.toggle('neg', G.merit < 0);
  if ($('hgBreaks')) $('hgBreaks').textContent = G.breaks;
  if ($('hgCatName')) $('hgCatName').textContent = (COATS[G.cat] || {}).name || '';
  if ($('hgPlace')) $('hgPlace').textContent = placeName();
  if ($('hgZone')) $('hgZone').textContent = '五山';
  var hp = $('hgHealthBar');
  if (hp) {
    hp.style.width = clamp(G.health, 0, 100) + '%';
    var hbox = hp.parentElement && hp.parentElement.parentElement;
    if (hbox) hbox.classList.toggle('low', G.health < 30);
  }
  var st = $('hgStaminaBar');
  var stBox = st && st.parentElement && st.parentElement.parentElement;
  if (st) st.style.width = clamp(G.stamina, 0, 100) + '%';
  if ($('hgStaminaLabel')) $('hgStaminaLabel').textContent = '体力';
  if (stBox) stBox.classList.remove('ev');
  var bat = $('hgBattery');
  if (bat) {
    if (G.riding) {
      bat.classList.add('on');
      bat.classList.toggle('yellow', G.riding.color === 'yellow');
      bat.classList.toggle('blue', G.riding.color === 'blue');
      bat.classList.toggle('low', G.battery < 18);
      if ($('hgBatteryName')) $('hgBatteryName').textContent = G.riding.name;
      if ($('hgBatteryPct')) $('hgBatteryPct').textContent = Math.round(G.battery) + '%';
      if ($('hgBatteryFill')) $('hgBatteryFill').style.width = clamp(G.battery, 0, 100) + '%';
      if ($('hgBatterySpeed')) $('hgBatterySpeed').textContent = Math.round(Math.abs(G.speed) * 3.6);
    } else {
      bat.classList.remove('on');
    }
  }
  var sfx = $('hgSpeedFx');
  if (sfx) {
    var sop = 0;
    if (G.riding) sop = clamp((Math.abs(G.speed) - 3.5) / 10, 0, 1) * (G.sprinting ? 0.85 : 0.42);
    else if (G.sprinting) sop = clamp((Math.abs(G.speed) - 2.6) / 4.2, 0, 1) * 0.72;
    sfx.style.opacity = sop.toFixed(2);
  }
  var m = currentMission(), p = Math.min(G.missionProgress, m.goal);
  if ($('hgMissionTitle')) $('hgMissionTitle').textContent = m.title;
  if ($('hgMissionDesc')) $('hgMissionDesc').textContent = m.desc;
  if ($('hgMissionProg')) $('hgMissionProg').textContent = m.type === 'evade' ? (p ? '已甩掉' : '通缉中') : (p + '/' + m.goal);
  if ($('hgMissionBar')) $('hgMissionBar').style.width = Math.round(p / m.goal * 100) + '%';
  if ($('hgMiniPlace')) $('hgMiniPlace').textContent = placeName();
  var hint = $('hgHint');
  if (hint) {
    if (G.riding) hint.style.display = 'none';
    else {
      hint.style.display = '';
      if (G.health <= 0) hint.innerHTML = '<b>被校卫队抓住</b> · 正在送回安全点';
      else hint.innerHTML = '<b>WASD</b> 移动 · <b>Shift</b> 冲刺 · <b>空格</b> 跳/空中滑翔 · 贴墙按 W 攀爬 · J 拆 · T 对话 · F 站立';
    }
  }
  updateRidePrompt();
}
function updateCrosshair() {
  var el = $('hgCrosshair'); if (!el) return;
  el.style.display = G.running && G.view === 1 ? 'block' : 'none';
}
/* 猫眼骑行时不再额外画两只手；第一人称保持原本的车把视野。 */
var miniMapReady = false, miniMapImage = null, miniMapSmall = null;
function initMiniMap() {
  try {
    var el = $('guideMap');
    if (!el || !el.textContent) return;
    miniMapImage = new Image();
    miniMapImage.onload = function () {
      try {
        var c = document.createElement('canvas');
        c.width = 1360; c.height = 982;
        c.getContext('2d').drawImage(miniMapImage, 0, 0, c.width, c.height);
        miniMapSmall = c; miniMapReady = true;
      } catch (e) { miniMapReady = true; }
    };
    miniMapImage.src = 'data:image/webp;base64,' + el.textContent.trim();
  } catch (e) {}
}
function drawMiniMap() {
  var cv = $('hgMiniCanvas');
  if (!cv) return;
  var c = cv.getContext('2d'), W = cv.width, H = cv.height, cx = W / 2, cy = H / 2;
  c.clearRect(0, 0, W, H);
  var range = 46;
  if (miniMapReady && (miniMapSmall || miniMapImage)) {
    var ms = miniMapSmall || miniMapImage;
    var pxM = ms.width / 3456, pyM = ms.height / 2496;
    var srcCx = (G.x + 1728) * pxM;
    var srcCy = (1248 - G.y) * pyM;
    var srcW = range * 2 * pxM, srcH = range * 2 * pyM;
    try {
      c.drawImage(ms, srcCx - srcW / 2, srcCy - srcH / 2, srcW, srcH, 0, 0, W, H);
    } catch (e) {}
    c.fillStyle = 'rgba(7,11,18,.38)';
    c.fillRect(0, 0, W, H);
  } else {
    c.fillStyle = '#0b1119';
    c.fillRect(0, 0, W, H);
  }
  var scale = W / (range * 2);
  function toMap(x, y) { return [cx + (x - G.x) * scale, cy - (y - G.y) * scale]; }
  var sp = getSpawns();
  for (var i = 0; i < sp.length; i++) {
    if (i === G.place) continue;
    var mp = toMap(sp[i][0], sp[i][1]);
    if (mp[0] < 8 || mp[0] > W - 8 || mp[1] < 8 || mp[1] > H - 8) continue;
    c.beginPath(); c.arc(mp[0], mp[1], 3, 0, PI * 2);
    c.fillStyle = 'rgba(255,255,255,.5)'; c.fill();
  }
  for (var k = 0; k < ITEMS.length; k++) {
    var it = ITEMS[k]; if (it.broken) continue;
    var ip = toMap(it.x, it.y);
    if (ip[0] < 7 || ip[0] > W - 7 || ip[1] < 7 || ip[1] > H - 7) continue;
    c.beginPath(); c.arc(ip[0], ip[1], 3.4, 0, PI * 2);
    c.fillStyle = it.good ? '#69e39f' : '#ff5c64'; c.fill();
  }
  for (var vv = 0; vv < VEHICLES.length; vv++) {
    var vv2 = VEHICLES[vv]; if (vv2.hidden || vv2.broken) continue;
    var vp = toMap(vv2.x, vv2.y);
    if (vp[0] < 7 || vp[0] > W - 7 || vp[1] < 7 || vp[1] > H - 7) continue;
    c.beginPath(); c.arc(vp[0], vp[1], 4.2, 0, PI * 2);
    c.fillStyle = 'rgba(90,235,245,.22)'; c.fill();
    c.beginPath(); c.arc(vp[0], vp[1], 2.5, 0, PI * 2);
    c.fillStyle = '#6ff2f7'; c.fill();
  }
  for (var pk = 0; pk < PICKUPS.length; pk++) {
    var pu = PICKUPS[pk]; if (!pu.active) continue;
    var pp = toMap(pu.x, pu.y);
    if (pp[0] < 7 || pp[0] > W - 7 || pp[1] < 7 || pp[1] > H - 7) continue;
    c.beginPath(); c.arc(pp[0], pp[1], 4.6, 0, PI * 2);
    c.fillStyle = 'rgba(255,255,255,.24)'; c.fill();
    c.beginPath(); c.arc(pp[0], pp[1], 2.8, 0, PI * 2);
    c.fillStyle = PICKUP_DEFS[pu.kind] ? PICKUP_DEFS[pu.kind].color : '#ffd34e'; c.fill();
  }
  /* 飞机零件（金点）/ 拼装点 / 小飞机 / 奶蛙线索 */
  if (!G.planeBuilt) {
    for (var pi = 0; pi < PLANE_PARTS.length; pi++) {
      var par = PLANE_PARTS[pi]; if (par.collected) continue;
      var ap = toMap(par.x, par.y);
      if (ap[0] < 7 || ap[0] > W - 7 || ap[1] < 7 || ap[1] > H - 7) continue;
      c.save(); c.translate(ap[0], ap[1]); c.rotate(Math.PI / 4);
      c.fillStyle = 'rgba(255,212,94,.25)'; c.fillRect(-5.5, -5.5, 11, 11);
      c.fillStyle = '#ffd45e'; c.fillRect(-3.2, -3.2, 6.4, 6.4);
      c.restore();
    }
  }
  var homeP = toMap(PLANE.x, PLANE.y);
  if (homeP[0] > 8 && homeP[0] < W - 8 && homeP[1] > 8 && homeP[1] < H - 8) {
    if (G.planeBuilt) {
      c.beginPath(); c.arc(homeP[0], homeP[1], 4.6, 0, PI * 2);
      c.fillStyle = 'rgba(159,232,240,.3)'; c.fill();
      c.beginPath(); c.arc(homeP[0], homeP[1], 2.7, 0, PI * 2);
      c.fillStyle = '#f2604a'; c.fill();
    } else if (allPartsCollected()) {
      c.beginPath(); c.arc(homeP[0], homeP[1], 5 + Math.sin(performance.now() / 240) * 1.2, 0, PI * 2);
      c.strokeStyle = '#ffd45e'; c.lineWidth = 2; c.stroke();
    }
  }
  var fdistM = Math.hypot(FROG.x - G.x, FROG.y - G.y);
  if ((G.frogFound || fdistM < 26) && !G.onFrog) {
    var fpM = toMap(FROG.x, FROG.y);
    if (fpM[0] > 8 && fpM[0] < W - 8 && fpM[1] > 8 && fpM[1] < H - 8) {
      var blink = 0.45 + 0.4 * Math.abs(Math.sin(performance.now() / 320));
      c.beginPath(); c.arc(fpM[0], fpM[1], 4.8, 0, PI * 2);
      c.fillStyle = 'rgba(242,207,78,' + (blink * 0.35).toFixed(2) + ')'; c.fill();
      c.beginPath(); c.arc(fpM[0], fpM[1], 2.6, 0, PI * 2);
      c.fillStyle = 'rgba(242,207,78,' + blink.toFixed(2) + ')'; c.fill();
    }
  }
  for (var d = 0; d < G.drones.length; d++) {
    var dp = toMap(G.drones[d].x, G.drones[d].y);
    if (dp[0] < 8 || dp[0] > W - 8 || dp[1] < 8 || dp[1] > H - 8) continue;
    c.beginPath(); c.arc(dp[0], dp[1], 7, 0, PI * 2);
    c.fillStyle = 'rgba(255,40,55,.22)'; c.fill();
    c.beginPath(); c.arc(dp[0], dp[1], 3.8, 0, PI * 2);
    c.fillStyle = '#ff3346'; c.fill();
  }
  c.save();
  c.translate(cx, cy);
  c.rotate(G.yaw * RAD);
  c.beginPath(); c.moveTo(0, -14); c.lineTo(9, 10); c.lineTo(0, 6); c.lineTo(-9, 10); c.closePath();
  c.fillStyle = '#fff'; c.fill();
  c.strokeStyle = 'rgba(7,11,18,.9)'; c.lineWidth = 2.5; c.stroke();
  c.restore();
  c.fillStyle = 'rgba(255,255,255,.68)';
  c.font = '600 20px Bahnschrift,system-ui,sans-serif';
  c.textAlign = 'center';
  c.fillText('N', cx, 30);
}

/* ============================================================
   13. 开场 / 选猫 / 开始
   ============================================================ */
var landingRends = [], landingAnim = 0, landingLast = 0;
function statRow(label, val, hot) {
  var pct = Math.max(0, Math.min(100, (val / 5) * 100));
  return '<div class="hg-stat' + (hot ? ' hot' : '') + '"><span>' + label + '</span><span class="track"><i style="width:' + pct + '%"></i></span><b>' + val + '</b></div>';
}
function statCell(label, value, unit, note) {
  return '<div class="hg-stat"><span class="sl">' + label + '</span><span class="sv">' + value +
    '<small>' + unit + '</small></span><span class="se">' + note + '</span></div>';
}
function updateStats() {
  var box = $('hgStats'); if (!box) return;
  var c = COATS[G.cat] || {};
  if ($('hgStageName')) $('hgStageName').textContent = c.name || '';
  if ($('hgStageDesc')) $('hgStageDesc').textContent = c.desc || '';
  if ($('hgStageIndex')) $('hgStageIndex').textContent = ('0' + (G.cat + 1)).slice(-2) + ' / 0' + COATS.length;
  if (landingRends.length) landingRends[0].coat = G.cat;
  var sp = 2.6 * effSpeed(c), boostSp = 7.2 * effSpeed(c), jh = 1.02 * effJump(c), reach = 1.55 + effPower(c) * 0.45;
  box.innerHTML =
    statCell('速度', sp.toFixed(2), 'm/s', '冲刺 ' + boostSp.toFixed(2) + ' m/s') +
    statCell('弹跳', jh.toFixed(2), 'm', '初始跳高') +
    statCell('破坏', reach.toFixed(2), 'm', '爪距') +
    statCell('好运', '×' + (0.7 + effLuck(c) * 0.3).toFixed(2), '', '鱼获');
}
function buildRoster() {
  var wrap = $('hgRoster'); if (!wrap) return;
  wrap.innerHTML = ''; landingRends = [];
  COATS.forEach(function (c, i) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hg-cat-tab' + (i === G.cat ? ' on' : '');
    btn.innerHTML = '<b>' + (c.name || '') + '</b><small>' + (c.desc || '') + '</small>';
    btn.onclick = function () {
      G.cat = i;
      var tabs = wrap.querySelectorAll('.hg-cat-tab');
      for (var k = 0; k < tabs.length; k++) tabs[k].classList.toggle('on', k === i);
      updateStats();
    };
    wrap.appendChild(btn);
  });
  var heroCv = $('hgHeroCat');
  if (heroCv && window.Cat3D && Cat3D.CatRenderer) {
    landingRends.push({ cv: heroCv, coat: G.cat, renderer: new Cat3D.CatRenderer(heroCv, { lod: 1, pixelRatio: HG_DPR }) });
  }
  updateStats();
}
function buildSelectors() {
  var box = $('hgSelectors'); if (!box) return;
  box.innerHTML = '';
  function group(label, kind) {
    var wrap = document.createElement('div'); wrap.className = 'hg-pick-group';
    var lb = document.createElement('span'); lb.className = 'hg-pick-label'; lb.textContent = label; wrap.appendChild(lb);
    var opts = document.createElement('div'); opts.className = 'hg-pick-opts'; opts.dataset.kind = kind; wrap.appendChild(opts);
    box.appendChild(wrap);
    return opts;
  }
  var mo = group('猫模型', 'model');
  MODEL_LABELS.forEach(function (m) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'hg-pick-opt' + (G.model === m[0] ? ' on' : ''); b.textContent = m[1];
    b.onclick = function () {
      G.model = m[0];
      var all = mo.querySelectorAll('.hg-pick-opt');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('on', all[i] === b);
      toast('猫模型：' + m[1] + ' · 写实绒毛');
    };
    mo.appendChild(b);
  });
  var so = group('季节', 'season');
  SEASONS.forEach(function (sn, i) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'hg-pick-opt' + (G.season === i ? ' on' : ''); b.textContent = sn;
    b.onclick = function () {
      G.season = i;
      var all = so.querySelectorAll('.hg-pick-opt');
      for (var k = 0; k < all.length; k++) all[k].classList.toggle('on', all[k] === b);
    };
    so.appendChild(b);
  });
}
function animateLanding(now) {
  landingAnim = requestAnimationFrame(animateLanding);
  if (now - landingLast < 33) return;
  landingLast = now;
  var t = performance.now() / 1000;
  landingRends.forEach(function (o, i) {
    var aspect = (o.cv.clientWidth || 148) / (o.cv.clientHeight || 150);
    var P = perspective(42 * RAD, aspect, 0.01, 50);
    var eye = [Math.sin(t * 0.4 + i) * 0.35 + 0.15, 1.35, 0.55];
    var V = lookAt(eye, [0, 0.05, 0.42], [0, 0, 1]);
    o.renderer.draw({
      coat: o.coat, position: [0, 0, 0], yaw: Math.sin(t * 0.6 + i * 1.3) * 0.28,
      eye: eye, view: V, proj: P, sun: [0.5, 0.3, 0.8], gait: t * 2, speed: 0,
      time: t, visible: true, model: G.model
    });
  });
}
function disposeLanding() {
  if (landingAnim) { cancelAnimationFrame(landingAnim); landingAnim = 0; }
  landingRends.forEach(function (o) {
    try {
      var gl = o.renderer.gl, ext = gl && gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
      o.cv.width = 1; o.cv.height = 1;
    } catch (e) {}
  });
  landingRends = [];
}
var loadPct = 0, loadTimer = 0;
function setLoadingProgress(pct, text) {
  var fill = $('hgLoadingFill'), pctEl = $('hgLoadingPct'), txt = $('hgLoadingText');
  loadPct = Math.max(loadPct, Math.min(100, pct || 0));
  if (fill) fill.style.width = loadPct + '%';
  if (pctEl) pctEl.textContent = Math.round(loadPct) + '%';
  if (txt && text) txt.textContent = text;
}
function startLoadingTicker() {
  /* 引擎没有进度回调，用一个缓慢逼近 92% 的假进度；真正就绪时直接跳到 100%。 */
  clearInterval(loadTimer);
  loadPct = 0;
  setLoadingProgress(6, '正在展开三维校园…');
  loadTimer = setInterval(function () {
    if (loadPct >= 92) return;
    setLoadingProgress(Math.min(92, loadPct + (92 - loadPct) * 0.06 + 1), null);
  }, 260);
}
function setStartEnabled(on) {
  var b = $('hgStartBtn'); if (!b) return;
  b.disabled = !on;
  b.textContent = on ? '开始猫生' : '正在展开三维校园…';
  var start = $('hgStart');
  if (start) start.classList.toggle('ready', !!on);
  if (on) {
    clearInterval(loadTimer);
    setLoadingProgress(100, '校园已就绪');
    /* 隐藏校园引擎自带的绿色加载屏，避免和我们自己的开场重叠。 */
    try { var v = document.getElementById('landing'); if (v) v.hidden = true; } catch (e) {}
  }
}
function setMainRenderer() {
  /* 只保留毛绒猫 */
}
function setCat(i) {
  if (i < 0 || i >= COATS.length) return;
  G.cat = i;
  toast('化身：' + COATS[i].name);
  renderHud(true);
}
function setView(v) {
  if (G.riding && v === 1) G.camYaw = G.yaw;
  G.view = v;
  if (v === 1) {
    G.pitch = clamp(G.pitch, -55 * RAD, 75 * RAD);
    toast('猫眼视角');
  } else {
    G.pitch = clamp(G.pitch, -25 * RAD, 60 * RAD);
    toast('第三人称');
  }
  updateCrosshair();
}
function toggleView() { setView(G.view === 1 ? 3 : 1); }
function toggleUpright() {
  if (G.riding) { endRide(false); return; }
  if (G.pilot || G.onFrog) return;
  if (G.upright === null) G.upright = !!(COATS[G.cat] && COATS[G.cat].upright);
  G.upright = !G.upright;
  toast(G.upright ? '站起来了 · 直立行走' : '蹲下 · 四足行走');
  renderHud(true);
}

/* ============================================================
   14. 出生 / 重生
   ============================================================ */
function nearestNavClear(x, y) {
  if (walkablePoint(x, y)) return [x, y];
  for (var r = 0.5; r < 60; r += 0.5) {
    for (var i = 0; i < 24; i++) {
      var a = i / 24 * PI * 2;
      var px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (walkablePoint(px, py)) return [px, py];
    }
  }
  return [x, y];
}
function spawnAt(i) {
  if (G.riding) endRide(true);
  var sp = getSpawns();
  i = ((i % sp.length) + sp.length) % sp.length;
  var s = sp[i] || [0, 0, 0];
  G.place = i;
  var p = nearestNavClear(s[0], s[1]);
  G.x = p[0]; G.y = p[1]; G.baseZ = s[2] || 0;
  G.z = groundAt(G.x, G.y, baseHeight(G.x, G.y) + 1);
  G.yaw = Math.atan2(-G.x, -G.y) / RAD;
  G.camYaw = G.yaw;
  G.pitch = 14 * RAD;
  G.vx = G.vy = G.vz = 0;
  G.grounded = true; G.coyote = 0; G.jumpBuf = 0; G.landT = 0; G.attackT = 0;
  G.camDist = G.camDistTarget = 4.0;
  G.camArm = 4.0; G.camSprintKick = 0;
  G.stamina = 100; G.sprintLock = false;
  seedItems();
  renderHud(true);
}
function startGame() {
  if (!G.engineReady) {
    if (window.campusRenderer && window.__simSites) {
      G.engineReady = true;
      installRenderHook();
      setStartEnabled(true);
    } else return;
  }
  if (G.running) return;
  G.running = true; G.started = true;
  G.health = 100; G.heat = 0; G.stars = 0; G.drones = [];
  G.fish = 0; G.merit = 0; G.breaks = 0; G.dents = 0;
  G.stamina = 100; G.sprinting = false; G.sprintLock = false; G.sprintExhausted = false; G.sprintRegenT = 0;
  if (BUILDING_DENTS.length) {
    for (var di = 0; di < BUILDING_DENTS.length; di++) {
      try { BUILDING_DENTS[di].mesh.geometry.dispose(); BUILDING_DENTS[di].mesh.material.dispose(); catRenderer.scene.remove(BUILDING_DENTS[di].mesh); } catch (e) {}
    }
    BUILDING_DENTS.length = 0;
  }
  G.invuln = 0; G.lastHurtAt = -1e9; G.lastBadAt = -1e9;
  G.combo = 0; G.comboUntil = 0; G.mintUntil = 0; G._wasOnRoof = false;
  G.riding = null; G.battery = 100; G.nearestRide = null; G.rideThrottle = 0;
  PEOPLE_TARGET = (HG_MOBILE ? 2 : 3) + Math.floor(Math.random() * 3);
  PEOPLE_LAST_SPAWN = 0;
  PED_AUTO_NEXT = performance.now() + 15000 + Math.random() * 20000;
  G.view = 3; G.camYaw = 0; G.pitch = 14 * RAD;
  G.camDist = G.camDistTarget = 4.0; G.camArm = 4.0;
  G.lastFrame = performance.now();
  G._fpsT = G.lastFrame; G._fpsN = 0; G.fps = 0;
  document.body.classList.add('sim-mode');
  $('hgStart').classList.add('hide');
  try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
  $('hgCrosshair').style.display = 'none';
  try { if (typeof mode !== 'undefined' && !mode && typeof toggle === 'function') toggle(true); } catch (e) {}
  /* 进入漫游/生成地形：mode、toggle、request 都在上游引擎的闭包里，外部够不到；
     但 window.onresize 会 `if(mode) request()` 触发地形流式加载。开始游戏后连续派发 resize，
     把"地面+建筑"瓦片真正生成出来（此前作者用 toggle(true) 的写法因私有变量而空转，导致只剩天空和树）。 */
  try {
    var kicks = [120, 450, 1200, 2600], _k;
    for (_k = 0; _k < kicks.length; _k++) (function (d) {
      setTimeout(function () { try { window.dispatchEvent(new Event('resize')); } catch (e) {} }, d);
    })(kicks[_k]);
  } catch (e) {}

  try { if (typeof leaveRide === 'function') leaveRide(); } catch (e) {}
  try { if (typeof stopAuto === 'function') stopAuto(); } catch (e) {}
  try { if (typeof season !== 'undefined') season = G.season; } catch (e) {}
  disposeLanding();
  var sp = getSpawns(), start = Math.min(17, Math.max(0, sp.length - 1));
  spawnAt(start);
  seedVehicles();
  seedPickups();
  seedFun();
  initMissions();
  refreshWanted();
  refreshRideButtons();
  renderHud(true);
  updateCrosshair();
  showBanner('校园大扫除', '去拆 3 件垃圾；小蓝 / 黄小黄停在牌坊旁的校园停车点');
  toast('化身「' + (COATS[G.cat] || {}).name + '」· 共享电动车在原版停车点 · 近车按 R · 路上有人');
  if (window.CatChaos) CatChaos.syncItems(ITEMS);
  syncEngineView();
}

/* ============================================================
   15. 输入
   ============================================================ */
window.addEventListener('keydown', function (e) {
  if (!G.running) return;
  var k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  e.stopImmediatePropagation();
  keys[k] = true;
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].indexOf(k) >= 0) e.preventDefault();
  if (k === ' ' && !e.repeat) jump();
  if (k === 'j' && !e.repeat) attack();
  if (k === 'q' && !e.repeat) setView(1);
  if (k === 'e' && !e.repeat) setView(3);
  if (k === 'f' && !e.repeat) toggleUpright();
  if (k === 'r' && !e.repeat) toggleRide();
  if (k === 't' && !e.repeat) interactNearestPerson();
  if (k === 'escape' && !e.repeat) { closeDialog(); toggleUpgrade(false); }
  if (k === 'u' && !e.repeat) toggleUpgrade();
  if (k === 'c' && !e.repeat) recenterCamera();
  if (k >= '1' && k <= '5' && !e.repeat) setCat(+k - 1);
}, true);
window.addEventListener('keyup', function (e) {
  keys[e.key.toLowerCase()] = false;
  if (G.running && !e.ctrlKey && !e.metaKey && !e.altKey) e.stopImmediatePropagation();
}, true);
window.addEventListener('blur', function () {
  for (var k in keys) keys[k] = false;
  G.touchSprint = false;
});
window.addEventListener('pointerdown', function (e) {
  if (!G.running) return;
  var t = e.target;
  if (t && t.closest && t.closest('button,input,select,textarea,.hg-label,#hgStart,#hgJoy')) return;
  dragging = { x: e.clientX, y: e.clientY, id: e.pointerId };
  document.body.classList.add('hg-grabbing');
  e.stopImmediatePropagation();
}, true);
window.addEventListener('pointermove', function (e) {
  if (!G.running || !dragging || dragging.id !== e.pointerId) return;
  var dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
  dragging.x = e.clientX; dragging.y = e.clientY;
  G.camYaw = ((G.camYaw + dx * 0.22) % 360 + 360) % 360;
  var lo = G.view === 1 ? -55 * RAD : -25 * RAD, hi = G.view === 1 ? 75 * RAD : 60 * RAD;
  G.pitch = clamp(G.pitch + dy * 0.16 * RAD, lo, hi);
  G.lastDragAt = performance.now();
  e.stopImmediatePropagation();
}, true);
function endDrag(e) {
  if (dragging && dragging.id === e.pointerId) {
    dragging = null;
    document.body.classList.remove('hg-grabbing');
    if (G.running) e.stopImmediatePropagation();
  }
}
window.addEventListener('pointerup', endDrag, true);
window.addEventListener('pointercancel', endDrag, true);
window.addEventListener('wheel', function (e) {
  if (!G.running) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (G.view !== 3) { toast('第三人称下滚轮缩放（E 切回）'); return; }
  var d = e.deltaY > 0 ? 0.38 : -0.38;
  G.camDistTarget = clamp(G.camDistTarget + d, 2.2, 7.0);
}, { capture: true, passive: false });

function bindButton(el, down, up, click) {
  if (!el) return;
  if (down) el.addEventListener('pointerdown', function (e) { e.preventDefault(); down(e); });
  if (up) {
    el.addEventListener('pointerup', function (e) { e.preventDefault(); up(e); });
    el.addEventListener('pointercancel', function (e) { e.preventDefault(); up(e); });
    el.addEventListener('pointerleave', function (e) { up(e); });
  }
  if (click) el.addEventListener('click', function (e) { e.preventDefault(); click(e); });
}
function bindJoystick() {
  var base = $('hgJoy'), knob = $('hgJoyKnob');
  if (!base) return;
  var pid = null, cx = 0, cy = 0, R = 44;
  function apply(e) {
    var dx = (e.clientX - cx) / R, dy = (e.clientY - cy) / R;
    var len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    joy.x = dx; joy.y = dy; joy.active = true;
    if (knob) knob.style.transform = 'translate(' + (dx * 36).toFixed(1) + 'px,' + (dy * 36).toFixed(1) + 'px)';
  }
  function reset() {
    pid = null; joy.x = 0; joy.y = 0; joy.active = false;
    if (knob) knob.style.transform = 'translate(0,0)';
  }
  base.addEventListener('pointerdown', function (e) {
    if (!G.running) return;
    e.preventDefault(); e.stopPropagation();
    pid = e.pointerId;
    var r = base.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2; R = r.width * 0.37;
    try { base.setPointerCapture(pid); } catch (err) {}
    apply(e);
  });
  base.addEventListener('pointermove', function (e) {
    if (pid === null || e.pointerId !== pid) return;
    e.preventDefault(); e.stopPropagation(); apply(e);
  });
  function end(e) {
    if (pid === null || e.pointerId !== pid) return;
    e.preventDefault(); e.stopPropagation(); reset();
  }
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);
  base.addEventListener('lostpointercapture', function () { if (pid !== null) reset(); });
}
function bindUi() {
  var buttons = document.querySelectorAll('#hgAbilities [data-act]');
  for (var i = 0; i < buttons.length; i++) {
    (function (b) {
      var act = b.dataset.act;
      if (act === 'jump') {
        b.onclick = function () { jump(); };
        b.addEventListener('pointerdown', function (e) { e.preventDefault(); G.touchJump = true; });
        b.addEventListener('pointerup', function () { G.touchJump = false; });
        b.addEventListener('pointercancel', function () { G.touchJump = false; });
        b.addEventListener('pointerleave', function () { G.touchJump = false; });
      }
      else if (act === 'attack' || act === 'attackBtn') b.onclick = function () { attack(); };
      else if (act === 'stand') b.onclick = function () {
        if (G.riding || G.pilot || G.onFrog) toggleRide();
        else toggleUpright();
      };
      else if (act === 'view') b.onclick = function () { toggleView(); };
      else if (act === 'cat') b.onclick = function () { setCat((G.cat + 1) % Math.max(1, COATS.length)); };
      else if (act === 'sound') b.onclick = function () { meow(1); };
      else if (act === 'sprint') {
        b.addEventListener('pointerdown', function (e) { e.preventDefault(); G.touchSprint = true; b.classList.add('on'); });
        b.addEventListener('pointerup', function () { G.touchSprint = false; b.classList.remove('on'); });
        b.addEventListener('pointercancel', function () { G.touchSprint = false; b.classList.remove('on'); });
        b.addEventListener('pointerleave', function () { G.touchSprint = false; b.classList.remove('on'); });
      }
    })(buttons[i]);
    buttons[i].addEventListener('click', function () { try { this.blur(); } catch (e) {} });
  }
  var rp = $('hgRidePrompt');
  if (rp) rp.onclick = function () {
    try { rp.blur(); } catch (e) {}
    toggleRide();
  };
  var ub = $('hgUpgBtn');
  if (ub) ub.onclick = function () { try { ub.blur(); } catch (e) {} toggleUpgrade(); };
  var uc = $('hgUpgClose');
  if (uc) uc.onclick = function () { toggleUpgrade(false); };
  var quit = $('hgQuit');
  if (quit) quit.onclick = function () { G.running = false; document.body.classList.remove('sim-mode'); location.reload(); };
  var mb = $('hgMusicBtn');
  if (mb) mb.onclick = function () { uiClick(); toggleMusic(); };
  var start = $('hgStartBtn');
  if (start) start.onclick = startGame;
  var ch = $('catLayer');
  if (ch) {
    ch.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
}

/* ============================================================
   16. 主循环
   ============================================================ */
function hitStop(sec) {
  if (!G.running) return;
  G.hitStopT = Math.max(G.hitStopT || 0, sec || 0.06);
}
function update(dt, now) {
  if (G.shakeT > 0) G.shakeT = Math.max(0, G.shakeT - dt);
  musicTick();
  /* 命中顿帧：砸碎东西的瞬间让 gameplay 停一拍，但镜头/粒子/画面照常推进，看起来像一次冲击停顿。 */
  if (G.hitStopT > 0) {
    G.hitStopT = Math.max(0, G.hitStopT - dt);
    updateCamera(dt);
    updatePlace(now);
    if (window.CatChaos) CatChaos.update(dt, now / 1000);
    if (now - G.hudLast > 85) { G.hudLast = now; renderHud(); updateCrosshair(); drawMiniMap(); }
    syncEngineView();
    return;
  }
  updateMovement(dt);
  if (G.onRoof && !G._wasOnRoof) missionEvent('climb');
  G._wasOnRoof = G.onRoof;
  for (var rv = 0; rv < VEHICLES.length; rv++) {
    var rvv = VEHICLES[rv];
    if (rvv !== G.riding && !rvv.hidden && rvv.battery < 100) rvv.battery = Math.min(100, rvv.battery + dt * 4.0);
  }
  /* 骑车时让镜头慢慢回到车尾；步行时不自动转镜头（避免按住 A/D 绕圈）。 */
  if (G.riding && G.view === 3 && G.speed > 1.0 && now - (G.lastDragAt || -1e9) > 650) {
    G.camYaw = ((G.camYaw + angleDiff(G.yaw, G.camYaw) * Math.min(1, dt * 2.8)) % 360 + 360) % 360;
  }
  updateCamera(dt);
  updatePlace(now);
  updatePeople(dt, now);
  updateAfterMove(dt, now);
  updatePickups(dt, now);
  updateFun(dt, now);
  updatePursuit(dt, now);
  missionTick();
  if (window.CatChaos) CatChaos.update(dt, now / 1000);
  if (now - G.hudLast > 85) {
    G.hudLast = now;
    renderHud();
    updateCrosshair();
    drawMiniMap();
  }
  syncEngineView();
}
function frame(now) {
  requestAnimationFrame(frame);
  G._lastTick = now;
  if (!G.running) { G.lastFrame = now; return; }
  var dt = Math.min(0.05, Math.max(0, (now - G.lastFrame) / 1000));
  G.lastFrame = now;
  G.frameCount++;
  G._fpsN++;
  if (now - G._fpsT > 1000) {
    G.fps = Math.round(G._fpsN * 1000 / (now - G._fpsT));
    G._fpsT = now; G._fpsN = 0;
    /* 弱显卡防卡顿：FPS 持续偏低时自动降一次画质（一次性、不振荡）。
       FPS 恢复后迟滞升回，避免在阈值附近反复跳变。 */
    if (G.running && G.fps > 0) {
      if (G.fps < 24) G._low = (G._low || 0) + 1; else if (G.fps > 50) G._low = 0;
      if (G._low >= 3 && HG_QUAL > 0.7) { hgSetQuality(0.7); G._low = 0; }
      if (G.fps > 50) G._hi = (G._hi || 0) + 1; else G._hi = 0;
      if (G._hi >= 600 && HG_QUAL < 1) { hgSetQuality(1, true); G._hi = 0; }
    }
  }
  update(dt, now);
}
function accountArrest() {}

/* ============================================================
   16b. 自适应画质 + WebGL 上下文丢失恢复（弱显卡防“地面消失/卡死”）
   ============================================================ */
function hgSetQuality(q, silent) {
  if (HG_QUAL === q) return;
  HG_QUAL = q;
  applyMobileMode();
  try {
    var cr = window.campusRenderer;
    if (cr) {
      if (typeof cr.setPixelRatio === 'function') cr.setPixelRatio(window.devicePixelRatio);
      else if (typeof cr.resize === 'function') cr.resize();
    }
    window.dispatchEvent(new Event('resize'));
  } catch (e) {}
  try { if (catRenderer && catRenderer.setQuality) catRenderer.setQuality(q); } catch (e) {}
  if (!silent && q < 1 && typeof toast === 'function') toast('显卡压力较大，已自动降低画质以保证流畅');
}
function hgSetupGlResilience() {
  var world = $('world'), catc = $('catLayer');
  function bind(canvas, kind) {
    if (!canvas || canvas._hgBound) return; canvas._hgBound = 1;
    canvas.addEventListener('webglcontextlost', function (ev) {
      ev.preventDefault();
      G.glLost = kind;
      if (kind === 'campus') G.running = false;
      else if (kind === 'cat' && catRenderer) catRenderer.ready = false;
      if (typeof toast === 'function') toast(kind === 'campus' ? '显卡画面中断，正在尝试恢复；若长时间无画面请刷新页面' : '猫渲染已降级，不影响校园画面');
      try {
        var gl = (kind === 'campus' && window.campusRenderer && window.campusRenderer.gl) ? window.campusRenderer.gl
               : (kind === 'cat' && catRenderer ? catRenderer.gl : null);
        if (gl && gl.getExtension) { var ext = gl.getExtension('WEBGL_lose_context'); if (ext && ext.forceContextRestore) setTimeout(function () { try { ext.forceContextRestore(); } catch (e) {} }, 1200); }
      } catch (e) {}
    }, false);
    canvas.addEventListener('webglcontextrestored', function () {
      G.glLost = null;
      if (kind === 'campus') {
        G.running = true;
        try { if (window.campusRenderer && typeof window.campusRenderer.resize === 'function') window.campusRenderer.resize(); } catch (e) {}
        if (typeof toast === 'function') toast('显卡画面已恢复');
      } else if (catRenderer) { catRenderer.ready = true; }
    }, false);
  }
  bind(world, 'campus'); bind(catc, 'cat');
}
function boot() {
  G.baseZ = 0;
  applyMobileMode();
  window.addEventListener('resize', applyMobileMode);
  window.addEventListener('orientationchange', applyMobileMode);
  /* iOS Safari 要求 AudioContext 在用户手势内 resume；首次 pointerdown 解锁音频。 */
  function _hgUnlockAudio() {
    try { audio(); } catch (e) {}
    window.removeEventListener('pointerdown', _hgUnlockAudio);
    window.removeEventListener('keydown', _hgUnlockAudio);
  }
  window.addEventListener('pointerdown', _hgUnlockAudio);
  window.addEventListener('keydown', _hgUnlockAudio);
  /* 后台标签暂停音乐，省电。 */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      try { var ac = window._hgAC; if (ac && ac.state === 'running') ac.suspend(); } catch (e) {}
    } else {
      try { var ac2 = window._hgAC; if (ac2 && ac2.state === 'suspended') ac2.resume(); } catch (e) {}
      G._lastTick = performance.now(); /* 回到前台重置看门狗计时，避免误判卡死 */
    }
  });
  document.title = '华农猫模拟器 · SCAU 开放世界';
  initMiniMap();
  buildRoster();
  buildSelectors();
  animateLanding(performance.now());
  bindUi();
  bindJoystick();
  startLoadingTicker();
  setStartEnabled(false);
  /* 渲染器必须在覆盖层校准时创建；先创建基础猫渲染器。 */
  if (window.Cat3D && Cat3D.CatRenderer) {
    catRenderer = new Cat3D.CatRenderer($('catLayer'), { pixelRatio: HG_DPR });
    window.__hgMainRenderer = catRenderer;
  }
  if (window.CatChaos && catRenderer) {
    var shEl = $('catShadow');
    if (shEl) shEl.style.backgroundImage = 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%27100%27 height=%2750%27%3E%3Cellipse cx=%2750%27 cy=%2725%27 rx=%2748%27 ry=%2722%27 fill=%27rgba(0,0,0,.65)%27/%3E%3C/svg%3E")';
    CatChaos.init(catRenderer, { ground: function (x, y) { return baseHeight(x, y); } });
  }
  /* 等真实校园地图加载完成 */
  (function wait() {
    if (window.campusRenderer && window.__simSites) {
      G.engineReady = true;
      engineCanvas = $('world');
      installRenderHook();
      try { hgSetupGlResilience(); } catch (e) {}
      setStartEnabled(true);
      return;
    }
    setTimeout(wait, 160);
  })();
  requestAnimationFrame(frame);
  /* 卡死看门狗：主循环 6 秒无响应（渲染挂起/长 GC/显卡假死）弹出恢复面板。
     后台标签不计时（visibilitychange 回到前台时重置计时）。 */
  (function watchdog() {
    var freeze = $('hgFreeze'), countEl = $('hgFreezeCount'), autoT = null, left = 15;
    function doReload(low) {
      if (low) try { HG_QUAL = 0.55; } catch (e) {}
      try { localStorage.setItem('hgQual', String(HG_QUAL)); } catch (e) {}
      location.reload();
    }
    function showFreeze() {
      if (freeze.classList.contains('on')) return;
      freeze.classList.add('on');
      left = 15;
      countEl.textContent = left + ' 秒后自动刷新';
      autoT = setInterval(function () {
        left--;
        if (left <= 0) { clearInterval(autoT); location.reload(); return; }
        countEl.textContent = left + ' 秒后自动刷新';
      }, 1000);
    }
    $('hgFreezeReload').onclick = function () { clearInterval(autoT); doReload(false); };
    $('hgFreezeLow').onclick = function () { clearInterval(autoT); doReload(true); };
    setInterval(function () {
      if (document.hidden || !G.started) return;
      if (performance.now() - (G._lastTick || 0) > 6000) showFreeze();
    }, 2000);
    /* 开场加载超时：45 秒还没加载完也给一个手动重试入口。 */
    setTimeout(function () {
      if (!G.engineReady && !freeze.classList.contains('on')) {
        var btn = $('hgStartBtn');
        if (btn && btn.disabled) {
          btn.disabled = false;
          btn.textContent = '加载超时，点击重试';
        }
      }
    }, 45000);
  })();
}

/* ============================================================
   17. 调试测试接口（不参与游戏逻辑；默认不挂载，URL 加 ?debug=1 才暴露给自动化）
   ============================================================ */
var HG_DEBUG = /[?&]debug=1(?:&|$)/.test(location.search);
if (HG_DEBUG) window.__hg = {
  state: function () {
    return {
      x: G.x, y: G.y, z: G.z, yaw: G.yaw, camYaw: G.camYaw, view: G.view,
      vx: G.vx, vy: G.vy, speed: G.speed, grounded: G.grounded, vz: G.vz,
      camDist: G.camDist, camDistTarget: G.camDistTarget, camArm: G.camArm,
      model: G.model, running: G.running, cat: G.cat, upright: G.upright,
      health: G.health, heat: G.heat, stars: G.stars, drones: G.drones.length,
      mission: currentMission().title, missionProgress: G.missionProgress,
      fish: G.fish, merit: G.merit, breaks: G.breaks, fps: G.fps, dents: G.dents || 0, hitStop: +(G.hitStopT || 0).toFixed(3), upgrades: { speed: upLv('speed'), jump: upLv('jump'), power: upLv('power'), luck: upLv('luck'), stamina: upLv('stamina') },
      combo: G.combo, comboLeft: Math.max(0, Math.round(G.comboUntil - performance.now())), mintLeft: Math.max(0, Math.round(G.mintUntil - performance.now())), pickups: PICKUPS.length,
      frameCount: G.frameCount, engineDraws: G.engineDraws,
      riding: !!G.riding, battery: G.battery, vehicles: VEHICLES.length, people: PEOPLE.length, peopleTarget: PEOPLE_TARGET, items: ITEMS.length, catOccluded: G.catOccluded, sprintLock: G.sprintLock, sprinting: G.sprinting, stamina: G.stamina, climbing: G.climbing, gliding: G.gliding, onRoof: G.onRoof, roofMapReady: !!G.roofMap, wallMapReady: !!G.wallMap, wallPoints: G.wallMap ? G.wallMap.n : 0, climbTop: G.climbTop, occludedItems: ITEMS.filter(function (it) { return it.occluded; }).length, occludedVehicles: VEHICLES.filter(function (v) { return v.occluded; }).length, occludedPeople: PEOPLE.filter(function (p) { return p.occluded; }).length,
      nearestRide: G.nearestRide ? Math.hypot(G.nearestRide.x - G.x, G.nearestRide.y - G.y) : null,
      nearRide: (function () { var v = nearestVehicle(6.0); return v ? Math.hypot(v.x - G.x, v.y - G.y) : null; })(),
      sprintExhausted: !!G.sprintExhausted, sprintRegenT: +(G.sprintRegenT || 0).toFixed(2),
      parts: { wing: !!G.parts.wing, engine: !!G.parts.engine, tail: !!G.parts.tail, count: partCount(), all: allPartsCollected() },
      plane: { built: !!PLANE.built, x: PLANE.x, y: PLANE.y, z: PLANE.z, yaw: PLANE.yaw, speed: PLANE.speed, vz: PLANE.vz, airborne: !!PLANE.airborne, pilot: !!G.pilot, padVisible: !!(PLANE.padMesh && PLANE.padMesh.visible) },
      frog: { x: FROG.x, y: FROG.y, z: FROG.z, yaw: FROG.yaw, found: !!G.frogFound, onFrog: !!G.onFrog, rideDist: +(FROG.rideDist || 0).toFixed(2), nearNotified: !!FROG.nearNotified, dist: +Math.hypot(FROG.x - G.x, FROG.y - G.y).toFixed(2) },
      engineMs: +G.engineMs.toFixed(2), overlayMs: +G.overlayMs.toFixed(2)
    };
  },
  input: function (k, v) { keys[String(k).toLowerCase()] = !!v; },
  sightBlocked: function (x1, y1, x2, y2, z1, z2) { return sightBlocked(x1, y1, x2, y2, z1, z2); },
  walkableAt: function (x, y) { return walkablePoint(x, y); },
  roofAt: function (x, y) { return roofAt(x, y); },
  heightAt: function (x, y) { return baseHeight(x, y); },
  climbProbe: function (x, y, dx, dy) {
    var w = findClimbRaw(x, y, dx, dy, baseHeight(x, y));
    return w ? { top: +w.top.toFixed(2), dist: +w.dist.toFixed(2), nx: +w.nx.toFixed(2), ny: +w.ny.toFixed(2) } : null;
  },
  wallCountNear: function (x, y) { var a = nearbyWalls(x, y); return a ? a.length : 0; },
  jump: jump,
  /* 确定性单步：给测试/自动化用，不依赖 rAF（标签页挂起时 rAF 会降到 1fps）。*/
  step: function (n, dt) { var t = dt || 1 / 60; for (var i = 0; i < (n || 1); i++) update(t, performance.now()); },
  attack: attack,
  setView: setView,
  teleport: function (x, y, yaw) {
    if (G.riding) endRide(true);
    if (G.pilot) { G.pilot = false; PLANE.airborne = false; PLANE.speed = 0; PLANE.vz = 0; G.camDistTarget = 4.0; }
    if (G.onFrog) { G.onFrog = false; }
    var p = nearestNavClear(x, y);
    G.x = p[0]; G.y = p[1];
    if (typeof yaw === 'number') G.camYaw = yaw;
    G.z = baseHeight(G.x, G.y);
    G.vx = G.vy = G.vz = 0; G.grounded = true;
    G.camYaw = G.yaw = (typeof yaw === 'number' ? yaw : G.yaw);
  },
  items: function () {
    return ITEMS.map(function (it) {
      return { x: it.x, y: it.y, z: it.z, kind: it.kind, good: it.good, broken: it.broken, r: it.r, h: it.h, exclusive: !!it.exclusive, reward: it.reward || 1, occluded: !!it.occluded };
    });
  },
  breakNearest: function (good) {
    var best = null, bd = 1e9;
    for (var i = 0; i < ITEMS.length; i++) {
      var it = ITEMS[i]; if (it.broken) continue;
      if (good !== undefined && it.good !== good) continue;
      var d = Math.hypot(it.x - G.x, it.y - G.y);
      if (d < bd) { bd = d; best = it; }
    }
    if (best) { breakItem(best); return true; }
    return false;
  },
  setHeat: function (v) {
    G.heat = clamp(+v || 0, 0, 5);
    G.lastBadAt = performance.now();
    refreshWanted(true);
  },
  hurt: playerHurt,
  setUpright: function (v) { G.upright = (v === null ? null : !!v); },
  pickups: function () {
    return PICKUPS.map(function (pk) { return { kind: pk.kind, x: pk.x, y: pk.y, z: pk.z, active: pk.active }; });
  },
  quality: function () { return { hgQual: HG_QUAL, dpr: window.devicePixelRatio, glLost: G.glLost || null, fps: G.fps, engineCanvas: !!engineCanvas }; },
  setQuality: function (q) { hgSetQuality(q, false); },
  setModel: function (m) { if (m === 'plush') G.model = m; },
  vehicles: function () {
    return VEHICLES.map(function (v) {
      return { x: v.x, y: v.y, z: v.z, yaw: v.yaw, hidden: v.hidden, battery: v.battery, home: v.home, occluded: v.occluded };
    });
  },
  mountNearest: function () {
    var v = nearestVehicle(6.0);
    if (v) { startRide(v); return true; }
    return false;
  },
  people: function () {
    return PEOPLE.map(function (p) {
      var wsh = p.mesh && p.mesh.material && p.mesh.material.userData && p.mesh.material.userData.walker;
      return { x: p.x, y: p.y, yaw: p.yaw, count: p.count, modelIdx: p.modelIdx, name: p.name, skinIdx: p.skinIdx, idle: p.idle, walkAmt: p.walkAmt, petT: p.petT, cooldown: p.cooldown, occluded: p.occluded, stand: !!p.stand, approach: !!p.approach, autoPet: !!p.autoPet, spotName: p.spot ? p.spot.siteName : '', homeX: p.homeX, homeY: p.homeY, shaderWalk: wsh ? wsh.uniforms.uWalk.value : null, shaderPhase: wsh ? wsh.uniforms.uPhase.value : null };
    });
  },
  spawnPeople: function (n) {
    ensurePedSpots();
    for (var i = 0; i < (n || 1); i++) {
      var best = null, bd = 1e9;
      for (var k = 0; PED_SPOTS && k < PED_SPOTS.length; k++) {
        var s = PED_SPOTS[k];
        if (s.active) continue;
        var d = Math.hypot(s.x - G.x, s.y - G.y);
        if (d < bd) { bd = d; best = s; }
      }
      if (!best) break;
      spawnPerson(performance.now(), best);
    }
  },
  pedSpots: function () {
    ensurePedSpots();
    return (PED_SPOTS || []).map(function (s) {
      return { x: s.x, y: s.y, name: s.siteName, stand: !!s.stand, active: !!s.active };
    });
  },
  forceApproach: function () {
    var p = startProactiveApproach(performance.now());
    return p ? p.name : null;
  },
  interactNearest: function () { interactNearestPerson(); },
  endRide: function () { endRide(true); },
  setBattery: function (v) { G.battery = clamp(+v || 0, 0, 100); if (G.riding) G.riding.battery = G.battery; },
  giveFish: function (n) { G.fish += (n | 0); renderHud(true); renderUpgrade(); },
  fun: function () {
    return {
      parts: PLANE_PARTS.map(function (p) { return { id: p.id, name: p.name, x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: +p.z.toFixed(1), collected: p.collected }; }),
      plane: { x: +PLANE.x.toFixed(1), y: +PLANE.y.toFixed(1), z: +PLANE.z.toFixed(1), built: PLANE.built, airborne: PLANE.airborne },
      frog: { x: +FROG.x.toFixed(1), y: +FROG.y.toFixed(1), z: +FROG.z.toFixed(1) }
    };
  },
  collectPart: function (id) {
    for (var i = 0; i < PLANE_PARTS.length; i++) if (PLANE_PARTS[i].id === id || id === undefined) { collectPart(PLANE_PARTS[i]); if (id !== undefined) break; }
    return partCount();
  },
  toggleRide: toggleRide,
  openUpgrade: function () { toggleUpgrade(true); },
  start: startGame
};
boot();
window.catRenderer = catRenderer;
})();

