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
  var _tmpEuler = new THREE.Euler();
  var _tmpQuat = new THREE.Quaternion();
  function mulX(bone, ang) {
    if (!bone || !ang) return;
    _tmpEuler.set(ang, 0, 0, 'XYZ');
    _tmpQuat.setFromEuler(_tmpEuler);
    bone.quaternion.multiply(_tmpQuat);
  }

  /* ============================================================
   * No.11 奶猫（奶氏家族）程序化建模：奶油黄梨形胖猫
   * 局部坐标：X 右、Y 前、Z 上，原点在脚底中心；挂在 tilt 下复用朝向/倾斜。
   * ============================================================ */
  function buildNaimao() {
    var g = new THREE.Group();
    var matBody = new THREE.MeshStandardMaterial({ color: 0xF2AD54, roughness: 0.82, metalness: 0.0 });
    var matDeep = new THREE.MeshStandardMaterial({ color: 0xE89530, roughness: 0.84, metalness: 0.0 });
    var matEarIn = new THREE.MeshStandardMaterial({ color: 0xD48020, roughness: 0.88, metalness: 0.0 });
    var matEye = new THREE.MeshStandardMaterial({ color: 0xd3dc95, roughness: 0.42, metalness: 0.0 });
    var matPupil = new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.22, metalness: 0.0 });
    var matMouth = new THREE.MeshStandardMaterial({ color: 0x6a5224, roughness: 0.6, metalness: 0.0 });

    function mesh(geo, mat) { var m = new THREE.Mesh(geo, mat); m.frustumCulled = false; return m; }

    /* 梨形身体：车削轮廓，底部圆鼓、胸口收窄、头顶圆滑。 */
    var prof = [
      [0.05, 0.012], [0.19, 0.045], [0.275, 0.15], [0.30, 0.285], [0.278, 0.42],
      [0.232, 0.545], [0.192, 0.645], [0.138, 0.725], [0.062, 0.765], [0.0, 0.778]
    ].map(function (p) { return new THREE.Vector2(p[0], p[1]); });
    var bodyGeo = new THREE.LatheGeometry(prof, 28);
    bodyGeo.rotateX(Math.PI / 2);
    var body = mesh(bodyGeo, matBody);
    body.scale.set(1, 1.04, 1);
    g.add(body);

    /* 耳朵：圆润三角，略外倾，内耳深橙黄。 */
    var earGeo = new THREE.ConeGeometry(0.088, 0.17, 12);
    earGeo.rotateX(Math.PI / 2);
    earGeo.scale(1, 0.55, 1);
    var earInGeo = new THREE.ConeGeometry(0.048, 0.105, 10);
    earInGeo.rotateX(Math.PI / 2);
    earInGeo.scale(1, 0.5, 1);
    [-1, 1].forEach(function (sgn) {
      var eg = new THREE.Group();
      eg.position.set(sgn * 0.142, 0.015, 0.705);
      eg.rotation.y = sgn * 0.30;
      var e = mesh(earGeo, matBody); e.position.z = 0.075; eg.add(e);
      var ei = mesh(earInGeo, matEarIn); ei.position.set(0, 0.03, 0.062); eg.add(ei);
      g.add(eg);
    });

    /* 大眼睛：浅黄绿巩膜 + 大黑瞳，向外凸出。 */
    var eyes = [];
    [-1, 1].forEach(function (sgn) {
      var eg = new THREE.Group();
      eg.position.set(sgn * 0.088, 0.196, 0.566);
      var white = mesh(new THREE.SphereGeometry(0.082, 18, 14), matEye);
      white.scale.set(1, 0.82, 1);
      eg.add(white);
      var pupil = mesh(new THREE.SphereGeometry(0.045, 14, 12), matPupil);
      pupil.position.set(sgn * 0.004, 0.056, -0.004);
      pupil.scale.set(1, 0.75, 1);
      eg.add(pupil);
      g.add(eg);
      eyes.push(eg);
    });

    /* 抿嘴微笑：一小段深色圆弧。 */
    var mouthGeo = new THREE.TorusGeometry(0.052, 0.0052, 6, 14, Math.PI * 0.52);
    mouthGeo.rotateZ(-Math.PI / 2 - Math.PI * 0.26);
    mouthGeo.rotateX(Math.PI / 2);
    var mouth = mesh(mouthGeo, matMouth);
    mouth.position.set(0, 0.252, 0.492);
    g.add(mouth);

    /* 四条短腿 + 圆爪（三趾），按前左/前右/后左/后右保存用于摆腿动画。 */
    var legs = {};
    function makeLeg(sx, sy, sz, front) {
      var lg = new THREE.Group();
      lg.position.set(sx, sy, sz);
      var legGeo = new THREE.CylinderGeometry(0.056, 0.066, 0.12, 12);
      legGeo.rotateX(Math.PI / 2);
      var leg = mesh(legGeo, matDeep);
      leg.position.z = -0.06;
      lg.add(leg);
      var paw = mesh(new THREE.SphereGeometry(0.072, 14, 10), matBody);
      paw.scale.set(1.02, 1.3, 0.62);
      paw.position.set(0, 0.022, -0.132);
      lg.add(paw);
      for (var ti = -1; ti <= 1; ti++) {
        var toe = mesh(new THREE.SphereGeometry(0.021, 10, 8), matDeep);
        toe.position.set(ti * 0.034, 0.092, -0.152);
        lg.add(toe);
      }
      return lg;
    }
    legs.FL = makeLeg(-0.135, 0.105, 0.172, true);
    legs.FR = makeLeg(0.135, 0.105, 0.172, true);
    legs.HL = makeLeg(-0.235, -0.055, 0.135, false);
    legs.HR = makeLeg(0.235, -0.055, 0.135, false);
    g.add(legs.FL); g.add(legs.FR); g.add(legs.HL); g.add(legs.HR);

    /* 短粗小尾巴：从屁股后面翘起。 */
    var tailGeo = new THREE.TorusGeometry(0.115, 0.040, 8, 14, Math.PI * 0.82);
    tailGeo.rotateZ(-Math.PI * 0.15);
    tailGeo.rotateY(Math.PI / 2);
    var tail = mesh(tailGeo, matDeep);
    tail.position.set(0.16, -0.255, 0.145);
    g.add(tail);

    /* 滑翔小翅膀：平时收拢在背上不可见，滑翔时展开并扇动。 */
    var matWing = new THREE.MeshStandardMaterial({ color: 0xF2E2C4, roughness: 0.85, metalness: 0.0, side: THREE.DoubleSide });
    var wings = new THREE.Group();
    [-1, 1].forEach(function (sgn) {
      var wg = new THREE.Group();
      wg.userData.sgn = sgn;
      var wm = mesh(new THREE.SphereGeometry(0.13, 12, 10), matWing);
      wm.scale.set(1.15, 0.15, 0.9);
      wm.position.set(sgn * 0.10, 0.02, 0.06);
      wg.add(wm);
      wg.position.set(sgn * 0.165, -0.02, 0.42);
      wings.add(wg);
    });
    wings.visible = false;
    g.add(wings);

    g.userData = { body: body, eyes: eyes, legs: legs, wings: wings };
    return g;
  }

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
      this.naimao = buildNaimao();
      this.naimao.visible = false;
      this.tilt.add(this.naimao);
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
      this.bones = {}; this.restQ = {};
      this.model.traverse(function (obj) {
        if (obj.isBone) { self.bones[obj.name] = obj; self.restQ[obj.name] = obj.quaternion.clone(); }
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
      var isNaimao = (ci === 3);
      this.pivot.visible = !o.hideCat && !isNaimao;
      if (this.naimao) {
        this.naimao.visible = isNaimao && !o.hideCat;
        var nmWings = this.naimao.userData && this.naimao.userData.wings;
        if (nmWings) nmWings.visible = isNaimao && !o.hideCat && !!o.gliding;
      }

      var speed = Math.abs(o.speed || 0);
      var coatMeta = global.Cat3D.COATS && global.Cat3D.COATS[ci];
      var isUpright = (o.upright === null || o.upright === undefined)
        ? !!(coatMeta && coatMeta.upright) : !!o.upright;
      var climbing = !!o.climbing;
      if (!isNaimao) {
        var name = 'idle';
        if (climbing) name = 'walk';
        else if (o.air) name = 'jump';
        else if (o.attack) name = 'attack';
        else if (isUpright) name = 'sit';   // 直立时躯干用坐立姿态，四肢由程序化步态补足
        else if (speed > 0.06) {
          if (o.sprint || speed > 0.86) name = 'run'; else name = 'walk';
        }

        this._setAction(name, name === 'jump' || name === 'attack' ? 0.08 : 0.16);
        // 动作速度跟随移动速度
        if (this.currentAction) {
          if (climbing) this.currentAction.timeScale = 0.55;
          else if (name === 'walk') this.currentAction.timeScale = Math.max(0.55, Math.min(1.8, 0.7 + speed * 1.8));
          else if (name === 'run') this.currentAction.timeScale = Math.max(0.7, Math.min(1.7, 0.65 + speed * 1.3));
          else this.currentAction.timeScale = 1;
        }
        if (this.mixer) this.mixer.update(dt);
        this._poseLimbs(o, isUpright, climbing, speed);
      } else if (this.naimao) {
        this._animateNaimao(o, speed, climbing, isUpright, dt);
      }

      // 位置 / 朝向 / 倾斜
      var p = o.position || [0, 0, 0];
      var standing = isUpright && !o.air && !o.attack && !climbing;
      var waddle = 0, bounce = 0;
      if (standing && speed > 0.06) {
        var wp = o.gait || 0;
        waddle = Math.sin(wp) * 0.11;                 // 左右摇摆
        bounce = Math.abs(Math.sin(wp)) * 0.045;      // 小碎步起伏
      }
      this.holder.position.set(p[0], p[1], p[2] + bounce);
      this.holder.rotation.z = -(o.yaw || 0) * PIE;
      if (climbing) {
        /* 贴墙攀爬：身体竖起、肚皮朝墙、头朝上。 */
        this.tilt.rotation.x = 1.15;
        this.tilt.rotation.y = 0;
      } else {
        this.tilt.rotation.x = (o.tilt || 0) + (o.sprint ? -0.055 : 0) + (standing ? (-0.12 - speed * 0.06) : 0);
        this.tilt.rotation.y = waddle;
      }
      this.holder.scale.set(standing ? 1.06 : 1, standing ? 1.12 : 1, standing ? 1.05 : 1);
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

    /* 奶猫（No.11）程序化动画：呼吸、眨眼、小碎步摆腿、跳跃收腿。 */
    _animateNaimao(o, speed, climbing, isUpright, dt) {
      var nm = this.naimao, ud = nm.userData;
      var t = o.time || (performance.now() / 1000);
      var gait = o.gait || 0;
      var movingF = speed > 0.06 && !climbing && !o.air;
      var bounce = movingF ? Math.abs(Math.sin(gait)) * 0.05 : 0;
      var breathe = Math.sin(t * 2.0);
      nm.position.z = bounce + (movingF ? 0 : breathe * 0.006);
      nm.rotation.z = movingF ? Math.sin(gait) * 0.05 : 0;   // 轻微左右晃
      if (ud.body) ud.body.scale.set(1 + (movingF ? 0 : breathe * 0.008), 1.04, 1);
      if (ud.eyes) {
        var blink = (Math.sin(t * 0.83 + 1.3) > 0.985) ? 0.12 : 1;
        for (var ei = 0; ei < ud.eyes.length; ei++) ud.eyes[ei].scale.z = blink;
      }
      if (ud.legs) {
        var L = ud.legs;
        var sw = movingF ? Math.sin(gait) * 0.55 : 0;
        var sw2 = movingF ? Math.sin(gait + Math.PI) * 0.55 : 0;
        L.FL.rotation.x = sw;
        L.FR.rotation.x = sw2;
        L.HL.rotation.x = sw2 * 0.85;
        L.HR.rotation.x = sw * 0.85;
        if (o.air) {
          var tuck = o.air > 0 ? -0.5 : 0.35;
          L.FL.rotation.x = tuck; L.FR.rotation.x = tuck;
          L.HL.rotation.x = tuck * 0.7; L.HR.rotation.x = tuck * 0.7;
        }
      }
      if (o.attack) {
        var k = 0.12;
        nm.rotation.y = Math.sin(t * 26) * k * 0.4;
        nm.scale.setScalar(1 + Math.abs(Math.sin(t * 18)) * 0.04);
      } else {
        nm.rotation.y = 0;
        nm.scale.setScalar(1);
      }
      if (ud.wings && o.gliding) {
        var fl = Math.sin(t * 8) * 0.30;
        for (var wi = 0; wi < ud.wings.children.length; wi++) {
          var wg = ud.wings.children[wi];
          wg.rotation.y = wg.userData.sgn * (0.45 + fl);
        }
      }
    }

    /* 覆盖层程序化步态：直立时把后腿从坐姿的盘腿改成伸直支撑，配合摆腿/摆臂。 */
    _poseLimbs(o, isUpright, climbing, speed) {
      if (!this.bones || !this.restQ || climbing || !isUpright) return;
      var B = this.bones, RQ = this.restQ;
      var gait = o.gait || 0;
      var movingF = speed > 0.06;
      var amp = movingF ? 0.52 : 0;
      var sides = [['L', 1], ['R', -1]];
      for (var i = 0; i < 2; i++) {
        var s = sides[i][0], sg = sides[i][1];
        var ph = gait + (sg < 0 ? Math.PI : 0);
        var hu = B['BackUpperLeg_' + s];
        if (hu && RQ['BackUpperLeg_' + s]) {
          hu.quaternion.copy(RQ['BackUpperLeg_' + s]);
          mulX(hu, 0.18 + Math.sin(ph) * amp);
        }
        var hl = B['BackLowerLeg_' + s];
        if (hl && RQ['BackLowerLeg_' + s]) {
          hl.quaternion.copy(RQ['BackLowerLeg_' + s]);
          mulX(hl, movingF ? Math.max(0, Math.sin(ph + 1.1)) * 0.6 : 0.12);
        }
        var fu = B['FrontUpperLeg_' + s];
        if (fu) mulX(fu, movingF ? Math.sin(ph + Math.PI) * 0.32 : 0);
        var fl = B['FrontLowerLeg_' + s];
        if (fl) mulX(fl, movingF ? 0.12 + Math.sin(ph + Math.PI) * 0.18 : 0);
      }
    }

    dispose() {
      this.disposed = true;
      try { this.renderer.dispose(); } catch (e) {}
    }
  }

  global.Cat3D.CatRenderer = CatRenderer;
  global.Cat3D.modelCredit = global.CAT_MODEL_DATA.credit;
})(window);
