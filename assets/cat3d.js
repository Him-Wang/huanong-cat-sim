/* ============================================================
 * 华农猫模拟器 · 程序化 3D 猫渲染器（贴照片 + 待机/跑动动画）
 * 5 只猫对应 5 张 meme 猫图；每只属性不同。
 * 造型：放样躯干 + 锥形四肢 + 楔形头/耳，不再是一堆圆球。
 * 坐标：X 东, Y 北(猫朝向), Z 上；单位米。
 * ============================================================ */
(function (global) {
  'use strict';

  const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],
        sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],
        scale=(a,s)=>[a[0]*s,a[1]*s,a[2]*s],
        dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
        cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
        norm=a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return[a[0]/l,a[1]/l,a[2]/l]};

  function mat4TRS(t,rz,s){const c=Math.cos(rz),si=Math.sin(rz);return new Float32Array([
    c*s[0],si*s[0],0,0, -si*s[1],c*s[1],0,0, 0,0,s[2],0, t[0],t[1],t[2],1])}

  // ---------- 5 只猫：外观 + 属性（0~5 用于展示） ----------
  const COATS=[
    {name:'白胖橘座',body:[0.94,0.92,0.88],chubby:1.06,upright:false,squint:0.55,texRepeat:1.6,
     marks:{headTop:[0.10,0.09,0.08]},
     desc:'慢吞吞，但一爪顶俩', speed:0.82, jump:0.90, power:1.25, luck:1.00, good:1, bad:1, scale:1.02,
     stats:{速度:2,弹跳:2,破坏:5,好运:3}},
    {name:'震惊虎斑',body:[0.66,0.50,0.33],chubby:0.94,upright:false,squint:0.0,wideEye:true,texRepeat:2.0,
     marks:{tabby:[0.30,0.21,0.13]},
     desc:'跑得最快，手也最欠', speed:1.16, jump:1.16, power:1.00, luck:1.00, good:1, bad:2, scale:0.96,
     stats:{速度:5,弹跳:5,破坏:3,好运:2}},
    {name:'眯眼白猫',body:[0.95,0.94,0.91],chubby:0.96,upright:false,squint:0.85,texRepeat:1.5,
     marks:{},
     desc:'看得透，捡得也多', speed:0.95, jump:1.00, power:0.95, luck:1.35, good:2, bad:1, scale:0.98,
     stats:{速度:3,弹跳:3,破坏:2,好运:5}},
    {name:'站立三花',body:[0.96,0.94,0.90],chubby:0.88,upright:true,squint:0.30,texRepeat:1.8,
     marks:{patch:[0.80,0.48,0.20],patch2:[0.12,0.11,0.10],headTop:[0.12,0.11,0.10]},
     desc:'两条腿走路，跳得最高', speed:1.00, jump:1.45, power:1.00, luck:1.10, good:1, bad:1, scale:0.92,
     stats:{速度:3,弹跳:5,破坏:3,好运:3}},
    {name:'无语橘猫',body:[0.86,0.66,0.40],chubby:0.98,upright:false,squint:0.62,texRepeat:1.9,
     marks:{headTop:[0.70,0.50,0.28]},
     desc:'懒得理你，爪子很狠', speed:0.90, jump:0.95, power:1.40, luck:1.20, good:1, bad:1, scale:1.00,
     stats:{速度:2,弹跳:2,破坏:5,好运:4}}
  ];

  // ---------- 几何构建 ----------
  function Builder(){return{p:[],n:[],uv:[],c:[],useTex:[],part:[],i:[],curPart:0}}
  function pushTri(b,a,bb,c,col,uvs,useTex,part){
    const n=norm(cross(sub(bb,a),sub(c,a))),base=b.p.length/3;
    const U=uvs||[[0.5,0],[0.5,1],[0,0]];
    const pt=(part==null?b.curPart:part);
    for(let k=0;k<3;k++){
      b.p.push(...[a,bb,c][k]);b.n.push(...n);b.c.push(...col);
      b.uv.push(...U[k]);b.useTex.push(useTex?1:0);b.part.push(pt);
    }
    b.i.push(base,base+1,base+2);
  }
  function pushQuad(b,a,bb,c,d,col,uvs,useTex,part){
    pushTri(b,a,bb,c,col,[uvs[0],uvs[1],uvs[2]],useTex,part);
    pushTri(b,a,c,d,col,[uvs[0],uvs[2],uvs[3]],useTex,part);
  }
  // 椭球（用于爪、眼、鼻等小件）
  function sphere(b,center,r,col,seg,ring,squash,tu,tv,part){
    seg=seg||10;ring=ring||8;squash=squash||[1,1,1];tu=tu||1;tv=tv||1;
    const idx=[];
    for(let j=0;j<=ring;j++){
      const phi=Math.PI*j/ring;
      for(let i=0;i<=seg;i++){
        const th=2*Math.PI*i/seg;
        const x=Math.sin(phi)*Math.cos(th)*r*squash[0],
              y=Math.sin(phi)*Math.sin(th)*r*squash[1],
              z=Math.cos(phi)*r*squash[2];
        b.p.push(...add(center,[x,y,z]));
        b.n.push(...norm([x/(squash[0]*squash[0]),y/(squash[1]*squash[1]),z/(squash[2]*squash[2])]));
        b.c.push(...col);
        b.uv.push((th/(2*Math.PI)+0.25)*tu,(1-j/ring)*tv);
        b.useTex.push(1);b.part.push(part==null?b.curPart:part);
        idx.push(b.p.length/3-1);
      }
    }
    for(let j=0;j<ring;j++)for(let i=0;i<seg;i++){
      const a=idx[j*(seg+1)+i],c=idx[j*(seg+1)+i+1],d=idx[(j+1)*(seg+1)+i],e=idx[(j+1)*(seg+1)+i+1];
      b.i.push(a,d,c,c,d,e);
    }
  }
  // 沿 Y 放样（躯干/头）：sections = [{y,z,rx,rz}]
  function loftY(b,secs,col,tu,tv,part,seg){
    seg=seg||16;
    const rings=secs.map((s,si)=>{
      const ring=[],uvs=[];
      for(let i=0;i<=seg;i++){
        const a=2*Math.PI*i/seg;
        ring.push([Math.cos(a)*s.rx, s.y, s.z+Math.sin(a)*s.rz]);
        uvs.push([(i/seg)*tu,(si/(secs.length-1))*tv]);
      }
      return{ring,uvs};
    });
    for(let si=0;si<secs.length-1;si++){
      const A=rings[si],B=rings[si+1];
      for(let i=0;i<seg;i++)
        pushQuad(b,A.ring[i],A.ring[i+1],B.ring[i+1],B.ring[i],col,
          [A.uvs[i],A.uvs[i+1],B.uvs[i+1],B.uvs[i]],true,part);
    }
    const first=rings[0],last=rings[rings.length-1];
    for(let i=1;i<seg-1;i++){
      pushTri(b,first.ring[0],first.ring[i+1],first.ring[i],col,null,true,part);
      pushTri(b,last.ring[0],last.ring[i],last.ring[i+1],col,null,true,part);
    }
  }
  // 沿 Z 放样（站立猫躯干）：sections = [{z,rx,ry,cy}]
  function loftZ(b,secs,col,tu,tv,part,seg){
    seg=seg||16;
    const rings=secs.map((s,si)=>{
      const ring=[],uvs=[];
      for(let i=0;i<=seg;i++){
        const a=2*Math.PI*i/seg;
        ring.push([Math.cos(a)*s.rx, (s.cy||0)+Math.sin(a)*s.ry, s.z]);
        uvs.push([(i/seg)*tu,(si/(secs.length-1))*tv]);
      }
      return{ring,uvs};
    });
    for(let si=0;si<secs.length-1;si++){
      const A=rings[si],B=rings[si+1];
      for(let i=0;i<seg;i++)
        pushQuad(b,A.ring[i],A.ring[i+1],B.ring[i+1],B.ring[i],col,
          [A.uvs[i],A.uvs[i+1],B.uvs[i+1],B.uvs[i]],true,part);
    }
    const first=rings[0],last=rings[rings.length-1];
    for(let i=1;i<seg-1;i++){
      pushTri(b,first.ring[0],first.ring[i+1],first.ring[i],col,null,true,part);
      pushTri(b,last.ring[0],last.ring[i],last.ring[i+1],col,null,true,part);
    }
  }
  // 锥形肢体（腿/手臂/颈/胡须）
  function limb(b,p0,p1,r0,r1,col,part,seg){
    seg=seg||8;
    const ax=norm(sub(p1,p0)),ref=Math.abs(ax[2])<0.9?[0,0,1]:[1,0,0];
    const u=norm(cross(ax,ref)),v=cross(ax,u);
    const ring0=[],ring1=[],uv0=[],uv1=[];
    for(let i=0;i<=seg;i++){
      const a=2*Math.PI*i/seg;
      ring0.push(add(p0,add(scale(u,Math.cos(a)*r0),scale(v,Math.sin(a)*r0))));
      ring1.push(add(p1,add(scale(u,Math.cos(a)*r1),scale(v,Math.sin(a)*r1))));
      uv0.push([i/seg,0]);uv1.push([i/seg,1]);
    }
    for(let i=0;i<seg;i++)
      pushQuad(b,ring0[i],ring0[i+1],ring1[i+1],ring1[i],col,
        [uv0[i],uv0[i+1],uv1[i+1],uv1[i]],true,part);
    for(let i=1;i<seg-1;i++){
      pushTri(b,ring0[0],ring0[i],ring0[i+1],col,null,true,part);
      pushTri(b,ring1[0],ring1[i+1],ring1[i],col,null,true,part);
    }
  }
  // 尖耳（四棱锥）
  function ear(b,center,tip,hw,hd,col,part){
    const A=add(center,[-hw,0,0]),B=add(center,[hw,0,0]),
          C=add(center,[0,-hd,0]),D=add(center,[0,hd,0]);
    pushTri(b,A,D,tip,col,null,true,part);
    pushTri(b,D,B,tip,col,null,true,part);
    pushTri(b,B,C,tip,col,null,true,part);
    pushTri(b,C,A,tip,col,null,true,part);
    pushTri(b,A,C,B,col,null,true,part);
    pushTri(b,A,B,D,col,null,true,part);
  }
  // 尾巴（弯曲、渐细，part=6）
  function tail(b,base,col,part){
    let prev=base,pr=0.032;
    const segs=9;
    for(let s=1;s<=segs;s++){
      const t=s/segs;
      const cur=[base[0], base[1]-0.20*t, base[2]+0.05+0.34*t*t+0.05*Math.sin(t*3)];
      const r=Math.max(0.007,pr*(1-0.70*t));
      limb(b,prev,cur,r,Math.max(0.006,r*0.88),col,part,6);
      prev=cur;
    }
  }
  // 头：以 center=[x,y,z] 为中心的真实猫头（圆、短吻、小立耳），带标志性花纹
  function buildHead(b,center,white,rep,C){
    const part=1,hy=center[1],hz=center[2];
    loftY(b,[
      {y:hy-0.075,z:hz-0.004,rx:0.070,rz:0.066},
      {y:hy-0.035,z:hz,       rx:0.100,rz:0.092},
      {y:hy+0.010,z:hz,       rx:0.106,rz:0.096},
      {y:hy+0.050,z:hz-0.004, rx:0.094,rz:0.084},
      {y:hy+0.078,z:hz-0.012, rx:0.066,rz:0.058},
      {y:hy+0.094,z:hz-0.018, rx:0.032,rz:0.028}
    ],white,rep,rep,part,18);
    // 小立耳（比例更接近真猫）
    ear(b,[-0.068,hy+0.005,hz+0.072],[-0.085,hy-0.010,hz+0.170],0.046,0.036,C.body,7);
    ear(b,[ 0.068,hy+0.005,hz+0.072],[ 0.085,hy-0.010,hz+0.170],0.046,0.036,C.body,7);
    ear(b,[-0.068,hy+0.005,hz+0.072],[-0.085,hy-0.010,hz+0.170],0.030,0.022,[0.92,0.62,0.65],7);
    ear(b,[ 0.068,hy+0.005,hz+0.072],[ 0.085,hy-0.010,hz+0.170],0.030,0.022,[0.92,0.62,0.65],7);
    // 眼睛（略大、圆，猫感）
    const eyeY=hy+0.050,eyeZ=hz+0.018;
    for(const s of [-1,1]){
      if(C.squint>0.6){
        sphere(b,[s*0.050,eyeY,eyeZ],0.027,[0.20,0.15,0.12],10,8,[1.2,0.25,0.34],1,1,part);
      }else{
        const er=C.wideEye?0.040:0.032;
        sphere(b,[s*0.050,eyeY,eyeZ],er,[0.97,0.96,0.90],10,8,[1,1,0.5],1,1,part);
        sphere(b,[s*0.050,eyeY+0.016,eyeZ+0.012],er*0.55,[0.08,0.07,0.06],10,8,[1,1,0.6],1,1,part);
      }
    }
    // 小鼻子
    sphere(b,[0,hy+0.100,hz-0.012],0.015,[0.88,0.52,0.55],8,6,[1.2,0.8,0.7],1,1,part);
    // 胡须
    for(const s of [-1,1])for(let k=-1;k<=1;k++)
      limb(b,[s*0.048,hy+0.070+k*0.006,hz-0.012],[s*0.170,hy+0.078+k*0.020,hz-0.022],0.003,0.0015,[0.42,0.40,0.37],part,3);

    // ===== 各猫标志性花纹 =====
    if(C.marks){
      if(C.marks.headTop){
        sphere(b,[0,hy-0.030,hz+0.062],0.048,C.marks.headTop,10,8,[1.5,0.95,0.5],1,1,part);
        sphere(b,[-0.055,hy-0.012,hz+0.050],0.028,C.marks.headTop,8,6,[1,0.8,0.5],1,1,part);
      }
      if(C.marks.tabby){
        for(const s of [-1,0,1])
          sphere(b,[s*0.036,hy+0.018,hz+0.070],0.013,C.marks.tabby,8,6,[0.55,1.5,0.5],1,1,part);
        for(const s of [-1,1]){
          sphere(b,[s*0.088,hy+0.010,hz+0.012],0.018,C.marks.tabby,8,6,[0.4,1.4,0.7],1,1,part);
          sphere(b,[s*0.078,hy-0.040,hz+0.055],0.020,C.marks.tabby,8,6,[0.5,1.2,0.6],1,1,part);
        }
      }
      if(C.marks.patch){
        sphere(b,[-0.060,hy-0.025,hz+0.058],0.038,C.marks.patch,8,6,[0.95,0.8,0.7],1,1,part);
        sphere(b,[0.072,hy+0.005,hz+0.022],0.032,C.marks.patch2||C.marks.patch,8,6,[0.8,0.8,0.7],1,1,part);
        sphere(b,[0.080,hy+0.045,hz-0.030],0.024,C.marks.patch,8,6,[0.8,0.7,0.7],1,1,part);
      }
    }
  }

  function buildCat(coatIndex, uprightOverride){
    const C=COATS[coatIndex],b=Builder(),body=C.body,rep=C.texRepeat,white=[0.97,0.95,0.92];
    const isUpright=(uprightOverride===undefined||uprightOverride===null)?C.upright:!!uprightOverride;
    if(isUpright){
      // ===== 直立形态（所有猫都能站起来）：直立躯干 + 前伸双臂 =====
      b.curPart=0;
      loftZ(b,[
        {z:0.06,rx:0.100,ry:0.085},
        {z:0.18,rx:0.095,ry:0.080},
        {z:0.32,rx:0.080,ry:0.070},
        {z:0.46,rx:0.098,ry:0.082},
        {z:0.56,rx:0.108,ry:0.088}
      ],body,rep,rep,0,16);
      // 白肚
      sphere(b,[0,0.055,0.30],0.075,white,10,8,[0.85,0.55,1.5],1,1,0);
      // 颈 + 头
      limb(b,[0,0.0,0.55],[0,0.02,0.65],0.070,0.065,white,1);
      buildHead(b,[0,0.02,0.72],white,rep,C);
      // 前伸的手臂（part 2/3）
      limb(b,[-0.095,0.02,0.53],[-0.135,0.19,0.42],0.048,0.036,body,2);
      limb(b,[ 0.095,0.02,0.53],[ 0.135,0.19,0.42],0.048,0.036,body,3);
      sphere(b,[-0.14,0.22,0.41],0.042,white,8,6,[1,1.2,0.75],1,1,2);
      sphere(b,[ 0.14,0.22,0.41],0.042,white,8,6,[1,1.2,0.75],1,1,3);
      // 腿（part 4）
      limb(b,[-0.065,0.0,0.10],[-0.075,0.01,0.03],0.052,0.042,body,4);
      limb(b,[ 0.065,0.0,0.10],[ 0.075,0.01,0.03],0.052,0.042,body,4);
      sphere(b,[-0.075,0.05,0.028],0.046,white,8,6,[1,1.4,0.6],1,1,4);
      sphere(b,[ 0.075,0.05,0.028],0.046,white,8,6,[1,1.4,0.6],1,1,4);
      tail(b,[0,-0.10,0.12],body,6);
    }else{
      // ===== 四足猫：真实猫比例（肩高约0.30m，身长0.54m，腿短而直，头圆耳小） =====
      b.curPart=0;
      const ch=C.chubby||1;
      // 躯干：横长椭桶，背部略高，腹部离地约0.17m
      loftY(b,[
        {y:-0.31,z:0.255,rx:0.040,rz:0.048},
        {y:-0.25,z:0.262,rx:0.082*ch,rz:0.090},
        {y:-0.14,z:0.268,rx:0.084*ch,rz:0.092},
        {y:-0.02,z:0.272,rx:0.090*ch,rz:0.098},
        {y: 0.10,z:0.276,rx:0.092*ch,rz:0.100},
        {y: 0.19,z:0.280,rx:0.088*ch,rz:0.096},
        {y: 0.25,z:0.288,rx:0.070*ch,rz:0.080}
      ],body,rep,rep,0,18);
      // 白胸毛（前胸）
      sphere(b,[0,0.20,0.255],0.075,white,10,8,[0.85,0.65,0.95],1,1,0);
      // 短颈 + 头
      limb(b,[0,0.235,0.30],[0,0.285,0.365],0.062,0.056,white,1);
      buildHead(b,[0,0.30,0.41],white,rep,C);
      // 四肢：短而直，爪贴地（part 2=FL 3=FR 4=BL 5=BR）
      function leg(x,yTop,yHip,part){
        limb(b,[x,yTop,0.245],[x,yHip,0.105],0.050,0.040,body,part);
        limb(b,[x,yHip,0.105],[x,yHip-0.012,0.030],0.038,0.032,body,part);
        sphere(b,[x,yHip-0.020,0.022],0.040,white,8,6,[1,1.45,0.52],1,1,part);
      }
      leg(-0.072,0.165,0.16,2);
      leg( 0.072,0.165,0.16,3);
      leg(-0.078,-0.195,-0.20,4);
      leg( 0.078,-0.195,-0.20,5);
      // 尾巴：从臀后伸出、自然上翘
      tail(b,[0,-0.30,0.30],body,6);
    }
    return{positions:new Float32Array(b.p),normals:new Float32Array(b.n),
      uvs:new Float32Array(b.uv),colors:new Float32Array(b.c),
      useTex:new Float32Array(b.useTex),parts:new Float32Array(b.part),
      indices:new Uint16Array(b.i),count:b.i.length};
  }

  // ---------- 着色器 ----------
  const VS=`#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec3 aNormal;
  layout(location=2) in vec3 aColor;
  layout(location=3) in vec2 aUV;
  layout(location=4) in float aUseTex;
  layout(location=5) in float aPart;
  uniform mat4 uProj,uView,uModel;
  uniform float uTime,uGait,uMove,uUpright,uSprint,uAir,uLand,uTilt;
  out vec3 vNormal,vColor,vWorld; out vec2 vUV; out float vUseTex;
  void main(){
    vec3 p=aPos;
    // 身体呼吸（静止时明显，跑动时让位于步态起伏）
    float idle=1.0-clamp(uMove,0.0,1.0);
    if(aPart<0.5){ p.z += sin(uTime*1.8)*0.008*idle + sin(uGait*2.0)*0.014*uMove; }
    // 头：随步伐点头，冲刺时压低
    if(abs(aPart-1.0)<0.5){
      p.z += sin(uTime*1.3+0.5)*0.006*idle + sin(uGait*2.0+0.6)*0.010*uMove;
      p.y -= 0.03*uSprint;
    }
    // 尾巴摆动：越靠末端摆幅越大；跑动时尾巴更飘
    if(abs(aPart-6.0)<0.5){
      float k=clamp((p.z-0.24)*2.4,0.0,1.0);
      p.x += sin(uTime*2.2 + p.z*5.0)*0.10*k*(1.0+0.6*uMove);
      p.y += cos(uTime*1.7)*0.02*k - 0.05*k*uSprint;
    }
    // 四肢摆动：绕肩/髋关节（z≈0.245）前后摆，对角同步（FL+BR / FR+BL）
    if(aPart>1.5 && aPart<5.5 && uUpright<0.5){
      float ph=0.0;
      if(abs(aPart-3.0)<0.5) ph=3.14159;      // FR 与 FL 反相
      else if(abs(aPart-4.0)<0.5) ph=3.14159; // BL 与 BR 反相
      float amp=0.55*uMove + 0.30*uSprint;
      float ang=sin(uGait+ph)*amp;
      // 膝/肘弯曲：腿往后摆时收起一点
      float bend=0.20*uMove*max(0.0,cos(uGait+ph));
      float cy=(aPart>3.5)?-0.195:0.165, cz=0.245;
      float dy=p.y-cy, dz=p.z-cz;
      float c=cos(ang), s=sin(ang);
      p.y=cy+dy*c-dz*s - bend*0.03;
      p.z=cz+dy*s+dz*c + bend*0.04;
      // 腾空时四肢收拢（猫跳起收腿）
      if(abs(uAir)>0.5){
        p.y += (aPart>3.5?0.06:-0.06)*abs(uAir)*0.6;
        p.z += 0.07*abs(uAir);
      }
    }
    // 落地压缩：身体轻微下压
    if(aPart<1.5){ p.z -= 0.04*uLand*(1.0-clamp(p.z,0.0,0.35)/0.35); }
    // 整体俯仰（绕 x 轴，以 0.28m 高度为轴心）：冲刺前倾、腾空抬头/低头
    if(uTilt!=0.0){
      float ty=p.y-0.0, tz=p.z-0.28;
      float c=cos(uTilt), s=sin(uTilt);
      p.y=ty*c - tz*s;
      p.z=0.28 + ty*s + tz*c;
      // 俯仰时前腿/后腿也随身体（part 2/3 前腿，4/5 后腿）下沉/抬起，避免穿地
      if(aPart>1.5 && aPart<5.5){
        if(aPart<3.5) p.z -= sin(uTilt)*0.10;
        else p.z += sin(uTilt)*0.10;
      }
    }
    vec4 w=uModel*vec4(p,1.0); vWorld=w.xyz;
    vNormal=mat3(uModel)*aNormal; vColor=aColor; vUV=aUV; vUseTex=aUseTex;
    gl_Position=uProj*uView*w;
  }`;
  const FS=`#version 300 es
  precision highp float;
  in vec3 vNormal,vColor,vWorld; in vec2 vUV; in float vUseTex;
  uniform vec3 uSun,uEye; uniform sampler2D uTex,uFaceTex; uniform float uHasTex,uTexMix;
  out vec4 frag;
  void main(){
    vec3 N=normalize(vNormal),L=normalize(uSun);
    // 提高环境光，让白色猫保持白、彩色猫更鲜亮
    float diff=max(dot(N,L),0.0)*0.55+0.62;
    // 照片面片：直接显示透明抠图猫
    if(vUseTex>1.5){
      vec4 f=texture(uFaceTex,vUV);
      if(f.a<0.35)discard;
      frag=vec4(f.rgb*(0.78+0.30*diff),f.a);
      return;
    }
    vec3 base=vColor;
    if(vUseTex>0.5 && uHasTex>0.5){
      vec3 t=texture(uTex,vUV).rgb;
      float lum=dot(t,vec3(0.299,0.587,0.114));
      float mark=clamp(1.0-lum,0.0,1.0);
      base=mix(base,base*0.55+t*0.75,clamp(mark*1.3,0.0,1.0)*uTexMix);
    }
    vec3 V=normalize(uEye-vWorld);
    float rim=pow(1.0-max(dot(N,V),0.0),3.0)*0.16;
    vec3 col=base*diff+rim;
    col*=0.88+0.12*clamp(vWorld.z*2.0,0.0,1.0);
    frag=vec4(col,1.0);
  }`;

  var texturesData=null;

  class CatRenderer{
    constructor(canvas){
      this.canvas=canvas;
      const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:false,powerPreference:'high-performance'});
      if(!gl)throw new Error('WebGL2 not supported');
      this.gl=gl;
      const prog=(vs,fs)=>{const p=gl.createProgram();
        for(const [t,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
          const s=gl.createShader(t);gl.shaderSource(s,src);gl.compileShader(s);
          if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
          gl.attachShader(p,s)}gl.linkProgram(p);
        if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p};
      this.prog=prog(VS,FS);
      this.u={};
      ['uProj','uView','uModel','uSun','uEye','uTex','uFaceTex','uHasTex','uTexMix',
       'uTime','uGait','uMove','uUpright','uSprint','uAir','uLand','uTilt'].forEach(n=>this.u[n]=gl.getUniformLocation(this.prog,n));
      this.meshes=COATS.map((_,i)=>this.makeVAO(buildCat(i)));
      this.meshesUp=COATS.map((_,i)=>this.makeVAO(buildCat(i,true)));
      this.meshesDown=COATS.map((_,i)=>this.makeVAO(buildCat(i,false)));
      this.uprightMode={};
      this.textures=[];this.faceTextures=[];
      this.buildTextures();this.buildFaceTextures();
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    }
    buildTextures(){
      if(!texturesData||!texturesData.length)return;
      const gl=this.gl;
      for(let i=0;i<COATS.length;i++){
        const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
        const img=new Image();
        img.onload=()=>{gl.bindTexture(gl.TEXTURE_2D,t);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img)};
        img.src=texturesData[i%texturesData.length];
        this.textures.push(t);
      }
    }
    buildFaceTextures(){
      if(typeof global.CAT_FACES==='undefined'||!global.CAT_FACES||!global.CAT_FACES.length)return;
      const gl=this.gl;
      for(let i=0;i<COATS.length;i++){
        const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,0]));
        const img=new Image();
        img.onload=()=>{gl.bindTexture(gl.TEXTURE_2D,t);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img)};
        img.src=global.CAT_FACES[i%global.CAT_FACES.length];
        this.faceTextures.push(t);
      }
    }
    makeVAO(g){
      const gl=this.gl,vao=gl.createVertexArray();gl.bindVertexArray(vao);
      const buf=(data,loc,size)=>{const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);
        gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0)};
      buf(g.positions,0,3);buf(g.normals,1,3);buf(g.colors,2,3);
      buf(g.uvs,3,2);buf(g.useTex,4,1);buf(g.parts,5,1);
      const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,g.indices,gl.STATIC_DRAW);gl.bindVertexArray(null);
      return{vao,count:g.count};
    }
    resize(){const dpr=Math.min(devicePixelRatio||1,1.25);
      const w=Math.round(this.canvas.clientWidth*dpr),h=Math.round(this.canvas.clientHeight*dpr);
      if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h}}
    draw(o){
      const gl=this.gl;this.resize();
      gl.viewport(0,0,this.canvas.width,this.canvas.height);
      gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      if(o.visible===false)return;
      const coat=COATS[o.coat|0];
      // 形态：o.upright 显式指定；否则用每只猫默认
      const upMode=(o.upright===undefined||o.upright===null)?null:!!o.upright;
      const m=upMode===null?this.meshes[o.coat|0]:(upMode?this.meshesUp[o.coat|0]:this.meshesDown[o.coat|0]);
      const isUpright=upMode===null?!!coat.upright:upMode;
      const t=o.time==null?performance.now()/1000:o.time;
      const gait=o.gait||0;
      const spd=o.speed||0;
      const bob=Math.sin(gait*2)*0.010*Math.min(1,spd);
      const sc=coat.scale||1;
      // 朝向：模型 +Y 为前，需与相机 yaw（0=北/+Y, 顺时针）一致，故取负角
      const model=mat4TRS([o.position[0],o.position[1],o.position[2]+bob],
        -(o.yaw||0)*Math.PI/180,[sc,sc,sc]);
      gl.useProgram(this.prog);
      gl.uniformMatrix4fv(this.u.uProj,false,o.proj);
      gl.uniformMatrix4fv(this.u.uView,false,o.view);
      gl.uniformMatrix4fv(this.u.uModel,false,model);
      gl.uniform3fv(this.u.uSun,o.sun||[0.5,0.3,0.8]);
      gl.uniform3fv(this.u.uEye,o.eye||o.position);
      gl.uniform1f(this.u.uTime,t);
      gl.uniform1f(this.u.uGait,gait);
      gl.uniform1f(this.u.uMove,Math.min(1,spd*1.2));
      gl.uniform1f(this.u.uUpright,isUpright?1:0);
      gl.uniform1f(this.u.uSprint,o.sprint||0);
      gl.uniform1f(this.u.uAir,o.air||0);
      gl.uniform1f(this.u.uLand,o.land||0);
      gl.uniform1f(this.u.uTilt,o.tilt||0);
      const tex=this.textures[o.coat|0];
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex||null);
      gl.uniform1i(this.u.uTex,0);
      const ftex=this.faceTextures[o.coat|0];
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,ftex||null);
      gl.uniform1i(this.u.uFaceTex,1);
      gl.uniform1f(this.u.uHasTex,tex?1:0);
      // 白猫降低贴图混合，避免整体发灰；深色猫保持花纹
      var lumC=(coat.body[0]*0.299+coat.body[1]*0.587+coat.body[2]*0.114);
      var mixDefault=o.texMix!=null?o.texMix:(lumC>0.82?0.45:0.85);
      gl.uniform1f(this.u.uTexMix,mixDefault);
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES,m.count,gl.UNSIGNED_SHORT,0);
      gl.bindVertexArray(null);
    }
  }
  function setTextures(arr){texturesData=arr}
  global.Cat3D={CatRenderer,COATS,buildCat,setTextures};
})(window);
