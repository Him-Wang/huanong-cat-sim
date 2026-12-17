// Offline roof-height map extraction for the campus map.
// Reads the gzip+delta packed built/fine geometry, keeps upward-facing triangles,
// and rasterises their top surfaces into a compact 2m height grid.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'vendor/wushan-ride.html'), 'utf8');

// Pull the pure expandCells function from the campus engine.
const fnStart = html.indexOf('function expandCells(bytes){');
const fnEnd = html.indexOf("if(typeof module!=='undefined')module.exports={expandCells};", fnStart);
if (fnStart < 0 || fnEnd < 0) throw new Error('expandCells not found');
const expandCells = new Function(html.slice(fnStart, fnEnd) + '\nreturn expandCells;')();

function readScript(id) {
  const re = new RegExp('<script[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)</script>');
  const m = html.match(re);
  if (!m) throw new Error('script ' + id + ' missing');
  const gz = Buffer.from(m[1].trim(), 'base64');
  return zlib.gunzipSync(gz);
}

const X0 = -1500, X1 = 1510, Y0 = -780, Y1 = 1090;
const CELL = 2;
const W = Math.ceil((X1 - X0) / CELL), H = Math.ceil((Y1 - Y0) / CELL);
const heights = new Int16Array(W * H).fill(-32768);
const groupsOut = [];
let triCount = 0, roofTris = 0;

function process(id) {
  const gz = readScript(id);
  const src = new Uint8Array(gz);
  const bytes = Buffer.from(expandCells(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength)));
  const headerLen = bytes.readUInt32LE(0);
  const groups = JSON.parse(bytes.subarray(4, 4 + headerLen).toString('utf8'));
  const packed = new Uint8Array(bytes.buffer, bytes.byteOffset + 4 + headerLen, bytes.length - 4 - headerLen);
  const dv = new DataView(packed.buffer, packed.byteOffset, packed.byteLength);
  // World-space group extents for diagnostics.
  groupsOut.push({ id, groups: groups.length, verts: packed.length / 14, maxZ: Math.max(...groups.map(g => g[4]), -1e9) });
  let off = 0;
  for (const g of groups) {
    const end = off + g[0] * 14;
    const ox = g[2], oy = g[3], oz = g[4], ux = g[5], uy = g[6], uz = g[7];
    for (; off < end; off += 42) {
      const ax = ox + ux * dv.getInt16(off, true);
      const ay = oy + uy * dv.getInt16(off + 2, true);
      const az = oz + uz * dv.getInt16(off + 4, true);
      const bx = ox + ux * dv.getInt16(off + 14, true);
      const by = oy + uy * dv.getInt16(off + 16, true);
      const bz = oz + uz * dv.getInt16(off + 18, true);
      const cx = ox + ux * dv.getInt16(off + 28, true);
      const cy = oy + uy * dv.getInt16(off + 30, true);
      const cz = oz + uz * dv.getInt16(off + 34, true);
      triCount++;
      // projected XY normal; positive = upward-facing roof/terrace surface.
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 0.001) continue;
      if (area < 0) continue;
      roofTris++;
      const minX = Math.max(0, Math.floor((Math.min(ax, bx, cx) - X0) / CELL));
      const maxX = Math.min(W - 1, Math.floor((Math.max(ax, bx, cx) - X0) / CELL));
      const minY = Math.max(0, Math.floor((Math.min(ay, by, cy) - Y0) / CELL));
      const maxY = Math.min(H - 1, Math.floor((Math.max(ay, by, cy) - Y0) / CELL));
      for (let gy = minY; gy <= maxY; gy++) {
        for (let gx = minX; gx <= maxX; gx++) {
          const px = X0 + (gx + 0.5) * CELL, py = Y0 + (gy + 0.5) * CELL;
          const u = ((px - ax) * (cz - az) - (py - ay) * (cx - ax)) / area;
          const v = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / area;
          // Better barycentric for z:
          const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
          const uu = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den;
          const vv = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den;
          if (uu < -0.0001 || vv < -0.0001 || uu + vv > 1.0001) continue;
          const z = uu * az + vv * bz + (1 - uu - vv) * cz;
          const idx = gy * W + gx;
          const q = Math.round(z * 10);
          if (q > heights[idx]) heights[idx] = Math.max(-32767, Math.min(32767, q));
        }
      }
    }
  }
}

process('built');
process('fine');

// Diagnostics: a handful of known spots.
function roofAt(x, y) {
  const gx = Math.floor((x - X0) / CELL), gy = Math.floor((y - Y0) / CELL);
  if (gx < 0 || gy < 0 || gx >= W || gy >= H) return null;
  const q = heights[gy * W + gx];
  return q === -32768 ? null : q / 10;
}
console.log('grid', W, H, 'tris', triCount, 'upward', roofTris);
console.log('groups', JSON.stringify(groupsOut));
for (const [name, x, y] of [['牌坊', -134.5, -552], ['行政楼', -452, -226], ['紫荆桥', 465, -484], ['教五', 678, 384], ['三教', -673, 131]]) {
  console.log(name, x, y, 'roof', roofAt(x, y));
}
// Pack: uint32 W,H, float X0,Y0,Cell then Int16 heights. gzip.
const head = Buffer.alloc(20);
head.writeUInt32LE(W, 0); head.writeUInt32LE(H, 4);
head.writeFloatLE(X0, 8); head.writeFloatLE(Y0, 12); head.writeFloatLE(CELL, 16);
const raw = Buffer.concat([head, Buffer.from(heights.buffer, heights.byteOffset, heights.byteLength)]);
const out = path.join(root, 'assets/roof-map.bin.gz');
fs.writeFileSync(out, zlib.gzipSync(raw, { level: 9 }));
console.log('wrote', out, 'raw', raw.length, 'gz', fs.statSync(out).size);
