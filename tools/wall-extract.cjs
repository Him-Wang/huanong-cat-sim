// Extract real vertical wall faces from campus meshes into a spatial-indexed map.
// Output record per wall point: x,y (midpoint), dirx,diry (wall tangent), top,bottom.
// Runtime builds a cell hash for O(1) nearby queries.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'vendor/wushan-ride.html'), 'utf8');

const fnStart = html.indexOf('function expandCells(bytes){');
const fnEnd = html.indexOf("if(typeof module!=='undefined')module.exports={expandCells};", fnStart);
const expandCells = new Function(html.slice(fnStart, fnEnd) + '\nreturn expandCells;')();
function readScript(id) {
  const m = html.match(new RegExp('<script[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)<\\/script>'));
  return zlib.gunzipSync(Buffer.from(m[1].trim(), 'base64'));
}

const MIN_HEIGHT = 2.0, MAX_Z = 60, CELL = 2;
const grid = new Map();
function addSeg(s) {
  // One wall point per ~0.5m cell + height band + tangent direction.
  const key = Math.round(s.x * 2) + ',' + Math.round(s.y * 2) + ',' + Math.round(s.top) + ',' + (s.dirx > 0 ? 1 : 0);
  if (!grid.has(key)) grid.set(key, s);
}
function process(id) {
  const gz = readScript(id);
  const src = new Uint8Array(gz);
  const bytes = Buffer.from(expandCells(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength)));
  const headerLen = bytes.readUInt32LE(0);
  const groups = JSON.parse(bytes.subarray(4, 4 + headerLen).toString('utf8'));
  const packedLen = bytes.length - 4 - headerLen;
  const packed = new Uint8Array(bytes.buffer, bytes.byteOffset + 4 + headerLen, packedLen);
  const dv = new DataView(packed.buffer, packed.byteOffset, packedLen);
  let groupOff = 0;
  for (const g of groups) {
    const end = groupOff + g[0] * 14;
    const ox = g[2], oy = g[3], oz = g[4], ux = g[5], uy = g[6], uz = g[7];
    for (let off = groupOff; off + 42 <= end; off += 42) {
      const ax = ox + ux * dv.getInt16(off, true), ay = oy + uy * dv.getInt16(off + 2, true), az = oz + uz * dv.getInt16(off + 4, true);
      const bx = ox + ux * dv.getInt16(off + 14, true), by = oy + uy * dv.getInt16(off + 16, true), bz = oz + uz * dv.getInt16(off + 18, true);
      const cx = ox + ux * dv.getInt16(off + 28, true), cy = oy + uy * dv.getInt16(off + 30, true), cz = oz + uz * dv.getInt16(off + 32, true);
      const zmin = Math.min(az, bz, cz), zmax = Math.max(az, bz, cz);
      if (zmax > MAX_Z || zmin < -400 || zmax - zmin < MIN_HEIGHT) continue;
      const e1 = Math.hypot(bx - ax, by - ay), e2 = Math.hypot(cx - ax, cy - ay), e3 = Math.hypot(cx - bx, cy - by);
      const per = e1 + e2 + e3;
      if (per < 0.3) continue;
      const area = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
      if (area / per > 0.15) continue;
      let p, q;
      if (e1 >= e2 && e1 >= e3) { p = [ax, ay]; q = [bx, by]; }
      else if (e2 >= e3) { p = [ax, ay]; q = [cx, cy]; }
      else { p = [bx, by]; q = [cx, cy]; }
      let dx = q[0] - p[0], dy = q[1] - p[1];
      const dl = Math.hypot(dx, dy);
      if (dl < 0.3) continue;
      dx /= dl; dy /= dl;
      // canonical tangent direction so dedup is stable
      if (dx < 0 || (Math.abs(dx) < 1e-6 && dy < 0)) { dx = -dx; dy = -dy; }
      const mx2 = (p[0] + q[0]) / 2, my2 = (p[1] + q[1]) / 2;
      addSeg({ x: +mx2.toFixed(2), y: +my2.toFixed(2),
               dirx: +dx.toFixed(3), diry: +dy.toFixed(3),
               top: +zmax.toFixed(2), bottom: +zmin.toFixed(2) });
    }
    groupOff = end;
  }
}
process('built'); process('fine'); process('walls');

const segs = Array.from(grid.values());
console.log('wall points', segs.length, 'by height: >=5m', segs.filter(s => s.top >= 5).length, '>=10m', segs.filter(s => s.top >= 10).length);

// Pack: header[count,REC] + records x,y,dirx,diry (f32) + top,bottom (i16)
const REC = 20;
const buf = Buffer.alloc(8 + segs.length * REC);
buf.writeUInt32LE(segs.length, 0); buf.writeUInt32LE(REC, 4);
let o = 8;
for (const s of segs) {
  buf.writeFloatLE(s.x, o); buf.writeFloatLE(s.y, o + 4);
  buf.writeFloatLE(s.dirx, o + 8); buf.writeFloatLE(s.diry, o + 12);
  buf.writeInt16LE(Math.round(s.top * 100), o + 16);
  buf.writeInt16LE(Math.round(s.bottom * 100), o + 18);
  o += REC;
}
const out = path.join(root, 'assets/wall-map.bin.gz');
fs.writeFileSync(out, zlib.gzipSync(buf, { level: 9 }));
console.log('wrote', out, 'gz', fs.statSync(out).size);
