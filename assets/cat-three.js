/* ============================================================
 * 华农猫模拟器 · Three.js 骨骼动画猫渲染器
 * 模型：Vuena - Cute Pets & Wildlife (CC0)，12 段动画。
 * 与旧 Cat3D.CatRenderer 保持同一 draw(o) 接口，可直接替换。
 * ============================================================ */
(function (global) {
  'use strict';
  if (!global.THREE || !global.CAT_MODEL_DATA) return;

  var PIE = Math.PI / 180;
  var gltfPromise = null, texPromise = null, shadowTex = null;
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

  class CatRenderer {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.opts = opts || {};
      this.lod = this.opts.lod === 1 ? 1 : 0;
      this.ready = false;
      this.plushReady = false;
      this.disposed = false;
      this.currentAction = null;
      this.currentClip = '';
      this.lastTime = 0;
      this.lastW = 0; this.lastH = 0;
      this.coatIndex = 0;

      var renderer = new THREE.WebGLRenderer({
        canvas: canvas, alpha: true, antialias: false,
        powerPreference: 'high-performance', premultipliedAlpha: false
      });
      // 像素比由游戏层显式传入（桌面上限 1.25、手机 1.0），不依赖全局 devicePixelRatio。
      renderer.setPixelRatio(Math.min(this.opts.pixelRatio || 1, 1.25));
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

      var self = this;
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

    /* 画质缩放：按 scale 降低覆盖层内部渲染分辨率，缓解集显/弱独显的显存压力。 */
    setQuality(scale) {
      if (this.disposed) return;
      this.qScale = scale || 1;
      try {
        this.renderer.setPixelRatio(Math.min((this.opts.pixelRatio || 1) * this.qScale, 1.25));
        this.lastW = -1; this.lastH = -1;   /* 强制下一次 resize 真正 setSize 生效 */
        this.resize();
      } catch (e) {}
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

      // 换猫
      var ci = (o.coat | 0);
      if (ci !== this.coatIndex) {
        this.coatIndex = ci;
        this._setCoatTextures(ci);
      }
      this.pivot.visible = !o.hideCat;

      var speed = Math.abs(o.speed || 0);
      var coatMeta = global.Cat3D.COATS && global.Cat3D.COATS[ci];
      var isUpright = (o.upright === null || o.upright === undefined)
        ? !!(coatMeta && coatMeta.upright) : !!o.upright;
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

      // 位置 / 朝向 / 倾斜
      var p = o.position || [0, 0, 0];
      this.holder.position.set(p[0], p[1], p[2]);
      this.holder.rotation.z = -(o.yaw || 0) * PIE;
      this.tilt.rotation.x = (o.tilt || 0) + (o.sprint ? -0.055 : 0);
      /* 毛绒猫直立：抬高身体 + 轻微后仰，比原来的坐姿更像站立 */
      var standUp = isUpright && !o.air && !o.attack;
      this.tilt.rotation.x += standUp ? -0.16 : 0;
      this.holder.scale.set(standUp ? 1.06 : 1, standUp ? 1.12 : 1, standUp ? 1.05 : 1);
      // 接触阴影由 2D 层（#catShadow）画，Three 层不再重复画
      var sc = 1.0;
      if (ci === 0) sc = 1.04;       // zt家的蓝猫
      else if (ci === 3) sc = 0.97;  // 三花
      this.pivot.scale.set(sc * (ci === 0 ? 1.06 : 1), sc, sc);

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
