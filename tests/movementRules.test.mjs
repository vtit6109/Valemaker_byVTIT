import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { createMovementRules, movementForWorld, FARMER_BODY, TRACTOR_BODY, followGround, edgeOverlap } from '../src/game/movementRules.ts';
import { findWorkPath } from '../src/game/workQueue.ts';
import { TerrainData } from '../src/world/terrain/TerrainData.js';

function world(overrides = {}, body = FARMER_BODY) {
  const q = { groundY: () => 0, water: () => null, allowed: () => true, hole: () => false, isBlocked: () => false, ...overrides };
  return { q, rules: createMovementRules(q, body) };
}

test('T-023: dốc 5°/25°/35°/45°, xuống tối đa +10%, không phụ thuộc delta frame', () => {
  for (const [degrees, expected] of [[5, 1], [25, .67], [35, .45], [45, 0]]) {
    const { rules } = world({ groundY: x => x * Math.tan(degrees * Math.PI / 180) });
    for (const delta of [.001, .05, .2]) assert.ok(Math.abs(rules.transition(0, 0, delta, 0) - expected) < 1e-6);
    assert.ok(rules.slope(0, 0, -1, 0) <= 1.1);
  }
});
test('T-023 sửa 1: dốc 45°/48° xoay 45° không lách lên bằng X/Z, cả người và xe', () => {
  for (const body of [FARMER_BODY, TRACTOR_BODY]) for (const degrees of [45, 48]) {
    for (const sign of [-1, 1]) for (const delta of [.001, .05, .2]) {
      const { rules } = world({ groundY: (x, z) => (x + sign * z) * Math.SQRT1_2 * Math.tan(degrees * Math.PI / 180) }, body);
      const p = { x: 0, y: 0, z: 0 };
      assert.equal(rules.slope(0, 0, 1, sign), 0);
      assert.equal(rules.slope(0, 0, 1, 0), 0);
      assert.equal(rules.slope(0, 0, 0, sign), 0);
      for (let i = 0; i < 30; i++) rules.move(p, delta, sign * delta);
      assert.deepEqual(p, { x: 0, y: 0, z: 0 });
      // Vẫn được đi ngang theo đường đồng mức hoặc xuống dốc.
      rules.move(p, -.1, sign * .1); assert.ok(p.x < 0 && sign * p.z > 0);
      assert.ok(rules.slope(0, 0, -1, -sign) > 1);
    }
  }
});
test('T-023 sửa 1: trượt chỉ một trục, quãng đi nhân hệ số dốc của trục thực đi', () => {
  const { rules } = world({ groundY: (x, z) => z * Math.tan(25 * Math.PI / 180), isBlocked: x => x > .300001 });
  const p = { x: 0, y: 0, z: 0 };
  assert.ok(Math.abs(rules.move(p, .1, .1) - .67) < 1e-6);
  assert.equal(p.x, 0); assert.ok(Math.abs(p.z - .067) < 1e-6);
});
test('T-023 sửa 1: vách đất liên tục hạ 3 m trên 1 m bị chặn từ quãng nhìn trước', () => {
  for (const body of [FARMER_BODY, TRACTOR_BODY]) {
    const { rules } = world({ groundY: x => -3 * Math.max(0, Math.min(1, x)) }, body);
    assert.equal(rules.slope(0, 0, 1, 0), 0);
    assert.equal(rules.transition(0, 0, .01, 0), 0);
    assert.equal(rules.segment(0, 0, 1, 0), false);
    const p = { x: 0, y: 0, z: 0 }; rules.move(p, 1, 0); assert.equal(p.x, 0);
  }
});
test('T-023: người lội 0,5/0,9 m, chặn 1,5 m; xe tối đa 0,5 m; cầu trên nước vẫn qua', () => {
  for (const [body, depth, allowed] of [[FARMER_BODY,.5,true], [FARMER_BODY,.9,true], [FARMER_BODY,1.5,false],
    [TRACTOR_BODY,.5,true], [TRACTOR_BODY,.51,false], [TRACTOR_BODY,1.5,false]]) {
    const { rules } = world({ water: () => depth }, body);
    assert.equal(rules.stand(0, 0), allowed); assert.equal(!!rules.transition(0, 0, .1, 0), allowed);
  }
  assert.equal(world({ water: () => 1.5, groundY: () => 1.6, deck: () => true }).rules.stand(0,0), true);
});
test('T-023: vách xuống 0,5/1,2 m được rơi, 2 m chặn; bậc lên 0,5 m được, 0,7 m chặn', () => {
  for (const [height, allowed] of [[-.5,true],[-1.2,true],[-2,false],[.5,true],[.7,false]]) {
    const { rules } = world({ groundY: x => x >= 0 ? height : 0 });
    assert.equal(!!rules.transition(-.01, 0, .01, 0), allowed);
  }
});
test('T-023: trọng lực và nâng bậc mượt, 30/60/144 FPS, không gán thẳng cao độ', () => {
  for (const fps of [30,60,144]) {
    const state = { y: .5, vy: 0 }; followGround(state, 0, 1/fps);
    assert.ok(state.y > 0 && state.y < .5);
    for (let i=0; i<fps; i++) followGround(state, 0, 1/fps);
    assert.equal(state.y, 0); assert.equal(state.vy, 0);
    followGround(state, .5, 1/fps); assert.ok(state.y > 0 && state.y < .5);
    for (let i=0; i<fps/10; i++) followGround(state, .5, 1/fps);
    assert.ok(state.y > .475 && state.y <= .5);
  }
});
test('T-023: bán kính người/footprint xe, trượt tường và không xuyên khi dt lớn', () => {
  for (const body of [FARMER_BODY, TRACTOR_BODY]) {
    const { rules } = world({ isBlocked: x => x >= 1 && x < 2 }, body);
    const p = { x: .5, y: 0, z: 0 }; rules.move(p, 3, 1);
    assert.ok(p.x <= 1-body.radius+1e-6); assert.ok(p.z > .5);
    assert.equal(rules.stand(1-body.radius+.001, 0), false);
  }
});
test('T-023: đang kẹt chỉ tiến ra mép gần, không đi sâu hoặc đi ngang trong footprint', () => {
  const { rules } = world({ isBlocked: (x,z) => x >= 0 && x <= 4 && Math.abs(z) <= 3 });
  const p = { x: 1, y: 0, z: 0 };
  rules.move(p, .1, 0); assert.equal(p.x, 1);
  rules.move(p, 0, .1); assert.equal(p.z, 0);
  rules.move(p, -.1, 0); assert.ok(p.x < 1);
  for (let i=0;i<20;i++) rules.move(p, -.1, 0);
  assert.ok(p.x < -.3); assert.equal(rules.stand(p.x,p.z),true);
});
test('T-023: trượt vẫn giữ vùng khóa, biên bản đồ, nước và lỗ; cache đọc lại world mới', () => {
  for (const forbidden of ['zone','water','hole']) {
    const q = { isBlocked: x => x > .5,
      allowed: (x,z) => forbidden !== 'zone' || z <= .5,
      water: (x,z) => forbidden === 'water' && z > .5 ? 2 : null,
      hole: (x,z) => forbidden === 'hole' && z > .5 };
    const {rules} = world(q); const p={x:0,y:0,z:0}; rules.move(p,1,1);
    assert.ok(p.x <= .2+1e-6); assert.ok(p.z <= .2+1e-6);
  }
  const {rules,q} = world(); assert.equal(rules.stand(0,0),true);
  q.water = () => 2; assert.equal(rules.stand(0,0),false);
  q.water = () => null; q.isBlocked = () => true; assert.equal(rules.stand(0,0),false);
  const td={ X0:0,Y0:0,NX:5,NY:5,MIN_H:-4,zoneAt:()=>0,isHole:()=>false };
  const r=movementForWorld(td,{groundY:()=>0,isBlocked:()=>false},{surfaceAt:()=>null},{unlock:0});
  assert.equal(r.stand(.2,2),false); assert.equal(r.stand(3.8,2),false); assert.equal(r.stand(2,2),true);
});
test('T-023: cache hữu hạn giảm mẫu lặp, move tối đa 12 substep kể cả delta rất lớn', () => {
  let calls=0; const {rules}=world({groundY:()=>{calls++;return 0;}});
  const p={x:0,y:0,z:0}; rules.move(p,10000,10000);
  assert.ok(Math.hypot(p.x,p.z)<=2.4+1e-6); assert.ok(calls<200, `groundY=${calls}`);
});

// Adapter Walkables chạy với dữ liệu GLB thật, chỉ thay phần transform Babylon.
const url=new URL('../src/world/Walkables.js?T023',import.meta.url).href;
const hook=registerHooks({resolve(specifier,context,next){
  if(context.parentURL===url && specifier==='../engine/babylon.ts') return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(`
    class Vector3 { constructor(x=0,y=0,z=0){this.set(x,y,z);} set(x,y,z){this.x=x;this.y=y;this.z=z;return this;}
      static TransformCoordinatesToRef(p,m,out){const r=m.apply(p.x,p.y,p.z);out.set(r.x,r.y,r.z);}}
    export const B={Vector3};`)};
  return next(specifier,context);
}});
let createWalkables;
try { ({createWalkables}=await import(url)); } finally { hook.deregister(); }
const mapData=JSON.parse(readFileSync(new URL('../public/assets/data/map_v2_data.json',import.meta.url)));
function bridgeFixture(realTerrain=false) {
  const b=readFileSync(new URL('../public/assets/models/bridge.glb',import.meta.url)), jsonLength=b.readUInt32LE(12);
  const gltf=JSON.parse(b.subarray(20,20+jsonLength)), binStart=28+jsonLength;
  const node=gltf.nodes.find(n=>n.name==='Bridge_Walk'), prim=gltf.meshes[node.mesh].primitives[0];
  function accessor(index) {
    const a=gltf.accessors[index], v=gltf.bufferViews[a.bufferView], count=a.count*(a.type==='VEC3'?3:1);
    const bytes=b.subarray(binStart+(v.byteOffset??0)+(a.byteOffset??0));
    return Array.from({length:count},(_,i)=>a.componentType===5126?bytes.readFloatLE(i*4):bytes.readUInt16LE(i*2));
  }
  const [,,tz]=node.translation, tx=node.translation[0], [,, ,qw]=node.rotation, qy=node.rotation[1];
  const cos=1-2*qy*qy, sin=2*qy*qw;
  const apply=(x,y,z)=>({x:tx+cos*x+sin*z,y,z:-(tz-sin*x+cos*z)});
  const mesh={computeWorldMatrix:()=>({apply}),getVerticesData:()=>accessor(prim.attributes.POSITION),getIndices:()=>accessor(prim.indices)};
  const td=new TerrainData(mapData); if(!realTerrain) td.hAt=()=>0;
  const walk=createWalkables(td); walk.add(mesh,{bridge:true});
  const rules=movementForWorld(td,walk,{surfaceAt:()=>null},{unlock:3});
  return {walk,rules,td,apply,mesh};
}
test('T-023: GLB thật có mặt vòm 0,86 m, chặn hông từ cả hai phía, qua hai đầu', () => {
  const {walk,rules,apply}=bridgeFixture();
  const mid=apply(0,0,0); assert.ok(Math.abs(walk.groundY(mid.x,mid.z)-.86)<.001);
  for(const side of [-1,1]) {
    const p=apply(0,0,0), to=apply(0,0,side*2); rules.move(p,to.x-p.x,to.z-p.z);
    assert.ok(Math.hypot(p.x-mid.x,p.z-mid.z)<=.66);
    const outside=apply(0,0,side*1.6); assert.equal(rules.segment(outside.x,outside.z,mid.x,mid.z),false);
  }
  for(const sign of [-1,1]) {
    const a=apply(sign*6,0,0), b=apply(sign*4.8,0,0);
    assert.equal(rules.segment(a.x,a.z,b.x,b.z),true);
    assert.equal(rules.segment(b.x,b.z,a.x,a.z),true);
  }
});
test('T-023: đầu cầu bị đào thấp >0,3 m đóng lại; remove gỡ cả mép chặn', () => {
  const {walk,rules,td,apply,mesh}=bridgeFixture();
  td.hAt=()=>-1;
  const a=apply(-6,0,0), b=apply(-4.8,0,0); assert.equal(rules.segment(a.x,a.z,b.x,b.z),false);
  td.hAt=()=>0; const mid=apply(0,0,0), side=apply(0,0,2);
  walk.remove(mesh); assert.equal(walk.isDeck(mid.x,mid.z),false);
  assert.equal(rules.segment(mid.x,mid.z,side.x,side.z),true);
  // Terrain thật tại hai đầu phải giữ được lối qua.
  const real=bridgeFixture(true);
  for(const sign of [-1,1]) { const p=real.apply(sign*5.4,0,0); assert.ok(Math.abs(real.walk.groundY(p.x,p.z)-real.td.hAt(p.x,p.z))<=.3); }
});
function pathGrid(rules) {
  return {cell:p=>[Math.floor(p.x),Math.floor(p.z)],center:(c,r)=>({x:c+.5,z:r+.5}),
    walkable:(c,r)=>c>=-10&&c<10&&r>=-10&&r<10&&rules.stand(c+.5,r+.5),
    segment:(a,b)=>rules.segment(a.x,a.z,b.x,b.z,Infinity,true),
    approach(p,job){return Math.hypot(p.x-job.x,p.z-job.z)<.1;}};
}
test('T-023: A* không chọn dốc 45°, vẫn đi qua dốc 25°', () => {
  const job={x:4.5,z:.5,bounds:{x0:4,x1:5,z0:0,z1:1},execute(){}};
  for(const angle of [25,45]) {
    const {rules}=world({groundY:x=>Math.max(0,x-1)*Math.tan(angle*Math.PI/180)});
    assert.equal(findWorkPath(pathGrid(rules),{x:.5,z:.5},job)!==null,angle===25);
  }
});
test('T-023: A* vòng về đầu cầu, không chọn đường xuyên hông dù đất dưới cầu khô', () => {
  const edges=[{ax:-5,az:1,bx:5,bz:1},{ax:-5,az:-1,bx:5,bz:-1}];
  const {rules}=world({deck:()=>true,overlap:(x,z,r)=>edges.reduce((sum,e)=>sum+edgeOverlap(e,x,z,r),0)});
  const job={x:.5,z:3.5,bounds:{x0:0,x1:1,z0:3,z1:4},execute(){}};
  const path=findWorkPath(pathGrid(rules),{x:.5,z:.5},job); assert.ok(path);
  assert.ok(path.some(p=>Math.abs(p.x)>=5.3));
  for(let i=1;i<path.length;i++) assert.equal(rules.segment(path[i-1].x,path[i-1].z,path[i].x,path[i].z),true);
});
