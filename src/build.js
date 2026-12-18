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
