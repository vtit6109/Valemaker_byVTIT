import test from 'node:test';
import assert from 'node:assert/strict';
const marker = (source, text, from = 0) => { const index = source.indexOf(text, from); assert.ok(index >= 0, `Không tìm thấy mốc: ${text}`); return index; };
import { readFileSync } from 'node:fs';
import { TerrainData } from '../src/world/terrain/TerrainData.js';
import { collectWildTreeSites } from '../src/world/wildTreeSites.js';
import { generateWildTrees, fitsWildTreeHabitat, wildTreeOffset, wildTreeVariation, WILD_TREES, WILD_TREE_HABITATS, WILD_TREE_LAYOUT_VERSION } from '../src/systems/farming/wildTrees.ts';
import { TREES, getPlant } from '../src/systems/farming/data.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { treeStage } from '../src/systems/farming/perennials.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';
import { migrateSave, SAVE_VERSION } from '../src/save/migrateSave.ts';
import { createSaveGame } from '../src/game/SaveGame.js';
import { movementForWorld } from '../src/game/movementRules.ts';
import { findWorkPath, inWorkRange, WorkQueue } from '../src/game/workQueue.ts';

const epoch = 1_800_000_000_000, copy = structuredClone;
const map = JSON.parse(readFileSync(new URL('../public/assets/data/map_v2_data.json', import.meta.url)));
const td = new TerrainData(map), sites = collectWildTreeSites(td, map.water), layout = generateWildTrees(sites);
const byId = new Map(sites.map(s => [s.id, s]));
function naturalWaterAt(x, z) {
  // Independent point/triangle test against every exported triangle, no raster mask.
  const {v, i} = map.water;
  for (let k = 0; k < i.length; k += 3) {
    const a=i[k]*3,b=i[k+1]*3,c=i[k+2]*3;
    const cross=(px,pz,qx,qz,rx,rz)=>(qx-px)*(rz-pz)-(qz-pz)*(rx-px);
    const d=cross(v[a],v[a+1],v[b],v[b+1],v[c],v[c+1]);
    if (Math.abs(d)<1e-10) continue;
    const u=cross(v[a],v[a+1],x,z,v[c],v[c+1])/d;
    const w=cross(v[a],v[a+1],v[b],v[b+1],x,z)/d;
    if (u>=-1e-6 && w>=-1e-6 && u+w<=1+1e-6) return true;
  }
  return false;
}

test('T-028b map thật: 60–80 cây, 12–16 cụm cùng loài + cây lẻ, deterministic, khu đầu/đường/nước trống', () => {
  assert.equal(layout.length, WILD_TREES.count); assert.ok(layout.length >= 60 && layout.length <= 80);
  assert.equal(new Set(layout.map(t => t.plantId)).size, 17);
  const clusters = Map.groupBy(layout.filter(t => t.cluster !== undefined), t => t.cluster);
  assert.equal(clusters.size,16);
  assert.equal(layout.filter(t => t.cluster === undefined).length, 2);
  assert.deepEqual(generateWildTrees(sites.slice().reverse()), layout);
  const random = Math.random;
  try {
    Math.random = () => assert.fail('không đọc Math.random');
    assert.deepEqual(generateWildTrees(collectWildTreeSites(new TerrainData(map), map.water)), layout);
  } finally { Math.random = random; }
  for (const group of clusters.values()) {
    const species = group[0].plantId, habitat = WILD_TREE_HABITATS[species];
    assert.ok(group.length >= 3 && group.length <= (species === 'thong' ? 10 : 8));
    assert.ok(group.every(t => t.plantId === species));
    const anchor = byId.get(group[0].cluster);
    for (const t of group) assert.ok(Math.hypot(byId.get(t.id).x-anchor.x, byId.get(t.id).z-anchor.z) <= habitat.spacing * Math.sqrt(habitat.count) * (habitat.count>=7?1.1:.9));
    const points = group.map(t => byId.get(t.id));
    if (species !== 'dua_xiem') {
      const vectors=[];
      for(let i=0;i<points.length;i++) for(let j=i+1;j<points.length;j++) {
        const a=points[i],b=points[j],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
        vectors.push({dx,dz,length});
        for(let k=j+1;k<points.length;k++) {
          const c=points[k],area2=Math.abs(dx*(c.z-a.z)-dz*(c.x-a.x));
          const longest=Math.max(length,Math.hypot(c.x-a.x,c.z-a.z),Math.hypot(c.x-b.x,c.z-b.z));
          assert.ok(area2/longest>=0.5,`${species}: ba cây gần thẳng hàng (${group[i].id}, ${group[j].id}, ${group[k].id})`);
        }
      }
      for(const a of vectors) {
        const matches=vectors.filter(b=>Math.abs(a.length-b.length)<=0.1 && Math.abs(a.dx*b.dz-a.dz*b.dx)/Math.max(a.length,b.length)<=0.1);
        assert.ok(matches.length<=2,`${species}: lặp vector khoảng cách ${matches.length} lần`);
      }
    }
  }
  for (const t of layout) {
    const s = byId.get(t.id), c=t.id%td.NX,r=Math.floor(t.id/td.NX);
    const [cx,cz]=td.cellCenter(c,r),offset=wildTreeOffset(t.id);
    assert.ok(Math.abs(s.x-cx)<=0.4 && Math.abs(s.z-cz)<=0.4);
    assert.ok(Math.abs(s.x-cx)>1e-6 || Math.abs(s.z-cz)>1e-6);
    assert.deepEqual(td.cellOf(s.x,s.z),[c,r]);
    assert.equal(s.x,cx+offset.x);assert.equal(s.z,cz+offset.z);
    assert.equal(naturalWaterAt(s.x,s.z),false);
    assert.ok(td.ZN[t.id]>0); assert.ok(s.edgeDistance>=4); assert.ok(s.relief<=0.35);
    for(let dr=-2;dr<=2;dr++) for(let dc=-2;dc<=2;dc++) {
      const id=td.idx(c+dc,r+dr), [x,z]=td.cellCenter(c+dc,r+dr);
      assert.ok(td.ZN[id]>0); assert.ok(td.PD[id]*td.pathScale>=4);
      assert.equal(naturalWaterAt(x,z),false); assert.equal(td.SURF[id],0);
    }
    for (const u of layout) if(u.id!==t.id) {
      const p=byId.get(u.id), distance=Math.hypot(s.x-p.x,s.z-p.z);
      const sameClump=t.cluster!==undefined && t.cluster===u.cluster;
      assert.ok(distance >= (sameClump ? WILD_TREE_HABITATS[t.plantId].spacing : WILD_TREES.clusterGap), `${t.plantId}/${u.plantId}: ${distance}`);
    }
  }
});

test('T-028b môi trường riêng từng loài, dừa men bờ, cấp thấp có cụm gần hơn trong cùng sinh cảnh', () => {
  for(const t of layout) {
    const s=byId.get(t.id);
    assert.equal(fitsWildTreeHabitat(t.plantId,s),true);
    if(t.plantId==='dua_xiem') { assert.ok(s.height<=1.5); assert.ok(s.waterDistance<=6); assert.equal(t.waterYaw,s.waterYaw); }
    if(t.plantId==='chuoi') assert.ok(s.height<=5 && s.waterDistance>=4 && s.waterDistance<=15);
    if(['tao','le','dao','anh_dao','man_tim'].includes(t.plantId)) assert.ok(s.height>=10 && s.height<=27);
    if(['hanh_nhan','oc_cho'].includes(t.plantId)) assert.ok(s.height>=20 && s.height<=35 && s.waterDistance>=18);
    if(t.plantId==='thong') assert.ok(s.height>=30);
    const {yaw,scale}=wildTreeVariation(t.id);
    assert.ok(scale>=.85 && scale<=1.15); assert.ok(yaw>=0 && yaw<Math.PI*2);
    assert.deepEqual(wildTreeVariation(t.id),{yaw,scale});
  }
  const avg=list=>list.reduce((n,t)=>n+byId.get(t.id).startDistance,0)/list.length;
  const low=layout.filter(t=>getPlant(t.plantId).requiredLevel<=10);
  const high=layout.filter(t=>getPlant(t.plantId).requiredLevel>=75);
  assert.ok(avg(high)>avg(low)+25);
  for(const [early,later] of [['chuoi','dua_xiem'],['oi_mat','xoai'],['tao','anh_dao'],['hanh_nhan','oc_cho']]) {
    assert.ok(avg(layout.filter(t=>t.plantId===early))<avg(layout.filter(t=>t.plantId===later)), early);
  }
  for(const id of ['chuoi','oi_mat','tao']) assert.ok(avg(layout.filter(t=>t.plantId===id))<100);
  const coconut=layout.filter(t=>t.plantId==='dua_xiem').map(t=>byId.get(t.id).waterDistance);
  assert.ok(Math.max(...coconut)-Math.min(...coconut)<=3);
  for(const s of sites.filter((_,i)=>i%200===0)) {
    assert.equal(fitsWildTreeHabitat('thong',{...s,height:29.9}),false);
    assert.equal(fitsWildTreeHabitat('dua_xiem',{...s,waterDistance:6.1}),false);
    assert.equal(fitsWildTreeHabitat('hanh_nhan',{...s,waterDistance:17.9}),false);
  }
});

test('T-028b lấy mẫu + sinh cụm trên map thật <100 ms; callbacks theo ô, không theo số vị trí×đỉnh nước', t => {
  const timings=[];
  for(let n=0;n<5;n++) {
    let blocked=0,water=0,deck=0;
    const start=performance.now();
    const candidates=collectWildTreeSites(td,map.water,{
      blocked:()=>{blocked++;return false;}, extraWater:()=>{water++;return null;}, deck:()=>{deck++;return false;},
    });
    const result=generateWildTrees(candidates); timings.push(performance.now()-start);
    assert.deepEqual(result,layout);
    const cells=(td.NX-1)*(td.NY-1);
    assert.equal(blocked,cells);assert.equal(water,cells);assert.ok(deck<=cells);
  }
  const median=timings.slice().sort((a,b)=>a-b)[2];
  t.diagnostic(`map sampling + clumps ms: ${timings.map(n=>n.toFixed(2)).join(', ')}; median ${median.toFixed(2)}`);
  assert.ok(median<100,`median ${median} ms`);
});

test('T-028 sampler bỏ đồ/luống/nhà, cầu, hồ đào, nền sơn, lỗ, dốc gắt; không sửa map', () => {
  const original=td.exportEdits(), rejected=layout.slice(0,3).map(t=>t.id);
  const blocked=new Set(rejected), pond=byId.get(layout[3].id), bridge=byId.get(layout[4].id);
  const candidates=collectWildTreeSites(td,map.water,{
    blocked:(c,r)=>blocked.has(td.idx(c,r)),
    extraWater:(x,z)=>Math.hypot(x-pond.x,z-pond.z)<2?0:null,
    deck:(x,z)=>Math.hypot(x-bridge.x,z-bridge.z)<2,
  });
  const ids=new Set(generateWildTrees(candidates).map(t=>t.id));
  for(const id of [...rejected,layout[3].id,layout[4].id]) assert.equal(ids.has(id),false);
  assert.deepEqual(td.exportEdits(),original);
  const modified=new TerrainData(map), [a,b,c]=layout.slice(5,8);
  modified.SURF[a.id]=7;modified.HOLE[b.id]=1;modified.H[c.id]+=4;
  const generated=generateWildTrees(collectWildTreeSites(modified,map.water));
  assert.ok(generated.length>=60&&generated.length<=80);
  assert.ok(generated.every(t=>![a.id,b.id,c.id].includes(t.id)));
  assert.deepEqual(generateWildTrees(sites.map(s=>({...s,blocked:true}))),[]);
});

test('T-028b deck giữ đệm 4 ô, không loại thêm ô hợp lệ ngoài đệm, callback một lần/ô', () => {
  const bridge=layout.find(t=>t.plantId==='oi_mat'),bc=bridge.id%td.NX,br=Math.floor(bridge.id/td.NX);
  let calls=0;
  const candidates=collectWildTreeSites(td,map.water,{deck:(x,z)=>{
    calls++;const [c,r]=td.cellOf(x,z);return c===bc && r===br;
  }});
  assert.equal(calls,(td.NX-1)*(td.NY-1));
  const clearance=s=>Math.max(Math.abs(s.id%td.NX-bc),Math.abs(Math.floor(s.id/td.NX)-br));
  assert.ok(sites.some(s=>clearance(s)===4));
  assert.ok(sites.some(s=>clearance(s)===5));
  assert.deepEqual(candidates,sites.filter(s=>clearance(s)>4));
});

test('T-028b CropView: cây thường/đặt lại giữ yaw cũ và scale 1; chỉ cây hoang lệch ô, variation ổn định qua stage', () => {
  // Run the actual render adapter, capturing pool inputs without a WebGL context.
  const source=readFileSync(new URL('../src/world/CropView.js',import.meta.url),'utf8');
  const body=source.slice(marker(source, 'export function createCropView'),marker(source, 'export function createSprinklerView')).replace('export ','');
  let entries=[];
  const createView=new Function('createFarmInstances','treeStage','plantStage','wildTreeVariation','wildTreeOffset','createRipenessMarkers','ripenessMarker','getPlant','showRipenessMarker',`${body};return createCropView;`)(
    ()=>({update:next=>{entries=next;}}),treeStage,()=>0,wildTreeVariation,wildTreeOffset,()=>({update(){}}),()=> 'unripe',()=>({requiredLevel:1}),()=>true);
  const plant=(plantId,mature=false)=>({plantId,plantedAt:epoch,updatedAt:epoch,cycleStartedAt:epoch,wetUntil:epoch,wetMs:0,lastHarvestedSeason:-1,...(mature?{mature:true}:{})});
  const normal=plant('oi_mat'),wild=plant('dua_xiem',true),moved=plant('oi_mat',true);
  const tiles=new Map([[100,{perennial:normal}],[101,{perennial:wild}],[102,{perennial:moved}]]);
  const farm={epoch,tileIds:()=>tiles.keys(),getTile:id=>tiles.get(id),wildTreeList:()=>[
    {id:101,waterYaw:0.7,dug:false},{id:102,dug:true},
  ]};
  const sources=Array.from({length:4},(_,stage)=>({stage}));
  const view=createView(null,td,null,{get:()=>({kind:'tree',sources})});
  const transform=({source,...entry})=>({...entry,pitch:entry.pitch||0,roll:entry.roll||0});
  const ordinary=id=>{
    const [x,z]=td.cellCenter(id%td.NX,Math.floor(id/td.NX));
    return {id,x,z,y:td.hAt(x,z),yaw:((Math.imul(id+1,2654435761)>>>0)/4294967296)*Math.PI*2,scale:1,pitch:0,roll:0};
  };
  let wildTransform;
  const stages=[];
  for(const fraction of [0,0.34,0.67,1,2]) {
    view.update(farm,epoch+Math.round(fraction*SEASON_MS));
    const regular=entries.find(t=>t.id===100),wildEntry=entries.find(t=>t.id===101);
    stages.push(regular.source.stage);
    assert.deepEqual(transform(regular),ordinary(100));
    assert.deepEqual(transform(entries.find(t=>t.id===102)),ordinary(102));
    if(wildTransform) assert.deepEqual(transform(wildEntry),wildTransform);
    wildTransform=transform(wildEntry);
    const [cx,cz]=td.cellCenter(101%td.NX,Math.floor(101/td.NX)),offset=wildTreeOffset(101);
    assert.equal(wildEntry.x,cx+offset.x);assert.equal(wildEntry.z,cz+offset.z);
    assert.equal(wildEntry.y,td.hAt(wildEntry.x,wildEntry.z));
    assert.equal(wildEntry.scale,wildTreeVariation(101).scale);
    assert.ok(Math.abs(wildEntry.pitch)+Math.abs(wildEntry.roll)>0);
  }
  assert.deepEqual(stages.slice(0,3),[0,1,2]);assert.ok(stages.includes(3));
  normal.mature=true;
  view.update(farm,epoch+3*SEASON_MS);
  assert.deepEqual(transform(entries.find(t=>t.id===100)),ordinary(100));
});

test('T-053 CropView: chỉ xin tải mô hình cây gần camera; camera tới gần/thu nhỏ thì xin tải cây xa', () => {
  const source=readFileSync(new URL('../src/world/CropView.js',import.meta.url),'utf8');
  const body=source.slice(marker(source, 'export function createCropView'),marker(source, 'export function createSprinklerView')).replace('export ','');
  const createView=new Function('createFarmInstances','treeStage','plantStage','wildTreeVariation','wildTreeOffset','createRipenessMarkers','ripenessMarker','getPlant','showRipenessMarker',`${body};return createCropView;`)(
    ()=>({update(){}}),treeStage,()=>0,wildTreeVariation,wildTreeOffset,()=>({update(){}}),()=> 'unripe',()=>({requiredLevel:1}),()=>true);
  const plant=plantId=>({plantId,plantedAt:epoch,updatedAt:epoch,cycleStartedAt:epoch,wetUntil:epoch,wetMs:0,lastHarvestedSeason:-1,mature:true});
  const tiles=new Map([[100,{perennial:plant('oi_mat')}],[100+td.NX*40,{perennial:plant('dua_xiem')}]]);
  const farm={epoch,revision:1,tileIds:()=>tiles.keys(),getTile:id=>tiles.get(id),wildTreeList:()=>[]};
  const requested=[];
  const [nearX]=td.cellCenter(100%td.NX,0);
  let reach=5;
  const view=createView(null,td,null,{get:()=>null,ensure:id=>{requested.push(id);return Promise.resolve(null);}},
    (x,z)=>Math.hypot(x-nearX,z-td.cellCenter(0,Math.floor(100/td.NX))[1])<reach);
  view.update(farm,epoch); assert.deepEqual(requested,['oi_mat']);
  view.update(farm,epoch+1000); assert.deepEqual(requested,['oi_mat']); // cây xa vẫn chờ
  reach=1000; view.update(farm,epoch+2000); assert.deepEqual(requested,['oi_mat','dua_xiem']);
  const all=[]; createView(null,td,null,{get:()=>null,ensure:id=>{all.push(id);return Promise.resolve(null);}}).update(farm,epoch);
  assert.deepEqual(all.sort(),['dua_xiem','oi_mat']); // không truyền near: tải hết như cũ
});

test('T-054 CropView: cây đã tải nhưng ngoài tầm camera không vẽ; cull() chỉ gửi lại pool khi có cây đổi trạng thái', () => {
  const source=readFileSync(new URL('../src/world/CropView.js',import.meta.url),'utf8');
  const body=source.slice(marker(source, 'export function createCropView'),marker(source, 'export function createSprinklerView')).replace('export ','');
  let entries=null, sends=0;
  const createView=new Function('createFarmInstances','treeStage','plantStage','wildTreeVariation','wildTreeOffset','createRipenessMarkers','ripenessMarker','getPlant','showRipenessMarker',`${body};return createCropView;`)(
    ()=>({update:next=>{entries=next;sends++;}}),treeStage,()=>0,wildTreeVariation,wildTreeOffset,()=>({update(){}}),()=> 'unripe',()=>({requiredLevel:1}),()=>true);
  const plant=plantId=>({plantId,plantedAt:epoch,updatedAt:epoch,cycleStartedAt:epoch,wetUntil:epoch,wetMs:0,lastHarvestedSeason:-1,mature:true});
  const far=100+td.NX*40, tiles=new Map([[100,{perennial:plant('oi_mat')}],[far,{perennial:plant('oi_mat')}]]);
  const farm={epoch,revision:1,tileIds:()=>tiles.keys(),getTile:id=>tiles.get(id),wildTreeList:()=>[]};
  const sources=Array.from({length:4},(_,stage)=>({stage}));
  const [, z0]=td.cellCenter(0,Math.floor(100/td.NX));
  let reach=5;
  const view=createView(null,td,null,{get:()=>({kind:'tree',sources}),ensure:()=>Promise.resolve(null)},(x,z)=>Math.abs(z-z0)<reach);
  view.update(farm,epoch); assert.deepEqual(entries.map(e=>e.id),[100]);
  const count=sends; view.cull(); assert.equal(sends,count); // không đổi gì: không gửi lại
  reach=1000; view.cull(); assert.deepEqual(entries.map(e=>e.id).sort((a,b)=>a-b),[100,far]);
  reach=5; view.cull(); assert.deepEqual(entries.map(e=>e.id),[100]);
});

test('T-028 đủ cấp mới hái/đào; trưởng thành s2/s3, chỉ thưởng đúng một lần/mùa, không tích vụ offline', () => {
  for(const def of TREES) {
    const f=new FarmState(epoch);f.initializeWildTrees([{id:100,plantId:def.id,dug:false}],epoch);
    const now=epoch+def.seasons[0]*SEASON_MS;
    assert.equal(treeStage(f.getTile(100).perennial,now,epoch),3);
    if(def.requiredLevel>1) {
      const before=f.exportState();assert.equal(f.harvestAt(100,now).ok,false);assert.equal(f.digWildTree(100,now).ok,false);
      assert.deepEqual(f.exportState(),before);
    }
    f.debugSetLevel(def.requiredLevel);const before=f.exportState();
    const got=f.harvestAt(100,now);assert.equal(got.ok,true);assert.equal(got.reward.coins,def.reward.coins);
    assert.equal(f.xp,before.xp+def.reward.xp);assert.equal(f.harvestAt(100,now).ok,false);
    assert.equal(treeStage(f.getTile(100).perennial,now,epoch),2);
    const offline=now+100*4*SEASON_MS;assert.equal(f.harvestAt(100,offline).ok,true);assert.equal(f.harvestAt(100,offline).ok,false);
    assert.deepEqual(FarmState.importState(copy(f.exportState())).exportState(),f.exportState());
  }
});

test('T-028 đào/lưu/kho/đặt lại: giữ loại/trưởng thành/vụ đã hái, không trừ xu, không mọc lại', () => {
  let f=new FarmState(epoch,450,100,td.NX);f.initializeWildTrees(layout,epoch);f.debugSetLevel(250);
  const t=layout.find(t=>t.plantId==='oi_mat');assert.equal(f.harvestAt(t.id,epoch).ok,true);
  const p=f.getTile(t.id).perennial, wallet=f.wallet.exportState(), xp=f.xp;
  assert.equal(f.removeTile(t.id,epoch),false);assert.equal(f.treeBlocksAt(t.id),true);
  assert.equal(f.digWildTree(t.id,epoch).ok,true);assert.equal(f.digWildTree(t.id,epoch).ok,false);
  assert.equal(f.treeBlocksAt(t.id),false);assert.deepEqual(f.treeStorage(),[p]);
  f=FarmState.importState(copy(f.exportState()));f.initializeWildTrees(layout,epoch+SEASON_MS);
  assert.equal(f.isWildTree(t.id),false);assert.equal(f.wildTreeList().find(s=>s.id===t.id).dug,true);
  assert.equal(f.placeStoredTree(100,0,epoch-1).ok,false);
  f.setTilled(100);assert.equal(f.placeStoredTree(100,0,epoch).ok,false);f.removeTile(100);
  assert.equal(f.placeStoredTree(100,0,epoch).ok,true);assert.equal(f.placeStoredTree(101,0,epoch).ok,false);
  assert.equal(f.treeBlocksAt(100),true);assert.equal(treeStage(f.getTile(100).perennial,epoch,epoch),2);
  assert.equal(f.harvestAt(100,epoch).ok,false);assert.deepEqual(f.wallet.exportState(),wallet);assert.equal(f.xp,xp);
  assert.deepEqual(f.getTile(100).perennial,p);assert.deepEqual(f.treeStorage(),[]);
  assert.deepEqual(FarmState.importState(copy(f.exportState())).exportState(),f.exportState());
});

function saveWorld() {
  const terrain=new TerrainData(map);let f=new FarmState(epoch,undefined,100,terrain.NX), objects=[], ponds=[], generations=0;
  let cells=new Map();
  const tiles={unlock:0,exportState:()=>[...cells].flat(),importState:d=>{cells=new Map(Array.from({length:d.length/2},(_,i)=>[d[i*2],d[i*2+1]]));},refreshG(){},
    get:(c,r)=>cells.get(terrain.idx(c,r))??0,
    set(c,r,v){const id=terrain.idx(c,r);if(v)cells.set(id,v);else cells.delete(id);},
    syncFarm: farm=>{cells=new Map(Array.from(farm.tileIds(),id=>[id,farm.getTile(id).tilled?1:3]));}};
  const occupancy={items:{test_house:{footprint:[2,2]}},exportState:()=>copy(objects),importState:d=>{objects=copy(d);},
    at:(c,r)=>objects.find(o=>c>=o.c&&c<o.c+2&&r>=o.r&&r<o.r+2)};
  const pondApi={exportState:()=>copy(ponds),importState:d=>{ponds=copy(d);},
    surfaceAt:(x,z)=>ponds.some(p=>p.id===terrain.idx(...terrain.cellOf(x,z)))?0:null};
  const seed=new Function('s', `
    const {td,data,tiles,occupancy,ponds,walkables,collectWildTreeSites,generateWildTrees}=s;
    ${mainSource.slice(marker(mainSource, '  function seedWildTrees'),marker(mainSource, '  const regrowth'))}
    return seedWildTrees;
  `)({td:terrain,data:map,tiles,occupancy,ponds:pondApi,walkables:{isDeck:()=>false},collectWildTreeSites,generateWildTrees});
  const w={td:terrain,tiles,ponds:pondApi,occupancy,
    terraform:{soil:0},sky:{hour:9,day:1,state:{},setHour(){}},weather:{name:'sunny',set(){}},
    now:()=>epoch,getUnlock:()=>tiles.unlock,setUnlock:v=>{tiles.unlock=v;},getFarm:()=>f,setFarm:v=>{f=v;},
    seedWildTrees(farm,now) {if(farm.needsWildTrees)generations++;seed(farm,now);}};
  return {w,get farm(){return f;},get generations(){return generations;}};
}

test('T-028 SaveGame v11/Farm7 → v12/v8 trên map thật: sinh một lần sau khi khôi phục đồ/luống/hồ, không thưởng/reset', () => {
  const source=saveWorld(),save=createSaveGame(source.w);source.farm.setTilled(layout[0].id);
  const raw=save.serialize();raw.version=11;raw.farm.version=7;delete raw.farm.wildTrees;delete raw.farm.treeStorage;
  raw.tiles=[layout[0].id,1];const o=layout[1].id;
  raw.objects=[{item:'test_house',c:o%td.NX,r:Math.floor(o/td.NX),rot:0}];raw.ponds=[{id:layout[2].id}];
  const before=copy(raw),target=saveWorld(),loaded=createSaveGame(target.w).load(raw);
  assert.equal(loaded.version,15);assert.equal(loaded.farm.version,8);assert.equal(target.generations,1);assert.deepEqual(raw,before);
  assert.ok(target.farm.wildTreeList().length>=60);assert.ok(target.farm.wildTreeList().every(t=>!layout.slice(0,3).some(p=>p.id===t.id)));
  for(const field of ['epoch','wallet','inventory','xp','itemLevels','market','quests','buildings','processing'])assert.deepEqual(loaded.farm[field],raw.farm[field]);
  assert.deepEqual(loaded.farm.tiles[layout[0].id],raw.farm.tiles[layout[0].id]);
  const chosen=target.farm.wildTreeList().find(t=>t.plantId==='oi_mat');
  assert.equal(target.farm.harvestAt(chosen.id,epoch).ok,true);assert.equal(target.farm.digWildTree(chosen.id,epoch).ok,true);
  target.w.tiles.syncFarm(target.farm);const next=createSaveGame(target.w).serialize();
  const second=saveWorld(),round=createSaveGame(second.w);round.load(copy(next));
  assert.equal(second.generations,0);assert.deepEqual(second.farm.exportState(),target.farm.exportState());
  round.load(copy(round.serialize()));assert.equal(second.generations,0);assert.equal(second.farm.isWildTree(chosen.id),false);
  assert.equal(second.farm.placeStoredTree(100,0,epoch).ok,true);second.w.tiles.syncFarm(second.farm);
  const third=saveWorld();createSaveGame(third.w).load(copy(round.serialize()));assert.equal(third.generations,0);
  assert.equal(third.farm.harvestAt(100,epoch).ok,false);assert.equal(third.farm.getTile(100).perennial.mature,true);
});

test('T-028 migration thuần giữ marker chờ map, không sửa input, lặp ổn định; layout rỗng cũng không sinh lại', () => {
  const raw=JSON.parse(readFileSync(new URL('fixtures/save_v11_before_T026.json',import.meta.url))),before=copy(raw);
  const d=migrateSave(raw,epoch);assert.equal(SAVE_VERSION,15);assert.equal(d.farm.version,8);
  assert.deepEqual(d.farm,{...raw.farm,version:8,wildTrees:null,treeStorage:[],guide:{step:8,progress:[]},quests:FarmState.importState(raw.farm).exportState().quests});assert.deepEqual(raw,before);
  assert.deepEqual(migrateSave(copy(d),epoch+99999999),d);
  const f=new FarmState(epoch);f.initializeWildTrees([],epoch);f.initializeWildTrees(layout,epoch);
  assert.deepEqual(f.wildTreeList(),[]);assert.equal(FarmState.importState(f.exportState()).needsWildTrees,false);
});

test('T-028b save v12 bố cục cũ chưa hái/đào: thay một lần, bỏ qua đúng cây cũ, giữ ô/đồ/hồ/ví/tiến độ', () => {
  const source=saveWorld();
  const legacy=TREES.map(def=>layout.find(t=>t.plantId===def.id));
  legacy.push(layout.filter(t=>t.plantId==='chuoi')[1]);
  source.farm.initializeWildTrees(legacy.map(({id,plantId})=>({id,plantId,dug:false})),epoch);
  source.farm.setTilled(100);source.farm.wallet.add({coins:1234});
  source.w.tiles.syncFarm(source.farm);
  const raw=createSaveGame(source.w).serialize();delete raw.farm.wildTreeLayoutVersion;
  const before=copy(raw),target=saveWorld();
  assert.equal(FarmState.importState(raw.farm).needsWildTrees,true);
  const loaded=createSaveGame(target.w).load(raw);
  assert.deepEqual(raw,before);assert.equal(target.generations,1);
  assert.equal(loaded.version,15);assert.equal(loaded.farm.version,8);
  assert.equal(loaded.farm.wildTreeLayoutVersion,WILD_TREE_LAYOUT_VERSION);
  assert.deepEqual(target.farm.wildTreeList(),layout);
  const oldIds=new Set(legacy.map(t=>String(t.id)));
  assert.deepEqual(Object.fromEntries(Object.entries(raw.farm.tiles).filter(([id])=>!oldIds.has(id))),{100:loaded.farm.tiles[100]});
  for(const key of ['wallet','inventory','xp','epoch','itemLevels','quests','market','buildings','processing','treeStorage']) assert.deepEqual(loaded.farm[key],raw.farm[key]);
  for(const key of ['terrain','ponds','objects','unlock','tractor','teleport']) assert.deepEqual(loaded[key],raw[key]);
  assert.deepEqual(new Set(loaded.tiles.filter((_,i)=>i%2===0)),new Set([100,...layout.map(t=>t.id)]));
  const round=createSaveGame(target.w);const next=copy(round.serialize());round.load(next);
  assert.equal(target.generations,1);assert.deepEqual(round.serialize(),next);
});

test('T-028b save v12 đã hái HOẶC đào: giữ nguyên bố cục, mốc hái/kho, không đổi version hay tự thưởng', () => {
  for(const action of ['harvest','dig']) {
    const source=saveWorld(),tree=layout.find(t=>t.plantId==='oi_mat');
    source.farm.initializeWildTrees([{id:tree.id,plantId:tree.plantId,dug:false}],epoch);
    if(action==='harvest') assert.equal(source.farm.harvestAt(tree.id,epoch).ok,true);
    else assert.equal(source.farm.digWildTree(tree.id,epoch).ok,true);
    source.w.tiles.syncFarm(source.farm);
    const raw=createSaveGame(source.w).serialize();delete raw.farm.wildTreeLayoutVersion;
    const target=saveWorld(),save=createSaveGame(target.w);save.load(copy(raw));
    assert.equal(target.generations,0);assert.equal(target.farm.needsWildTrees,false);
    assert.deepEqual(save.serialize(),raw);
    save.load(copy(save.serialize()));assert.equal(target.generations,0);assert.deepEqual(save.serialize(),raw);
  }
});

test('T-028b marker bố cục mới giữ nguyên kể cả khi chưa hái, lỗ trong cụm không mọc bù', () => {
  const source=saveWorld();source.w.seedWildTrees(source.farm,epoch);source.w.tiles.syncFarm(source.farm);
  const raw=createSaveGame(source.w).serialize();
  const target=saveWorld(),save=createSaveGame(target.w);save.load(copy(raw));
  assert.equal(target.generations,0);assert.deepEqual(save.serialize(),raw);
  const tree=target.farm.wildTreeList().find(t=>t.plantId==='oi_mat');
  target.farm.digWildTree(tree.id,epoch);target.w.tiles.syncFarm(target.farm);
  const after=copy(save.serialize());save.load(after);
  assert.equal(target.generations,0);assert.deepEqual(save.serialize(),after);
  assert.equal(target.farm.isWildTree(tree.id),false);
});

test('T-028 save cây hoang/kho hỏng bị từ chối trước khi sửa world', () => {
  const source=saveWorld();source.w.seedWildTrees(source.farm,epoch);source.w.tiles.syncFarm(source.farm);
  const raw=createSaveGame(source.w).serialize();
  const mutations=[s=>s.farm.wildTrees.push(copy(s.farm.wildTrees[0])),s=>s.farm.wildTrees[0].plantId='cai_ngot',
    s=>s.farm.wildTrees[0].id=td.N*2,s=>delete s.farm.tiles[s.farm.wildTrees[0].id],s=>s.farm.wildTrees[0].dug='yes',
    s=>s.farm.treeStorage=[{...s.farm.tiles[s.farm.wildTrees[0].id].perennial,mature:false}],
    s=>s.farm.treeStorage=null,s=>s.farm.version=7,
    s=>s.farm.wildTreeLayoutVersion=3,s=>s.farm.wildTreeLayoutVersion=-1,
    s=>s.farm.wildTrees[0].cluster=-1,s=>s.farm.wildTrees[0].waterYaw=Infinity];
  for(const mutate of mutations) {
    const bad=copy(raw),target=saveWorld(),before=target.farm.exportState(),terrain=target.w.td.exportEdits();mutate(bad);
    assert.throws(()=>createSaveGame(target.w).load(bad));assert.deepEqual(target.farm.exportState(),before);
    assert.deepEqual(target.w.td.exportEdits(),terrain);assert.equal(target.generations,0);
  }
});

test('T-028 blocker dùng movementRules: người/đường A* vòng thân cây; đào xong đi thẳng được', () => {
  const f=new FarmState(epoch);f.initializeWildTrees([{id:5*20+5,plantId:'oi_mat',dug:false}],epoch);
  const td={NX:20,NY:20,X0:0,Y0:0,MIN_H:-4,zoneAt:()=>0,isHole:()=>false};
  const rules=movementForWorld(td,{groundY:()=>0,isBlocked:(x,z)=>f.treeBlocksAt(Math.floor(z)*20+Math.floor(x))},{surfaceAt:()=>null},{unlock:0});
  assert.equal(rules.stand(5.5,5.5),false);assert.equal(rules.segment(3.5,5.5,8.5,5.5,0,true),false);
  const grid={cell:p=>[Math.floor(p.x),Math.floor(p.z)],center:(c,r)=>({x:c+.5,z:r+.5}),
    walkable:(c,r)=>rules.stand(c+.5,r+.5),segment:(a,b)=>rules.segment(a.x,a.z,b.x,b.z,0,true),approach:(p,j)=>inWorkRange(p,j)};
  const job={key:'beyond',x:8.5,z:5.5,bounds:{x0:8.4,z0:5.4,x1:8.6,z1:5.6},range:.1,execute(){}};
  const path=findWorkPath(grid,{x:3.5,z:5.5},job);assert.ok(path);assert.ok(path.some(p=>p.z!==5.5));
  for(const p of path)assert.ok(rules.stand(p.x,p.z));
  f.digWildTree(105,epoch);assert.equal(rules.stand(5.5,5.5),true);assert.equal(rules.segment(3.5,5.5,8.5,5.5,0,true),true);
});

// Exercise the active entry's actual queue and tool handlers at animation impact.
const mainSource = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
const handlers = mainSource.slice(marker(mainSource, '  const walkHoldTool ='), marker(mainSource, '  scene.onPointerObservable.add'));
function entryTools(farm, tool, { storage = null, unlock = 0, zone = 0 } = {}) {
  let impact = null, done = null, terrainDigs = 0, clears = 0;
  const messages = [], position = { x: 2.5, z: 5.5 };
  const work = new WorkQueue({ position: () => position, speed: () => 0, move() {}, face() {}, facing: () => true,
    perform(name, hit, end) { impact = hit; done = end; }, cancel() {},
  }, { approach: (p,j) => inWorkRange(p,j) }, () => assert.fail('unexpected path failure'));
  const context = {
    farm, tool, storedTreeIndex: storage, work, getPlant, gameNow: () => epoch,
    T: { HOE:1, WATER:2, SEED:3, CLEAR:4, DIG:5, RAISE:6, FLATTEN:7, FILL:8, PAINT:9, PLACE:10, REMOVE:11, MOVE:14 },
    input: { enabled:true, down:()=>false }, teleport: {active:false}, vehicle: {driving:false,occupiesCell:()=>false},
    td: { NX:10, X0:0, Y0:0, ZN:new Uint8Array(100).fill(zone),idx:(c,r)=>r*10+c,inside:()=>true,zoneAt:()=>zone },
    tiles: {unlock,canFarm:()=>true,set(){clears++;},useTool(){}},
    terraform: {dig(){terrainDigs++;return {ok:true};}},
    occupancy: {at:()=>null}, farmHud: {selectedSeed:()=> 'oi_mat'},
    plantAssets: {hasAsset:()=>true,failed:()=>false,get:()=>({}),ensure:()=>Promise.resolve({})},
    getProcessingBuilding:()=>null, getBuilding:()=>null, getAnimal:()=>null,
    TELEPORT_POST:{id:'post'},FUEL_STATION:{id:'fuel'},
    $:()=>({value:'0'}),toast:message=>messages.push(message),refreshFarm(){},updateHover(){},
    isShape:t=>t>=5&&t<=7,TOOL_ANIM:{3:'Plant',4:'Harvest',5:'Dig',11:'Build'},
    heldCells:new Set(),workMarkers:{update(){}},
  };
  const api = new Function('s', `
    const {farm, work, getPlant, gameNow, T, input, teleport, vehicle, td, tiles, terraform, occupancy, farmHud,
      plantAssets, getProcessingBuilding, getBuilding, getAnimal, TELEPORT_POST, FUEL_STATION, $, toast,
      refreshFarm, updateHover, isShape, TOOL_ANIM, heldCells, workMarkers} = s;
    const FEATURES={animals:false,processing:false};
    let tool=s.tool, storedTreeIndex=s.storedTreeIndex, movingObject=null, rot=0, hover=null;
    ${handlers}
    return {apply};
  `)(context);
  return { ...api, work, messages, hit:()=>impact?.(), done:()=>done?.(),
    get digs(){return terrainDigs;},get clears(){return clears;} };
}

test('T-028 entry main: đào chỉ vào kho đúng mốc hoạt ảnh, không sửa đất; đặt lại không nhân cây/hái lại vụ', () => {
  const farm=new FarmState(epoch);farm.initializeWildTrees([{id:53,plantId:'oi_mat',dug:false}],epoch);
  farm.harvestAt(53,epoch);const before=farm.exportState(),dig=entryTools(farm,5);
  dig.apply({c:3,r:5,x:3.5,z:5.5});assert.deepEqual(farm.exportState(),before);
  dig.work.update(.1);assert.deepEqual(farm.exportState(),before);
  dig.hit();dig.hit();assert.equal(farm.treeStorage().length,1);assert.equal(farm.isWildTree(53),false);
  assert.equal(dig.digs,0);assert.equal(dig.clears,1);dig.done();
  const place=entryTools(farm,3,{storage:0}),stored=farm.exportState();
  place.apply({c:3,r:5,x:3.5,z:5.5});place.work.update(.1);assert.deepEqual(farm.exportState(),stored);
  place.hit();place.hit();place.done();assert.equal(farm.treeStorage().length,0);
  assert.equal(farm.getTile(53).perennial.mature,true);assert.equal(farm.harvestAt(53,epoch).ok,false);
  assert.deepEqual(farm.wallet.exportState(),before.wallet);assert.equal(farm.xp,before.xp);
});

test('T-028 entry main: khu chưa mở/thiếu cấp không xếp việc; hủy hoạt ảnh không đào cây', () => {
  const farm=new FarmState(epoch);farm.initializeWildTrees([{id:53,plantId:'thong',dug:false}],epoch);
  const before=farm.exportState();
  for(const options of [{zone:1},{zone:0}]) {
    const tools=entryTools(farm,5,options);tools.apply({c:3,r:5,x:3.5,z:5.5});
    assert.equal(tools.work.pending.length,0);assert.match(tools.messages[0],/chưa mở khóa|Cần cấp 200/);
  }
  const tools=entryTools(farm,5);farm.debugSetLevel(200);tools.apply({c:3,r:5,x:3.5,z:5.5});tools.work.update(.1);
  tools.work.cancel();tools.hit();assert.equal(farm.isWildTree(53),true);assert.deepEqual(farm.treeStorage(),[]);
  assert.deepEqual(farm.getTile(53),before.tiles[53]);
});
