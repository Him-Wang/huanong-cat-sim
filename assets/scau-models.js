/* 从校园原始模型里复用小蓝电动车与行人几何（顶点/颜色数据由 vendor 的 decode 留出）。
   坐标：X 右、Y 前、Z 上；车/人都在 Z=0 落地，前方 +Y。 */
(function () {
  'use strict';
  var T = window.THREE;
  var api = {
    ready: false,
    material: null,
    bikes: {},
    people: [],
    bikeByColor: null,
    error: null
  };
  var BIKE_GROUND = 1.52763;
  var PAINT = { blue: 0x037bdf, yellow: 0xffbb27 };
  var SHIRTS = [0x4f82d9, 0xe0a92f, 0xdb7595, 0x5fb178, 0x8a6bd9];

  function skinAmount(r, g, b) {
    /* r/g/b = 0..255 原始顶点色。只命中浅肤色/肤色阴影，不动白衬衫、米色短裤、棕发。 */
    if (r < 145) return 0;
    var a = Math.max(0, Math.min(1, (r - g - 24) / 16));
    var c = Math.max(0, Math.min(1, (g - b - 6) / 10));
    return a * c;
  }

  function shadeColor(hex, mul) {
    var r = Math.min(255, Math.round(((hex >> 16) & 255) * mul));
    var g = Math.min(255, Math.round(((hex >> 8) & 255) * mul));
    var b = Math.min(255, Math.round((hex & 255) * mul));
    return [r, g, b];
  }

  function parseGeo(group, packed, byteOffset, opts) {
    var n = group[0];
    var dv = new DataView(packed.buffer, packed.byteOffset + byteOffset, n * 14);
    var P = new Float32Array(n * 3);
    var C = new Float32Array(n * 3);
    var S = opts.skinMask ? new Float32Array(n) : null;
    var i, a, p, r, g, b, x, y, z;
    for (i = 0; i < n; i++) {
      p = i * 14;
      x = group[2] + dv.getInt16(p, true) * group[5];
      y = group[3] + dv.getInt16(p + 2, true) * group[6];
      z = group[4] + dv.getInt16(p + 4, true) * group[7];
      if (opts.bike) z += BIKE_GROUND;
      if (opts.flip) { x = -x; y = -y; }
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
      r = dv.getUint8(p + 6); g = dv.getUint8(p + 7); b = dv.getUint8(p + 8);
      if (S) S[i] = skinAmount(r, g, b);
      if (opts.paint !== undefined) {
        var pr = (opts.paint >> 16) & 255, pg = (opts.paint >> 8) & 255, pb = opts.paint & 255;
        if (Math.abs(r - 3) < 2 && Math.abs(g - 123) < 2 && Math.abs(b - 223) < 2) { r = pr; g = pg; b = pb; }
        else if (Math.abs(r - 3) < 2 && Math.abs(g - 179) < 3 && Math.abs(b - 250) < 3) {
          r = Math.min(255, pr * 1.12 + 2.65 * (pr / 255) * (1 - pr / 255) * (0.6 - Math.abs(pr / 255 - 0.5)) * 0.45 * 255);
          g = Math.min(255, pg * 1.12 + 2.65 * (pg / 255) * (1 - pg / 255) * (0.6 - Math.abs(pg / 255 - 0.5)) * 0.45 * 255);
          b = Math.min(255, pb * 1.12 + 2.65 * (pb / 255) * (1 - pb / 255) * (0.6 - Math.abs(pb / 255 - 0.5)) * 0.45 * 255);
        }
        else if (Math.abs(r - 5) < 2 && Math.abs(g - 111) < 2 && Math.abs(b - 203) < 2) { r = pr * 0.91; g = pg * 0.91; b = pb * 0.91; }
        else if (Math.abs(r - 7) < 2 && Math.abs(g - 70) < 2 && Math.abs(b - 132) < 2) { r = pr * 0.59; g = pg * 0.59; b = pb * 0.59; }
      } else if (opts.shirt !== undefined) {
        var lo = Math.min(r, g, b), hi = Math.max(r, g, b);
        if (lo > 188 && hi - lo < 32) { r = (opts.shirt >> 16) & 255; g = (opts.shirt >> 8) & 255; b = opts.shirt & 255; }
      }
      C[i * 3] = r / 255; C[i * 3 + 1] = g / 255; C[i * 3 + 2] = b / 255;
    }
    if (opts.normalize) {
      var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, minz = 1e9, maxz = -1e9;
      for (i = 0; i < n; i++) {
        x = P[i * 3]; y = P[i * 3 + 1]; z = P[i * 3 + 2];
        if (x < minx) minx = x; if (x > maxx) maxx = x;
        if (y < miny) miny = y; if (y > maxy) maxy = y;
        if (z < minz) minz = z; if (z > maxz) maxz = z;
      }
      var cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
      for (i = 0; i < n; i++) { P[i * 3] -= cx; P[i * 3 + 1] -= cy; P[i * 3 + 2] -= minz; }
      opts.height = maxz - minz;
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(P, 3));
    geo.setAttribute('color', new T.BufferAttribute(C, 3));
    if (S) geo.setAttribute('aSkin', new T.BufferAttribute(S, 1));
    if (!opts.skipNormals) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  function readRaw(group, packed, byteOffset, flip) {
    var n = group[0];
    var dv = new DataView(packed.buffer, packed.byteOffset + byteOffset, n * 14);
    var P = new Float32Array(n * 3), C = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      var p = i * 14;
      var x = group[2] + dv.getInt16(p, true) * group[5];
      var y = group[3] + dv.getInt16(p + 2, true) * group[6];
      var z = group[4] + dv.getInt16(p + 4, true) * group[7];
      if (flip) { x = -x; y = -y; }
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
      C[i * 3] = dv.getUint8(p + 6) / 255;
      C[i * 3 + 1] = dv.getUint8(p + 7) / 255;
      C[i * 3 + 2] = dv.getUint8(p + 8) / 255;
    }
    return { P: P, C: C, n: n };
  }
  function geoFromRaw(raw, opts) {
    var n = raw.n, P = raw.P, C = raw.C;
    var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, minz = 1e9, maxz = -1e9;
    var i, x, y, z;
    for (i = 0; i < n; i++) {
      x = P[i * 3]; y = P[i * 3 + 1]; z = P[i * 3 + 2];
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (y < miny) miny = y; if (y > maxy) maxy = y;
      if (z < minz) minz = z; if (z > maxz) maxz = z;
    }
    var cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
    var N = new Float32Array(n * 3), K = new Float32Array(n * 3), S = new Float32Array(n);
    for (i = 0; i < n; i++) {
      N[i * 3] = P[i * 3] - cx; N[i * 3 + 1] = P[i * 3 + 1] - cy; N[i * 3 + 2] = P[i * 3 + 2] - minz;
      var r = C[i * 3] * 255, g = C[i * 3 + 1] * 255, b = C[i * 3 + 2] * 255;
      S[i] = skinAmount(r, g, b);
      if (opts.shirt !== undefined) {
        var lo = Math.min(r, g, b), hi = Math.max(r, g, b);
        if (lo > 188 && hi - lo < 32) { r = (opts.shirt >> 16) & 255; g = (opts.shirt >> 8) & 255; b = opts.shirt & 255; }
      }
      K[i * 3] = r / 255; K[i * 3 + 1] = g / 255; K[i * 3 + 2] = b / 255;
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(N, 3));
    geo.setAttribute('color', new T.BufferAttribute(K, 3));
    geo.setAttribute('aSkin', new T.BufferAttribute(S, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geo.userData.height = maxz - minz;
    return geo;
  }
  function splitPair(rc) {
    var raw = readRaw(rc.group, rc.bytes, 0, true);
    var P = raw.P, n = raw.n, tri = Math.floor(n / 3);
    if (tri < 400) return [];
    var cx = new Float32Array(tri), cy = new Float32Array(tri);
    var i, t, mincx = 1e9, maxcx = -1e9, mincy = 1e9, maxcy = -1e9, fs = -1, ss = -1, far = -1;
    for (t = 0; t < tri; t++) {
      var a = t * 9;
      var x = (P[a] + P[a + 3] + P[a + 6]) / 3;
      var y = (P[a + 1] + P[a + 4] + P[a + 7]) / 3;
      cx[t] = x; cy[t] = y;
      if (x < mincx) mincx = x; if (x > maxcx) maxcx = x;
      if (y < mincy) mincy = y; if (y > maxcy) maxcy = y;
    }
    /* k-means++ 式两点初始化：先取靠近角点的三角形，再取离它最远的三角形。 */
    fs = 0;
    var bestD = -1;
    for (t = 0; t < tri; t++) {
      var dx = cx[t] - mincx, dy = cy[t] - mincy, dd = dx * dx + dy * dy;
      if (dd > bestD) { bestD = dd; fs = t; }
    }
    far = -1; bestD = -1;
    for (t = 0; t < tri; t++) {
      var ex = (cx[t] - maxcx), ey = (cy[t] - maxcy), ed = (cx[t] - cx[fs]) * (cx[t] - cx[fs]) + (cy[t] - cy[fs]) * (cy[t] - cy[fs]);
      if (ed > bestD) { bestD = ed; far = t; }
    }
    ss = far;
    var ax = cx[fs], ay = cy[fs], bx = cx[ss], by = cy[ss];
    var assign = new Uint8Array(tri);
    for (var it = 0; it < 14; it++) {
      var sa = 0, sb = 0, sxa = 0, sya = 0, sxb = 0, syb = 0;
      for (t = 0; t < tri; t++) {
        var da = (cx[t] - ax) * (cx[t] - ax) + (cy[t] - ay) * (cy[t] - ay);
        var db = (cx[t] - bx) * (cx[t] - bx) + (cy[t] - by) * (cy[t] - by);
        if (da <= db) { assign[t] = 0; sa++; sxa += cx[t]; sya += cy[t]; }
        else { assign[t] = 1; sb++; sxb += cx[t]; syb += cy[t]; }
      }
      if (!sa || !sb) return [];
      ax = sxa / sa; ay = sya / sa; bx = sxb / sb; by = syb / sb;
    }
    var counts = [0, 0];
    for (t = 0; t < tri; t++) counts[assign[t]]++;
    if (counts[0] < 120 || counts[1] < 120) return [];
    var out = [];
    for (var c = 0; c < 2; c++) {
      var nc = counts[c] * 3;
      var NP = new Float32Array(nc * 3), NC = new Float32Array(nc * 3), o = 0;
      for (t = 0; t < tri; t++) {
        if (assign[t] !== c) continue;
        for (var v = 0; v < 3; v++) {
          var vi = t * 9 + v * 3;
          NP[o * 3] = P[vi]; NP[o * 3 + 1] = P[vi + 1]; NP[o * 3 + 2] = P[vi + 2];
          NC[o * 3] = raw.C[vi]; NC[o * 3 + 1] = raw.C[vi + 1]; NC[o * 3 + 2] = raw.C[vi + 2];
          o++;
        }
      }
      out.push({ P: NP, C: NC, n: nc });
    }
    return out;
  }
  function buildPeople() {
    var raw = window.__scauPeopleRaw;
    if (!raw) return false;
    api.people = [];
    var variants = [null].concat(SHIRTS);
    function addModel(geos, height) {
      if (!geos.length) return;
      api.people.push({ label: '同学', count: 1, geos: geos, height: height });
    }
    var rc = raw[43];
    if (rc) {
      var geos = [];
      for (var vi = 0; vi < variants.length; vi++) {
        geos.push(parseGeo(rc.group, rc.bytes, 0, { normalize: true, skinMask: true, shirt: variants[vi] === null ? undefined : variants[vi] }));
      }
      addModel(geos, 1.69);
    }
    var rc2 = raw[46];
    if (rc2) {
      var parts = splitPair(rc2);
      for (var pi = 0; pi < parts.length; pi++) {
        var pgeos = [];
        for (var vj = 0; vj < variants.length; vj++) {
          pgeos.push(geoFromRaw(parts[pi], { shirt: variants[vj] === null ? undefined : variants[vj] }));
        }
        addModel(pgeos, pgeos[0].userData.height);
      }
    }
    return api.people.length > 0;
  }

  function buildBikes() {
    var raw = window.__scauBikeRaw;
    if (!raw) return false;
    try { if (typeof window.setDigits === 'function') window.setDigits(raw.packed, 940); } catch (e) {}
    var group = raw.groups[0];
    api.bikes = {};
    for (var key in PAINT) {
      if (!Object.prototype.hasOwnProperty.call(PAINT, key)) continue;
      api.bikes[key] = parseGeo(group, raw.packed, 0, { bike: true, paint: PAINT[key] });
    }
    return !!api.bikes.blue;
  }

  api.ensure = function () {
    if (api.ready) return true;
    if (!T || !window.__scauBikeRaw || !window.__scauPeopleRaw) return false;
    try {
      api.material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
      var okB = buildBikes();
      var okP = buildPeople();
      if (!okB || !okP) throw new Error('original models missing');
      api.bikeByColor = api.bikes;
      api.ready = true;
      window.__simHideMapPeople = true;
      return true;
    } catch (e) {
      api.error = e;
      console.error('SCAUModels', e);
      return false;
    }
  };

  api.makeBikeMesh = function (color) {
    var geo = api.bikes[color] || api.bikes.blue;
    if (!geo) return null;
    var mesh = new T.Mesh(geo, api.material);
    mesh.userData.bikeColor = color;
    return mesh;
  };

  api.makePersonMesh = function (modelIdx, variant) {
    var m = api.people[modelIdx] || api.people[0];
    if (!m) return null;
    var idx = (variant === undefined || variant === null) ? 0 : (variant % m.geos.length);
    return new T.Mesh(m.geos[idx], api.material);
  };
  var walkerUid = 0;
  api.makeWalkerMaterial = function (height, skinTint) {
    var tint = skinTint || [1, 1, 1];
    var mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uPhase = { value: 0 };
      shader.uniforms.uWalk = { value: 0 };
      shader.uniforms.uH = { value: height };
      shader.uniforms.uSkinTint = { value: new T.Vector3(tint[0], tint[1], tint[2]) };
      shader.vertexShader = 'uniform float uPhase;\nuniform float uWalk;\nuniform float uH;\nuniform vec3 uSkinTint;\nattribute float aSkin;\n' + shader.vertexShader
        .replace('#include <color_vertex>', '#include <color_vertex>\n         vColor.rgb *= mix(vec3(1.0), uSkinTint, aSkin);')
        .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec3 hgP = transformed;
         float hgHip = uH * 0.52;
         float hgLegW = (1.0 - smoothstep(hgHip - 0.03, hgHip + 0.12, hgP.z)) * uWalk;
         float hgSide = hgP.x >= 0.0 ? 1.0 : -1.0;
         float hgAng = sin(uPhase) * 0.34 * hgSide * hgLegW;
         vec3 hgHipP = vec3(0.0, 0.0, hgHip);
         vec3 hgQ = hgP - hgHipP;
         float hgC = cos(hgAng), hgS = sin(hgAng);
         hgQ.yz = vec2(hgQ.y*hgC - hgQ.z*hgS, hgQ.y*hgS + hgQ.z*hgC);
         transformed = mix(hgP, hgHipP + hgQ, clamp(hgLegW,0.0,1.0));
         vec3 hgArm = transformed;
         float hgArmW = smoothstep(0.14, 0.24, abs(hgP.x)) * smoothstep(hgHip*1.05, hgHip*1.20, hgP.z) * (1.0 - smoothstep(uH*0.80, uH*0.90, hgP.z)) * uWalk;
         float hgAAng = -sin(uPhase) * 0.26 * hgSide * hgArmW;
         vec3 hgSh = vec3(hgSide * 0.21, 0.0, uH * 0.84);
         vec3 hgAQ = hgArm - hgSh;
         float hgAC = cos(hgAAng), hgAS = sin(hgAAng);
         hgAQ.yz = vec2(hgAQ.y*hgAC - hgAQ.z*hgAS, hgAQ.y*hgAS + hgAQ.z*hgAC);
         transformed = mix(hgArm, hgSh + hgAQ, clamp(hgArmW,0.0,1.0));`
      );
      mat.userData.walker = shader;
    };
    /* Three.js r128 对同 cacheKey 的材质会复用已编译程序而不再次执行 onBeforeCompile；
       每个行人必须有自己的程序，才能各自持有 uPhase/uWalk。 */
    var uid = ++walkerUid;
    mat.customProgramCacheKey = function () { return 'hg_walk_person_' + uid; };
    return mat;
  };

  window.SCAUModels = api;
})();
