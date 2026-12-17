/* ============ 华农猫模拟器 · GTA 式世界层：3D 可破坏物 / 碎片 / 无人机 ============ */
(function(global){
'use strict';
var T=global.THREE;
if(!T)return;
var state={
  scene:null, root:null, propRoot:null, fxRoot:null, droneRoot:null, platformRoot:null,
  templates:{}, frags:[], dusts:[], rings:[], drones:[], beams:[], ground:null, time:0, items:[], platforms:[]
};
var VC=new T.MeshStandardMaterial({vertexColors:true, roughness:0.82, metalness:0.05, flatShading:true});
var VC2=new T.MeshStandardMaterial({vertexColors:true, roughness:0.42, metalness:0.35, flatShading:true});
var EMISSIVE_CACHE={};
function emissive(hex){ return EMISSIVE_CACHE[hex]||(EMISSIVE_CACHE[hex]=new T.MeshStandardMaterial({color:hex, emissive:hex, emissiveIntensity:0.85, roughness:0.4, metalness:0.1})); }
function col(hex,lin){var c=new T.Color(hex); if(lin!==false)c.convertSRGBToLinear(); return c;}

/* ---------- geometry builder: each prop is one vertex-coloured mesh (1 draw call) ---------- */
function Builder(){this.p=[];this.n=[];this.c=[];}
Builder.prototype.add=function(geo,hex,m4){
  if(geo.index)geo=geo.toNonIndexed();
  if(m4)geo.applyMatrix4(m4);
  var pa=geo.attributes.position.array,na=geo.attributes.normal.array,c=col(hex);
  for(var i=0;i<pa.length;i+=3){
    this.p.push(pa[i],pa[i+1],pa[i+2]);this.n.push(na[i],na[i+1],na[i+2]);
    this.c.push(c.r,c.g,c.b);
  }
  geo.dispose();
};
Builder.prototype.mesh=function(mat){
  var g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
  g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
  g.computeBoundingSphere();
  var m=new T.Mesh(g,mat||VC);m.frustumCulled=true;return m;
};
function mat(x,y,z,rx,ry,rz,sx,sy,sz){var m=new T.Matrix4();var q=new T.Quaternion().setFromEuler(new T.Euler(rx||0,ry||0,rz||0));m.compose(new T.Vector3(x,y,z),q,new T.Vector3(sx||1,sy||1,sz||1));return m;}
function bBox(B,w,d,h,hex,x,y,z,rz){var m=mat(x||0,y||0,(z||0)+h/2,0,0,rz||0);B.add(new T.BoxGeometry(w,d,h),hex,m);}
function bCyl(B,rt,rb,h,hex,x,y,z,seg){var g=new T.CylinderGeometry(rt,rb,h,seg||9,1,false);g.rotateX(Math.PI/2);var m=mat(x||0,y||0,(z||0)+h/2);B.add(g,hex,m);}
function bSph(B,r,hex,x,y,z,sx,sy,sz){var m=mat(x||0,y||0,z||0,0,0,0,sx||1,sy||1,sz||1);B.add(new T.SphereGeometry(r,8,6),hex,m);}
function bRod(B,a,b,r,hex,seg){var d=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]);var len=d.length();if(len<1e-5)return;var q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());var m=new T.Matrix4().compose(new T.Vector3((a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2),q,new T.Vector3(1,1,1));B.add(new T.CylinderGeometry(r,r,len,seg||6,1,false),hex,m);}
function bTorus(B,R,r,hex,x,y,z,rotX,rotY,rotZ){var g=new T.TorusGeometry(R,r,6,14);var m=mat(x||0,y||0,z||0,rotX||0,rotY||0,rotZ||0);B.add(g,hex,m);}

/* ---------- prop models (all sizes in metres, forward = +Y) ---------- */
function buildProp(kind){
  var B=new Builder();
  if(kind==='垃圾袋'){
    bCyl(B,.16,.24,.34,0x202924,0,0,0,10); bSph(B,.25,0x1e2b23,0.10,0.02,.42,1,.9,.9); bSph(B,.19,0x243a2d,-.15,-.04,.42,.9,1,.9);
    bBox(B,.32,.22,.05,0x263428,0,0,.58); bCyl(B,.06,.09,.12,0x293d2f,0,0,.56,7);
  }else if(kind==='纸箱'){
    bBox(B,.5,.4,.36,0x9a7447,0,0,0); bBox(B,.52,.02,.2,0xb18a5c,-.12,0,.46,0); bBox(B,.52,.02,.2,0xa57d4e,.13,0,.45,0);
    bBox(B,.02,.41,.37,0xc3a271,0,-.2,.0); bBox(B,.36,.2,.02,0xd8bb8b,0,0,.36);
  }else if(kind==='奶茶杯'){
    bCyl(B,.075,.055,.24,0xf0e3c8,0,0,0,12); bCyl(B,.078,.078,.02,0xd9c6a8,0,0,.22,12); bCyl(B,.012,.012,.16,0xd95454,.015,.02,.32,6);
    bCyl(B,.08,.08,.015,0x9a6a42,0,0,.24,12);
  }else if(kind==='枯树枝'){
    bRod(B,[-.35,-.06,.04],[.32,.06,.08],.028,0x6a4a2e); bRod(B,[-.1,0,.05],[.1,.23,.28],.018,0x795535); bRod(B,[.05,-.03,.06],[.25,-.28,.16],.016,0x5d4129);
  }else if(kind==='旧报纸'){
    bBox(B,.42,.3,.025,0xe8e3d2,0,0,0); bBox(B,.42,.3,.02,0xd9d3c1,0,0,.03,.12);
    for(var i=0;i<4;i++)bBox(B,.3,.018,.008,0x716c62,0,-.09+i*.055,.046);
    bCyl(B,.055,.06,.26,0xd8d0ba,.28,.12,.02,8); bCyl(B,.06,.06,.02,0xbcb49e,.28,.12,.27,8);
  }else if(kind==='塑料瓶'){
    bCyl(B,.07,.09,.24,0x8fd3e8,0,0,0,10); bCyl(B,.04,.07,.08,0xa7def0,0,0,.23,10); bCyl(B,.038,.038,.04,0xe7e7e4,0,0,.30,8);
    bCyl(B,.086,.086,.08,0x58b7dc,0,0,.08,10);
  }else if(kind==='落叶堆'){
    for(var j=0;j<9;j++){var a=j*1.9;bSph(B,.09,j%3===0?0xb96624:(j%3===1?0x8d4a1a:0xd79a3a),Math.cos(a)*.28,Math.sin(a)*.28,.045+(j%3)*.03,1.2,.85,.35)}
    bCyl(B,.3,.3,.03,0x5c3d22,0,0,0,10);
  }else if(kind==='花盆'){
    bCyl(B,.26,.19,.36,0xb64b36,0,0,0,12); bCyl(B,.28,.28,.06,0x8e3728,0,0,.33,12); bCyl(B,.28,.28,.03,0x4b3324,0,0,.38,12);
    bRod(B,[0,0,.4],[0,0,.72],.03,0x3d6f3b); bSph(B,.2,0x2f7f42,0,0,.7,1,1,.8); bSph(B,.14,0x3c954f,.15,.06,.62,.8,.8,.8); bSph(B,.13,0x2e6d3c,-.16,-.02,.62,.8,.8,.8);
  }else if(kind==='路灯'){
    bCyl(B,.23,.29,.14,0x2c323a,0,0,0,10); bCyl(B,.06,.075,2.05,0x3f4752,0,0,.12,8);
    bRod(B,[0,0,2.15],[.38,0,2.34],.03,0x3f4752); bBox(B,.34,.18,.08,0x2d333b,.45,0,2.31); bBox(B,.2,.13,.05,0xffe4a1,.48,0,2.28);
    bBox(B,.05,.05,.35,0x505a66,0,0,.6);
  }else if(kind==='共享单车'){
    // wheels: plane YZ (axle X), centre at z=R
    bTorus(B,.3,.035,0x171a1d,0,.42,.32,0,Math.PI/2,0);
    bTorus(B,.3,.035,0x171a1d,0,-.42,.32,0,Math.PI/2,0);
    bRod(B,[0,0.05,.32],[0,.28,.78],.028,0xdba51a); // seat tube
    bRod(B,[0,.28,.78],[0,.36,.3],.035,0xdba51a); // down tube
    bRod(B,[0,-.35,.34],[0,.32,.94],.024,0xf0c443); // top tube-ish
    bRod(B,[0,-.42,.32],[0,-.34,.82],.032,0xe3b02c); // fork
    bRod(B,[0,.42,.32],[0,.34,.86],.03,0xcf9a23); // seat post
    bBox(B,.16,.34,.06,0x23262a,0,.34,.9); bBox(B,.54,.035,.035,0x2e3338,0,.38,1.08); // handlebar
    bBox(B,.4,.035,.035,0x2f3338,0,.38,1.04,1.2);
  }else if(kind==='共享电动车'){
    // 青蓝色共享电单车：粗轮胎、踏板、电池仓、坐垫、车篮和车灯
    var SE=0x1fb5c8, SE2=0x0d7280, SDS=0x14181c, SW=0x0c0e11, SH=0x8c969e;
    var eWheel=function(wy){
      bTorus(B,.235,.058,SW,0,wy,.235,0,Math.PI/2,0);
      bRod(B,[-.065,wy,.235],[.065,wy,.235],.045,SH,8);
      for(var wa=0;wa<4;wa++){
        var a=wa*Math.PI/4;
        bRod(B,[0,wy+Math.sin(a)*.215,.235+Math.cos(a)*.215],[0,wy-Math.sin(a)*.215,.235-Math.cos(a)*.215],.009,SH,5);
      }
    };
    eWheel(.55); eWheel(-.55);
    bBox(B,.27,.66,.06,SE2,0,-.03,.15);                  // 踏板
    bBox(B,.29,.42,.26,SE,0,-.34,.36);                   // 电池仓
    bBox(B,.17,.22,.05,0xdcf7f8,0,-.34,.61);             // 电池顶标
    bBox(B,.21,.26,.30,SE2,0,.36,.22);                   // 前挡风板
    bBox(B,.16,.17,.12,0xf4fbfb,0,.40,.42);              // 扫码牌
    bBox(B,.16,.30,.035,SW,0,-.55,.42);                  // 后挡泥板
    bBox(B,.14,.22,.035,SW,0,.55,.43);                   // 前挡泥板
    bRod(B,[0,-.30,.25],[0,-.27,.62],.035,SDS);          // 座管
    bBox(B,.28,.46,.075,SDS,0,-.24,.62);                 // 坐垫
    bRod(B,[0,.45,.74],[0,.55,.42],.035,SE);             // 把立
    bRod(B,[0,.55,.42],[0,.55,.235],.038,SE);            // 前叉
    bRod(B,[0,.44,.74],[0,.44,.97],.03,0x1a2a2e);        // 车把立管
    bBox(B,.56,.035,.035,0x20262a,0,.44,.98);            // 车把
    bBox(B,.05,.09,.07,0x0e1114,-.29,.44,.98);
    bBox(B,.05,.09,.07,0x0e1114,.29,.44,.98);
    bBox(B,.14,.075,.08,0xffe6a6,0,.60,.85);             // 车灯
    bBox(B,.12,.03,.06,0xff5c5c,0,-.61,.55);             // 尾灯
    bBox(B,.28,.20,.20,SE2,0,.35,.59);                   // 车篮
    bBox(B,.21,.14,.02,0xf4fbfb,0,.35,.79);              // 车篮牌
  }else if(kind==='路牌'){
    bCyl(B,.055,.065,1.55,0x8f99a5,0,0,0,8); bBox(B,.72,.04,.34,0x267253,0,0,1.35); bBox(B,.6,.012,.08,0xe6efe8,0,0,1.56);
    bBox(B,.46,.012,.06,0xd6e2da,0,0,1.43);
  }else if(kind==='长椅'){
    for(var s=-.68;s<=.68;s+=1.36){bBox(B,.08,.08,.48,0x343a42,s,.15,0);bBox(B,.08,.08,.48,0x343a42,s,-.15,0);}
    bBox(B,1.6,.48,.08,0x9d6d3e,0,0,.48); bBox(B,1.6,.08,.4,0x936337,0,-.22,.72); bBox(B,1.6,.06,.06,0xb9814e,0,0,.88);
    for(var t=-.6;t<=.6;t+=.28)bBox(B,.035,.48,.025,0x876036,t,0,.56);
  }else if(kind==='垃圾桶'){
    bCyl(B,.29,.25,.62,0x2f6443,0,0,0,12); bCyl(B,.32,.32,.08,0x274f36,0,0,.6,12); bCyl(B,.33,.32,.04,0x3b7a54,0,0,.68,12);
    bBox(B,.38,.02,.25,0xe7e7e2,0,0,.3); bBox(B,.12,.012,.12,0x2e6c47,0,0,.43);
  }else if(kind==='指示牌'){
    bCyl(B,.045,.06,1.75,0x808a96,0,0,0,8); bBox(B,.8,.04,.5,0x2d5c92,0,0,1.4); bBox(B,.52,.012,.08,0xe5eef7,0,0,1.6);
    bBox(B,.64,.012,.05,0xc9d8e8,0,0,1.47); bBox(B,.38,.012,.05,0xc9d8e8,0,0,1.35);
  }else if(kind==='校训石'){
    // 华农校园里那种刻字景观石：灰色石体 + 红色刻字牌。
    bSph(B,.62,0x8d8b84,0,0,.36,1.25,.72,.86); bSph(B,.34,0x9c9a92,.34,.12,.62,.8,.7,.55);
    bBox(B,.72,.06,.28,0x23201c,0,-.42,.46); bBox(B,.6,.012,.09,0xb6382c,0,-.47,.5);
    bBox(B,.44,.012,.06,0xb6382c,0,-.47,.36);
  }else if(kind==='校门石狮'){
    // 牌坊前的石狮子（简化版）：底座 + 蹲坐狮身 + 头。
    bBox(B,.62,.5,.22,0x8e8b83,0,0,0); bBox(B,.5,.4,.1,0x9a978e,0,0,.2);
    bSph(B,.27,0xa6a39a,0,.02,.46,1,.95,1.25);
    bSph(B,.22,0xb0ada3,0,.12,.88,1,1,1);
    bSph(B,.1,0xb6b3a9,.14,.06,1.06,.8,.8,1); bSph(B,.1,0xb6b3a9,-.14,.06,1.06,.8,.8,1);
    bBox(B,.34,.1,.3,0xa09d94,0,-.2,.32);
  }else if(kind==='华农路标'){
    // 华农校道路口那种白底绿字指示牌。
    bCyl(B,.05,.065,2.1,0x8f99a5,0,0,0,8);
    bBox(B,.94,.05,.3,0xf2f4ee,0,0,1.72); bBox(B,.82,.012,.06,0x1c6b45,0,-.03,1.82);
    bBox(B,.6,.012,.06,0x1c6b45,0,-.03,1.7); bBox(B,.4,.012,.06,0x1c6b45,0,-.03,1.58);
    bBox(B,.94,.05,.24,0xf2f4ee,0,.28,1.36); bBox(B,.6,.012,.05,0x1c6b45,0,.25,1.4);
  }
  if(!B.p.length){bBox(B,.4,.3,.35,0x888888,0,0,0);}
  return B.mesh();
}
var PROP_H={'垃圾袋':.65,'纸箱':.5,'奶茶杯':.34,'枯树枝':.25,'旧报纸':.18,'塑料瓶':.36,'落叶堆':.18,'花盆':.85,'路灯':2.45,'共享单车':1.1,'共享电动车':1.12,'路牌':1.75,'长椅':.95,'垃圾桶':.74,'指示牌':1.92,'校训石':1.25,'校门石狮':1.35,'华农路标':2.15};
var PROP_COL={'垃圾袋':[0x223328,0x2f4a35,0x8e8f82],'纸箱':[0x9a7447,0xc3a271,0x6d522f],'奶茶杯':[0xf0e3c8,0xd95454,0x9a6a42],'枯树枝':[0x6a4a2e,0x5d4129,0x795535],'旧报纸':[0xe8e3d2,0xbcb49e,0x716c62],'塑料瓶':[0x8fd3e8,0x58b7dc,0xe7e7e4],'落叶堆':[0xb96624,0xd79a3a,0x5c3d22],'花盆':[0xb64b36,0x3c954f,0x4b3324],'路灯':[0x3f4752,0xffe4a1,0x2c323a],'共享单车':[0xdba51a,0x171a1d,0x23262a],'共享电动车':[0x1fb5c8,0x0d7280,0xf4fbfb],'路牌':[0x267253,0xe6efe8,0x8f99a5],'长椅':[0x9d6d3e,0x343a42,0xb9814e],'垃圾桶':[0x2f6443,0x3a7a52,0xe7e7e2],'指示牌':[0x2d5c92,0xe5eef7,0x808a96],'校训石':[0x8d8b84,0xb6382c,0x23201c],'校门石狮':[0xa6a39a,0x8e8b83,0xb6b3a9],'华农路标':[0xf2f4ee,0x1c6b45,0x8f99a5]};

/* ---------- platforms ---------- */
function buildPlatform(kind){
  var B=new Builder();
  if(kind==='花坛'){
    bCyl(B,1.0,1.08,.46,0x8c7f6e,0,0,0,16); bCyl(B,.9,.94,.04,0x4b382b,0,0,.42,16);
    for(var i=0;i<7;i++){var a=i/7*6.283;bSph(B,.22,i%2?0x3c8a4f:0x2d7240,Math.cos(a)*.62,Math.sin(a)*.62,.55,.85,.85,.55);}
    bSph(B,.2,0xf2bd46,-.3,-.35,.6,.6,.6,.5);
  }else if(kind==='矮墙'){
    for(var x=-.55;x<=.55;x+=.55)bBox(B,.55,.28,.8,0x9a9488,x,0,0); bBox(B,1.2,.34,.09,0x756f63,0,0,.72);
  }else if(kind==='台阶'){
    bBox(B,2.3,1.25,.22,0x9b9993,0,0,0); bBox(B,1.8,1.0,.22,0x8f8e88,0,.12,.22); bBox(B,1.2,.72,.22,0x83827c,0,.3,.44);
  }else if(kind==='长椅'){
    for(var s=-.68;s<=.68;s+=1.36){bBox(B,.08,.08,.48,0x343a42,s,.15,0);bBox(B,.08,.08,.48,0x343a42,s,-.15,0);}
    bBox(B,1.6,.48,.08,0x9d6d3e,0,0,.48); bBox(B,1.6,.08,.32,0x936337,0,-.22,.72);
  }else if(kind==='木箱'){
    bBox(B,.82,.82,.68,0x946b3d,0,0,0); for(var e=0;e<3;e++){bBox(B,.72,.02,.08,0xb1854f,0,-.42,.14+e*.2);bBox(B,.02,.72,.08,0xb1854f,-.42,0,.14+e*.2)}
  }else if(kind==='树桩'){
    bCyl(B,.62,.69,.5,0x705033,0,0,0,12); bCyl(B,.56,.56,.03,0xa47d4b,0,0,.49,12); bCyl(B,.08,.1,.06,0x8d6b42,.2,.1,.51,6);
  }
  return B.mesh();
}
var PLAT_R0={'花坛':1.15,'矮墙':1.1,'台阶':1.2,'长椅':1.0,'木箱':.72,'树桩':.7};
var PLAT_H0={'花坛':.55,'矮墙':.8,'台阶':.66,'长椅':.6,'木箱':.68,'树桩':.5};

/* ---------- init & templates ---------- */
function init(renderer,opts){
  if(state.scene)return;
  state.scene=renderer.scene;
  state.ground=opts&&opts.ground||function(){return 0};
  state.root=new T.Group();state.scene.add(state.root);
  state.propRoot=new T.Group();state.platformRoot=new T.Group();state.fxRoot=new T.Group();state.droneRoot=new T.Group();
  state.root.add(state.propRoot);state.root.add(state.platformRoot);state.root.add(state.fxRoot);state.root.add(state.droneRoot);
  Object.keys(PROP_H).forEach(function(k){state.templates[k]=buildProp(k)});
}
function propFor(kind){
  var t=state.templates[kind]; if(!t)return null;
  var m=t.clone(); m.visible=true; m.rotation.z=Math.random()*Math.PI*2; return m;
}
function syncItems(items){
  if(!state.scene)return;
  state.items=items;
  for(var i=0;i<items.length;i++){
    var it=items[i];
    if(!it._prop||it._propKind!==it.kind){
      if(it._prop&&it._prop.parent)it._prop.parent.remove(it._prop);
      it._prop=propFor(it.kind); it._propKind=it.kind;
      if(it._prop)state.propRoot.add(it._prop);
    }
    var p=it._prop; if(!p)continue;
    p.position.set(it.x,it.y,it.z);
    if(it.yaw!==undefined)p.rotation.z=-it.yaw*Math.PI/180;
    p.visible=!it.broken&&!it.hidden;
  }
}
function syncPlatforms(platforms){
  if(!state.scene)return;
  state.platforms=platforms;
  // 简单同步：对象 id 保存在平台对象上，平台重建时清空重建
  var need=platforms.some(function(p){return !p._mesh||p._meshKind!==p.kind});
  if(!need)return;
  while(state.platformRoot.children.length)state.platformRoot.remove(state.platformRoot.children[0]);
  platforms.forEach(function(p){
    var m=buildPlatform(p.kind);
    var r0=PLAT_R0[p.kind]||1,h0=PLAT_H0[p.kind]||.6;
    m.scale.set((p.r||r0)/r0,(p.r||r0)/r0,(p.h||h0)/h0);
    m.position.set(p.x,p.y,p.z);state.platformRoot.add(m);p._mesh=m;p._meshKind=p.kind;
  });
}
function syncDrones(list,time){
  if(!state.scene)return;
  state.drones=list;
  while(state.droneRoot.children.length<list.length){
    var d=buildDrone();state.droneRoot.add(d);
  }
  for(var i=0;i<state.droneRoot.children.length;i++){
    var mesh=state.droneRoot.children[i],s=list[i];
    if(!s||!s.active){mesh.visible=false;continue}
    mesh.visible=true;mesh.position.set(s.x,s.y,s.z+(s.bob||0));
    mesh.rotation.z=s.yaw||0;
    mesh.userData.rotors.forEach(function(r){r.rotation.z=(time||0)*(s.rotSpeed||40)+r.userData.off});
    var on=Math.floor((time||0)*4)%2===0;
    mesh.userData.beaconA.material=on?emissive(0xff3030):emissive(0x1d1d1d);
    mesh.userData.beaconB.material=on?emissive(0x1d1d1d):emissive(0x2d6cff);
  }
}
function buildDrone(){
  var g=new T.Group();
  var B=new Builder();
  bBox(B,.44,.3,.11,0x242c38,0,0,0); bBox(B,.16,.22,.06,0x121820,0,0,.11);
  bCyl(B,.09,.11,.06,0x303b4a,0,0,-.06,8);
  for(var sx=-1;sx<=1;sx+=2)for(var sy=-1;sy<=1;sy+=2){
    bRod(B,[sx*.12,sy*.08,.09],[sx*.32,sy*.22,.09],.022,0x3d4857);
    bBox(B,.26,.03,.02,0x171d26,sx*.32,sy*.22,.13);
  }
  var body=B.mesh(VC2);g.add(body);
  g.userData.rotors=[];
  for(var ax=-1;ax<=1;ax+=2)for(var ay=-1;ay<=1;ay+=2){
    var rg=new T.Group();rg.position.set(ax*.32,ay*.22,.16);var rb=new Builder();
    bBox(rb,.28,.025,.012,0x11161d,0,0,0);bBox(rb,.025,.28,.012,0x11161d,0,0,0);
    rg.add(rb.mesh(VC2));rg.userData.off=Math.random()*6.3;g.add(rg);g.userData.rotors.push(rg);
  }
  function beacon(x,color){var m=new T.Mesh(new T.SphereGeometry(.035,7,5),emissive(color));m.position.set(x,0,.14);g.add(m);return m;}
  g.userData.beaconA=beacon(-.16,0xff3030);g.userData.beaconB=beacon(.16,0x2d6cff);
  g.userData.body=body;
  return g;
}
function beam(from,to){
  if(!state.scene)return;
  var g=new T.BufferGeometry().setFromPoints([new T.Vector3(from[0],from[1],from[2]),new T.Vector3(to[0],to[1],to[2])]);
  var m=new T.Line(g,new T.LineBasicMaterial({color:0xfff2a6}));state.fxRoot.add(m);state.beams.push({m:m,life:.16});
}
function fragmentBurst(it){
  var cols=PROP_COL[it.kind]||[0x888888,0x555555],p=it.z+.42;
  var big=!!it.exclusive;
  var n=big?26:18;
  for(var k=0;k<n;k++){
    var s=big?(0.08+Math.random()*.20):(0.06+Math.random()*.13);
    var geo=new T.BoxGeometry(s,s*(0.6+Math.random()*0.7),s*(0.5+Math.random()*0.6));
    var m=new T.Mesh(geo,new T.MeshStandardMaterial({color:cols[k%cols.length],roughness:.85,flatShading:true}));
    var a=Math.random()*6.283, sp=big?2.0+Math.random()*4.2:1.6+Math.random()*3.2;
    m.position.set(it.x+Math.cos(a)*.25,it.y+Math.sin(a)*.25,p+(Math.random()-.5)*.55);
    m.rotation.set(Math.random()*6,Math.random()*6,Math.random()*6);
    state.fxRoot.add(m);
    state.frags.push({m:m,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp,vz:1.5+Math.random()*(big?4.6:3.6),
      rx:(Math.random()-.5)*11,ry:(Math.random()-.5)*11,life:2.0+Math.random()*0.7,base:it.z,big:big});
  }
  // 灰尘烟团：轻、飘、会膨胀变淡。
  for(var d=0;d<(big?9:6);d++){
    var dm=new T.Mesh(new T.SphereGeometry(.16+Math.random()*.12,6,5),
      new T.MeshBasicMaterial({color:0xcfc4ae,transparent:true,opacity:.34,depthWrite:false}));
    dm.position.set(it.x+(Math.random()-.5)*.5,it.y+(Math.random()-.5)*.5,p+(Math.random()-.5)*.3);
    state.fxRoot.add(dm);
    state.dusts.push({m:dm,life:.55+Math.random()*.35,max:.9,
      vx:(Math.random()-.5)*1.5,vy:(Math.random()-.5)*1.5,vz:.5+Math.random()*.9,grow:1.6+Math.random()*1.4});
  }
  // 冲击环：地面上一圈快速扩散的环。
  var ring=new T.Mesh(new T.RingGeometry(.18,.26,20),
    new T.MeshBasicMaterial({color:0xf1e5cb,transparent:true,opacity:.55,side:T.DoubleSide,depthWrite:false}));
  ring.rotation.x=-Math.PI/2; ring.position.set(it.x,it.y,it.z+.06);
  state.fxRoot.add(ring);
  state.rings.push({m:ring,life:.34,max:.34,scale:big?9:6});
}
function breakItem(it){
  if(!it)return;
  if(it._prop)it._prop.visible=false;
  fragmentBurst(it);
}
function update(dt,time){
  state.time=time||0;
  // fragments
  for(var i=state.frags.length-1;i>=0;i--){
    var f=state.frags[i];f.life-=dt;
    f.vz-=9.8*dt;f.m.position.x+=f.vx*dt;f.m.position.y+=f.vy*dt;f.m.position.z+=f.vz*dt;
    f.m.rotation.x+=f.rx*dt;f.m.rotation.y+=f.ry*dt;
    var gz=state.ground(f.m.position.x,f.m.position.y);
    if(f.m.position.z<gz+.06){f.m.position.z=gz+.06;f.vz=Math.abs(f.vz)*.28;f.vx*=.7;f.vy*=.7;f.rx*=.5;f.ry*=.5;}
    if(f.life<=0){state.fxRoot.remove(f.m);f.m.geometry.dispose();f.m.material.dispose();state.frags.splice(i,1);}
  }
  // dust
  for(var di=state.dusts.length-1;di>=0;di--){
    var du=state.dusts[di];du.life-=dt;
    du.m.position.x+=du.vx*dt;du.m.position.y+=du.vy*dt;du.m.position.z+=du.vz*dt;
    du.vz*=(1-dt*1.4);du.vx*=(1-dt*1.2);du.vy*=(1-dt*1.2);
    var gs=1+du.grow*(1-du.life/du.max);
    du.m.scale.setScalar(gs);
    du.m.material.opacity=.34*Math.max(0,du.life/du.max);
    if(du.life<=0){state.fxRoot.remove(du.m);du.m.geometry.dispose();du.m.material.dispose();state.dusts.splice(di,1);}
  }
  // rings
  for(var ri=state.rings.length-1;ri>=0;ri--){
    var rg=state.rings[ri];rg.life-=dt;
    var k=1-rg.life/rg.max;
    rg.m.scale.setScalar(1+k*rg.scale);
    rg.m.material.opacity=.55*(1-k);
    if(rg.life<=0){state.fxRoot.remove(rg.m);rg.m.geometry.dispose();rg.m.material.dispose();state.rings.splice(ri,1);}
  }
  for(var b=state.beams.length-1;b>=0;b--){var bm=state.beams[b];bm.life-=dt;if(bm.life<=0){state.fxRoot.remove(bm.m);bm.m.geometry.dispose();bm.m.material.dispose();state.beams.splice(b,1)}}
}
function setDrones(list){syncDrones(list,state.time)}
function debugDrones(){return state.droneRoot.children.map(function(m){return{visible:m.visible,x:m.position.x,y:m.position.y,z:m.position.z,kids:m.children.length,rotors:m.userData.rotors&&m.userData.rotors.length}})}
global.CatChaos={init:init,syncItems:syncItems,syncPlatforms:syncPlatforms,syncDrones:syncDrones,breakItem:breakItem,update:update,beam:beam,propHeights:PROP_H,debugDrones:debugDrones};
})(window);
