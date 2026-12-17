/* ============================================================
 * 华农猫模拟器 · Three.js 骨骼动画猫渲染器
 * 模型：Vuena - Cute Pets & Wildlife (CC0)，12 段动画。
 * 与旧 Cat3D.CatRenderer 保持同一 draw(o) 接口，可直接替换。
 * ============================================================ */
(function (global) {
  'use strict';
  if (!global.THREE || !global.CAT_MODEL_DATA) return;

  var PIE = Math.PI / 180;
  var gltfPromise = null, texPromise = null, lowPromise = null, shadowTex = null;
  function getShadowTexture() {
    if (shadowTex) return shadowTex;
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(0,0,0,0.85)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.38)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
    shadowTex.encoding = THREE.sRGBEncoding;
    return shadowTex;
  }
  var BASE_CLIP_NAMES = ['idle', 'idle_alt', 'walk', 'run', 'jump', 'eat', 'sit', 'sleep', 'attack', 'call', 'hit', 'death'];
  var LOW_BASE = [
    [0.694, 0.254, 0.042],   // fur
    [0.922, 0.839, 0.716],   // chest / paws
    [0.254, 0.638, 0.042],   // eye
    [0.687, 0.144, 0.195]    // nose
  ];
  var LOW_PALETTES = [
    { fur: [0.44, 0.47, 0.51], cream: [0.62, 0.65, 0.69], eye: [0.78, 0.52, 0.16], pink: [0.78, 0.33, 0.38], eyeScale: 1.0 },
    { fur: [0.22, 0.17, 0.12], cream: [0.70, 0.66, 0.60], eye: [0.64, 0.50, 0.10], pink: [0.73, 0.31, 0.33], eyeScale: 1.12 },
    { fur: [0.92, 0.91, 0.88], cream: [0.99, 0.98, 0.95], eye: [0.08, 0.26, 0.78], pink: [0.82, 0.42, 0.46], eyeScale: 0.48 },
    { fur: [0.95, 0.68, 0.33], cream: [0.98, 0.93, 0.80], eye: [0.22, 0.62, 0.20], pink: [0.86, 0.44, 0.42], eyeScale: 1.05,
      partFur: {
        body: [0.95, 0.68, 0.33], head: [0.95, 0.68, 0.33], 'left-ear': [0.95, 0.68, 0.33], 'right-ear': [0.95, 0.68, 0.33],
        tail: [0.95, 0.68, 0.33], 'tail-tip': [0.95, 0.68, 0.33],
        'front-left-thigh': [0.95, 0.68, 0.33], 'front-left-shin': [0.48, 0.38, 0.30],
        'front-right-thigh': [0.95, 0.68, 0.33], 'front-right-shin': [0.48, 0.38, 0.30],
        'back-left-thigh': [0.95, 0.68, 0.33], 'back-left-shin': [0.48, 0.38, 0.30],
        'back-right-thigh': [0.95, 0.68, 0.33], 'back-right-shin': [0.48, 0.38, 0.30]
      } },
    { fur: [0.97, 0.97, 0.96], cream: [1.0, 1.0, 0.99], eye: [0.06, 0.06, 0.06], pink: [0.92, 0.92, 0.91], eyeScale: 0.78 }
  ];

  function loadTextures() {
    if (texPromise) return texPromise;
    texPromise = new Promise(function (resolve, reject) {
      var srcs = global.CAT_MODEL_DATA.textures || [];
      if (!srcs.length) { resolve([]); return; }
      var out = new Array(srcs.length), left = srcs.length;
      srcs.forEach(function (src, i) {
        var img = new Image();
        img.onload = function () {
          var t = new THREE.Texture(img);
          t.flipY = false;
          t.encoding = THREE.sRGBEncoding;
          t.anisotropy = 1;
          t.needsUpdate = true;
          out[i] = t;
          if (--left === 0) resolve(out);
        };
        img.onerror = function () { out[i] = null; if (--left === 0) resolve(out); };
        img.src = src;
      });
    });
    return texPromise;
  }

  function loadModel() {
    if (gltfPromise) return gltfPromise;
    gltfPromise = new Promise(function (resolve, reject) {
      try {
        var b64 = global.CAT_MODEL_DATA.glb;
        var bin = atob(b64), len = bin.length, bytes = new Uint8Array(len);
        for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
        var loader = new THREE.GLTFLoader();
        loader.parse(bytes.buffer, '', function (gltf) { resolve(gltf); }, function (err) { reject(err); });
      } catch (e) { reject(e); }
    });
    return gltfPromise;
  }

  function loadLowPoly() {
    if (lowPromise) return lowPromise;
    lowPromise = new Promise(function (resolve, reject) {
      try {
        var b64 = global.CAT_LOWPOLY_DATA.glb;
        var bin = atob(b64), len = bin.length, bytes = new Uint8Array(len);
        for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
        var loader = new THREE.GLTFLoader();
        loader.parse(bytes.buffer, '', function (gltf) { resolve(gltf); }, function (err) { reject(err); });
      } catch (e) { reject(e); }
    });
    return lowPromise;
  }

  class CatRenderer {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.opts = opts || {};
      this.lod = this.opts.lod === 1 ? 1 : 0;
      this.ready = false;
      this.plushReady = false;
      this.lowReady = false;
      this.disposed = false;
      this.currentAction = null;
      this.currentClip = '';
      this.lastTime = 0;
      this.lastW = 0; this.lastH = 0;
      this.coatIndex = 0;
      this.activeType = 'plush';
      this.lowMeshes = [];
      this.lowPivots = {};
      this.lowEyes = [];
      this.lowOutline = [];
      this._lowCoat = -1;

      var renderer = new THREE.WebGLRenderer({
        canvas: canvas, alpha: true, antialias: false,
        powerPreference: 'high-performance', premultipliedAlpha: false
      });
      renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.25));
      renderer.setClearColor(0x000000, 0);
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.physicallyCorrectLights = false;
      this.renderer = renderer;
      this.gl = renderer.getContext();

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera();
      this.camWorld = new THREE.Matrix4();
      this.camView = new THREE.Matrix4();

      this.scene.add(new THREE.HemisphereLight(0xffffff, 0x6e7378, 0.95));
      var sun = new THREE.DirectionalLight(0xfff4e2, 0.95);
      sun.position.set(0.6, 0.9, 1.4);
      this.scene.add(sun);
      var rim = new THREE.DirectionalLight(0xcfe0ff, 0.35);
      rim.position.set(-1.0, -0.4, 0.7);
      this.scene.add(rim);

      this.holder = new THREE.Group();
      this.tilt = new THREE.Group();
      this.pivot = new THREE.Group();
      this.holder.add(this.tilt);
      this.tilt.add(this.pivot);
      this.scene.add(this.holder);
      // 模型导出坐标：Y 向上、+Z 向前。游戏世界：Z 向上、+Y 向前。
      // 直接给出基变换：X→-X，Y→+Z，Z→+Y，避免欧拉角顺序把猫翻过去。
      var basis = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(-1, 0, 0),
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0, 1, 0)
      );
      this.pivot.quaternion.setFromRotationMatrix(basis);
      this.lowPivot = new THREE.Group();
      this.lowPivot.quaternion.copy(this.pivot.quaternion);
      this.lowPivot.visible = false;
      this.tilt.add(this.lowPivot);

      var self = this;
      loadLowPoly().then(function (gltf) {
        if (self.disposed) return;
        self._initLow(gltf);
      }).catch(function (err) {
      try { global.__catLowErr = String(err && (err.stack || err.message || err)); } catch (e) {}
      console.error('lowpoly cat load failed', err);
    });
      Promise.all([loadModel(), loadTextures()]).then(function (r) {
        if (self.disposed) return;
        self._init(r[0], r[1]);
      }).catch(function (err) {
        console.error('cat model load failed', err);
      });
    }

    _init(gltf, textures) {
      var self = this;
      this.textures = textures;
      this.clips = gltf.animations || [];
      this.model = THREE.SkeletonUtils.clone(gltf.scene);
      this.pivot.add(this.model);
      this.mixer = new THREE.AnimationMixer(this.model);
      this.actions = {};
      this.clips.forEach(function (clip) {
        var action = self.mixer.clipAction(clip);
        if (clip.name === 'attack' || clip.name === 'jump' || clip.name === 'hit' || clip.name === 'death') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        self.actions[clip.name] = action;
      });

      // 使用 LOD0 或 LOD1，另一个隐藏
      var hideName = this.lod ? 'cat_LOD0' : 'cat_LOD1';
      var showName = this.lod ? 'cat_LOD1' : 'cat_LOD0';
      this.model.traverse(function (obj) {
        if (obj.name === hideName) obj.visible = false;
        if (obj.isSkinnedMesh) {
          obj.frustumCulled = false;
          try {
            var mat = obj.material.clone();
            mat.map = self.textures[self.coatIndex % Math.max(1, self.textures.length)] || mat.map;
            if (mat.map) { mat.map.flipY = false; mat.map.needsUpdate = true; }
            mat.metalness = 0;
            mat.metalnessMap = null;
            mat.roughness = 0.88;
            mat.roughnessMap = null;
            mat.skinning = true;
            obj.material = mat;
            self.materials = (self.materials || []).concat([mat]);
          } catch (e) {}
        }
      });
      this.plushReady = true;
      this.ready = true;
    }

    _setCoatTextures(i) {
      if (!this.materials || !this.textures) return;
      var tex = this.textures[i % this.textures.length];
      if (!tex) return;
      for (var k = 0; k < this.materials.length; k++) {
        this.materials[k].map = tex;
        this.materials[k].needsUpdate = true;
      }
    }

    _initLow(gltf) {
      var self = this;
      this.lowScene = gltf.scene.clone(true);
      // 以两只后脚的髋关节为轴，给方块猫一个真正的后腿站立支点。
      // 模型 glTF 坐标里后髋大约在 y=.18, z=-.18；姿态变换在模型层完成。
      this.lowTilt = new THREE.Group();
      this.lowTilt.position.set(0, 0.18, -0.18);
      this.lowScene.position.set(0, -0.18, 0.18);
      this.lowTilt.add(this.lowScene);
      this.lowPivot.add(this.lowTilt);
      function partOf(o) {
        var p = o;
        while (p) {
          if (p.name && p.name.indexOf('part:') === 0) return p.name.slice(5);
          p = p.parent;
        }
        return '';
      }
      this.lowScene.traverse(function (o) {
        if (o.isMesh) {
          var part = partOf(o);
          try {
            o.geometry = o.geometry.clone();
            var col = o.geometry.getAttribute('color');
            var base = new Uint8Array(col.count);
            for (var i = 0; i < col.count; i++) {
              var r = col.getX(i), g = col.getY(i), b = col.getZ(i);
              var bi = 0, bd = 1e9;
              for (var k = 0; k < LOW_BASE.length; k++) {
                var c = LOW_BASE[k];
                var d = (r - c[0]) * (r - c[0]) + (g - c[1]) * (g - c[1]) + (b - c[2]) * (b - c[2]);
                if (d < bd) { bd = d; bi = k; }
              }
              base[i] = bi;
            }
            var mat = o.material.clone();
            mat.vertexColors = true;
            mat.metalness = 0;
            mat.roughness = 0.86;
            mat.color.setRGB(1, 1, 1);
            o.material = mat;
            self.lowMeshes.push({ color: col, base: base, part: part, mesh: o });
          } catch (e) {}
          if (o.name === 'left-eye' || o.name === 'right-eye') self.lowEyes.push(o);
        }
      });
      // 第 5 只「转世虚拟猫」用的直立猫人：粗黑描边（反壳）。
      var outlineMat = new THREE.MeshLambertMaterial({ color: 0x111111, side: THREE.BackSide });
      outlineMat.onBeforeCompile = function (shader) {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n  transformed += normalize(objectNormal) * 14.0;'
        );
      };
      outlineMat.customProgramCacheKey = function () { return 'cat-outline-v2'; };
      for (var oi = 0; oi < this.lowMeshes.length; oi++) {
        var srcMesh = this.lowMeshes[oi].mesh;
        if (!srcMesh || !srcMesh.parent) continue;
        if (srcMesh.name === 'left-eye' || srcMesh.name === 'right-eye') continue;
        var om = new THREE.Mesh(srcMesh.geometry, outlineMat);
        om.position.copy(srcMesh.position);
        om.quaternion.copy(srcMesh.quaternion);
        om.scale.copy(srcMesh.scale);
        om.visible = false;
        om.name = 'outline';
        srcMesh.parent.add(om);
        this.lowOutline.push(om);
      }
      var wanted = {
        neck: 'pivot:neck', tail: 'pivot:tail-sweep', tail2: 'pivot:tail-curl',
        earL: 'pivot:left-ear-turn', earR: 'pivot:right-ear-turn',
        fl: 'pivot:front-left-hip', flk: 'pivot:front-left-knee',
        fr: 'pivot:front-right-hip', frk: 'pivot:front-right-knee',
        bl: 'pivot:back-left-hip', blk: 'pivot:back-left-knee',
        br: 'pivot:back-right-hip', brk: 'pivot:back-right-knee'
      };
      this.lowScene.traverse(function (o) {
        for (var k in wanted) if (o.name === wanted[k]) self.lowPivots[k] = o;
      });
      for (var pk in this.lowPivots) this.lowPivots[pk].userData.baseQ = this.lowPivots[pk].quaternion.clone();
      this.lowReady = true;
      this.ready = true;
      this._applyLowCoat(this.coatIndex);
    }

    _applyLowCoat(i) {
      if (!this.lowReady) return;
      this._lowCoat = i;
      var pal = LOW_PALETTES[i % LOW_PALETTES.length];
      var fur = pal.fur, cream = pal.cream, eye = pal.eye, pink = pal.pink;
      for (var m = 0; m < this.lowMeshes.length; m++) {
        var rec = this.lowMeshes[m], col = rec.color;
        for (var v = 0; v < rec.base.length; v++) {
          var b = rec.base[v], c;
          if (b === 0) c = (pal.partFur && pal.partFur[rec.part]) || fur;
          else if (b === 1) c = cream;
          else if (b === 2) c = eye;
          else c = pink;
          col.setXYZ(v, c[0], c[1], c[2]);
        }
        col.needsUpdate = true;
      }
      for (var e = 0; e < this.lowEyes.length; e++) this.lowEyes[e].scale.y = pal.eyeScale || 1;
      // 只有第 5 只「转世虚拟猫」显示粗黑描边。
      for (var oi = 0; oi < this.lowOutline.length; oi++) this.lowOutline[oi].visible = (i === 4);
    }

    _animateLow(o) {
      if (!this.lowReady) return;
      var spd = Math.abs(o.speed || 0), moving = spd > 0.05;
      var air = !!o.air, sprint = !!o.sprint || spd > 0.85;
      var glide = !!o.gliding, climb = !!o.climbing;
      var phase = o.gait || 0;
      var t = o.time || 0;
      // 这台模型的设计参数里所有关节都绕本地的 Z 轴旋转；
      // 之前用 X 轴等于把腿拧麻花，既不像走路也会把脚拧进地面。
      var az = this._az || (this._az = new THREE.Vector3(0, 0, 1));
      var dq = this._dq || (this._dq = new THREE.Quaternion());
      function pose(self, key, angle) {
        var p = self.lowPivots[key];
        if (!p) return;
        p.quaternion.copy(p.userData.baseQ).multiply(dq.setFromAxisAngle(az, angle));
      }
      var coatMeta=global.Cat3D&&global.Cat3D.COATS&&global.Cat3D.COATS[(o.coat|0)];
      var upright=(o.upright===null||o.upright===undefined)?!!(coatMeta&&coatMeta.upright):!!o.upright;
      var s = Math.sin(phase);
      var amp = moving ? (0.34 + 0.26 * Math.min(1, spd) + (sprint ? 0.14 : 0)) : 0;
      // 快跑换成猫的“奔跑”节奏：前腿一组、后腿一组，中间留出腾空
      var fl, fr, bl, br;
      if (glide) {
        // 滑翔：四爪向两侧摊开像小伞，尾巴翘直保持平衡。
        fl = 0.95; fr = 0.95; bl = -0.95; br = -0.95;
      } else if (climb) {
        // 攀爬：前爪轮流向上抓，后爪蹬墙。
        fl = 0.85 + Math.sin(phase * 2.6) * 0.42;
        fr = 0.85 + Math.sin(phase * 2.6 + Math.PI) * 0.42;
        bl = -0.55; br = -0.55;
      } else if (air) { fl = -0.72; fr = -0.72; bl = 0.68; br = 0.68; }
      else if (sprint) {
        var g = Math.sin(phase);
        fl = g * amp * 1.1; fr = Math.sin(phase - 0.28) * amp * 0.95;
        bl = -g * amp * 1.15; br = -Math.sin(phase - 0.2) * amp;
      } else {
        fl = s * amp; fr = -s * amp; bl = -s * amp; br = s * amp;
      }
      // 后腿站立：身体绕后髋向后仰，后腿反向伸直，前爪抬在胸前
      var U=1.02;
      if (glide) {
        // 滑翔时身体摊平，四爪伸向两侧，尾巴竖起当舵。
        this.lowTilt.rotation.x=-0.32;
        pose(this, 'tail', 0.9); pose(this, 'tail2', 0.5);
      } else if (climb) {
        // 攀爬：身体贴墙立起，前爪轮流向上抓。
        this.lowTilt.rotation.x=-U;
        fl+=U*0.55; fr+=U*0.55;
      } else if (upright) {
        this.lowTilt.rotation.x=-U;
        bl+=U; br+=U; fl+=U*0.72; fr+=U*0.72;
      } else {
        this.lowTilt.rotation.x=0;
      }
      pose(this, 'fl', fl); pose(this, 'fr', fr);
      pose(this, 'bl', bl); pose(this, 'br', br);
      var bend = moving ? (0.20 + 0.28 * Math.min(1, spd) + (sprint ? 0.22 : 0)) : 0;
      var kFront = Math.max(0, s) * bend, kBack = Math.max(0, s) * bend * 0.9;
      pose(this, 'flk', kFront); pose(this, 'frk', Math.max(0, -s) * bend);
      pose(this, 'blk', -kBack); pose(this, 'brk', -Math.max(0, -s) * bend * 0.9);
      // 尾巴、头、耳朵也各有独立关节：空闲时轻摆，跑动时被风带起来
      pose(this, 'tail', Math.sin(t * 2.3) * 0.20 + Math.sin(phase * 0.5) * 0.05);
      pose(this, 'tail2', Math.sin(t * 1.8 + 0.7) * 0.12 + Math.sin(phase) * (moving ? 0.08 : 0.02));
      pose(this, 'neck', Math.sin(t * 1.4) * 0.018 + s * (moving ? 0.045 : 0.008) + (upright ? U*0.5 : 0));
      pose(this, 'earL', Math.sin(t * 2.7 + 0.3) * 0.07 - 0.02);
      pose(this, 'earR', Math.sin(t * 2.1 + 1.6) * 0.07 + 0.02);
    }

    _setAction(name, fade) {
      if (!this.actions || !this.actions[name]) return;
      if (this.currentClip === name) return;
      var next = this.actions[name];
      var prev = this.currentAction;
      this.currentClip = name;
      this.currentAction = next;
      try {
        if (prev && prev !== next) prev.fadeOut(fade || 0.16);
        next.reset();
        next.enabled = true;
        next.setEffectiveWeight(1);
        next.fadeIn(fade || 0.16);
        next.play();
      } catch (e) {}
    }

    resize() {
      var cw = Math.max(1, this.canvas.clientWidth || this.canvas.width || 1);
      var ch = Math.max(1, this.canvas.clientHeight || this.canvas.height || 1);
      if (cw !== this.lastW || ch !== this.lastH) {
        this.lastW = cw; this.lastH = ch;
        this.renderer.setSize(cw, ch, false);
      }
    }

    draw(o) {
      if (this.disposed) return;
      var gl = this.gl;
      if (!gl) return;
      this.resize();
      var r = this.renderer;
      r.setClearColor(0x000000, 0);
      if (o.visible === false) {
        r.clear();
        return;
      }
      if (!this.ready) {
        r.clear();
        return;
      }
      var now = (o.time || (performance.now() / 1000));
      var dt = this.lastTime ? Math.min(0.05, Math.max(0, now - this.lastTime)) : 0.016;
      this.lastTime = now;

      // 换猫 / 换模型
      var ci = (o.coat | 0);
      if (ci !== this.coatIndex) {
        this.coatIndex = ci;
        this._setCoatTextures(ci);
        this._applyLowCoat(ci);
      }
      var wantLow = o.model === 'lowpoly';
      var useLow = wantLow && this.lowReady;
      if (wantLow && !this.lowReady && this.plushReady) useLow = false;
      else if (!wantLow && !this.plushReady && this.lowReady) useLow = true;
      this.activeType = useLow ? 'lowpoly' : 'plush';
      this.pivot.visible = !useLow;
      this.lowPivot.visible = useLow;
      if (o.hideCat) { this.pivot.visible = false; this.lowPivot.visible = false; }

      var speed = Math.abs(o.speed || 0);
      var coatMeta = global.Cat3D.COATS && global.Cat3D.COATS[ci];
      var isUpright = (o.upright === null || o.upright === undefined)
        ? !!(coatMeta && coatMeta.upright) : !!o.upright;
      if (!useLow) {
        var name = 'idle';
        if (o.air) name = 'jump';
        else if (o.attack) name = 'attack';
        else if (speed > 0.06) {
          if (o.sprint || speed > 0.86) name = 'run'; else name = 'walk';
        } else if (isUpright) name = 'sit';
        else name = 'idle';

        this._setAction(name, name === 'jump' || name === 'attack' ? 0.08 : 0.16);
        // 动作速度跟随移动速度
        if (this.currentAction) {
          if (name === 'walk') this.currentAction.timeScale = Math.max(0.55, Math.min(1.8, 0.7 + speed * 1.8));
          else if (name === 'run') this.currentAction.timeScale = Math.max(0.7, Math.min(1.7, 0.65 + speed * 1.3));
          else this.currentAction.timeScale = 1;
        }
        if (this.mixer) this.mixer.update(dt);
      } else {
        this._animateLow(o);
      }

      // 位置 / 朝向 / 倾斜
      var p = o.position || [0, 0, 0];
      this.holder.position.set(p[0], p[1], p[2]);
      this.holder.rotation.z = -(o.yaw || 0) * PIE;
      this.tilt.rotation.x = (o.tilt || 0) + (o.sprint ? -0.055 : 0);
      /* 毛绒猫直立：抬高身体 + 轻微后仰，比原来的坐姿更像站立 */
      var standUp = !useLow && isUpright && !o.air && !o.attack;
      this.tilt.rotation.x += standUp ? -0.16 : 0;
      this.holder.scale.set(standUp ? 1.06 : 1, standUp ? 1.12 : 1, standUp ? 1.05 : 1);
      // 接触阴影由 2D 层（#catShadow）画，Three 层不再重复画
      var sc = 1.0;
      if (ci === 0) sc = 1.04;       // zt家的蓝猫
      else if (ci === 3) sc = 0.97;  // 三花
      if (useLow) {
        this.lowPivot.scale.set(sc, sc, sc);
      } else {
        this.pivot.scale.set(sc * (ci === 0 ? 1.06 : 1), sc, sc);
      }

      // 用游戏自己的相机矩阵（世界 Z 向上）：从 view 的逆矩阵拆出位置/朝向交给 Three
      this.camView.fromArray(o.view);
      this.camWorld.copy(this.camView).invert();
      this.camWorld.decompose(this.camera.position, this.camera.quaternion, this.camera.scale);
      this.camera.updateMatrix();
      this.camera.matrixAutoUpdate = true;
      this.camera.projectionMatrix.fromArray(o.proj);
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();

      r.render(this.scene, this.camera);
    }

    dispose() {
      this.disposed = true;
      try { this.renderer.dispose(); } catch (e) {}
    }
  }

  global.Cat3D.CatRenderer = CatRenderer;
  global.Cat3D.modelCredit = global.CAT_MODEL_DATA.credit;
})(window);
