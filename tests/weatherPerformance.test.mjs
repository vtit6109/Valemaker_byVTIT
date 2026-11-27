import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { Settings, memoryStore, SETTINGS_VERSION } from '../src/core/settings.ts';
import { EventBus } from '../src/core/eventBus.ts';
import { weatherAt, isRain, WEATHER_SPELL_MS, WEATHER_CHANCES } from '../src/systems/progression/weather.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';

const epoch = 1800000000000;
const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
function functionSource(source, name) {
  const start = source.indexOf(`function ${name}(`), open = source.indexOf('{', start);
  assert.ok(start >= 0, `Không tìm thấy hàm: ${name}`);
  assert.ok(open >= 0, `Không tìm thấy thân hàm: ${name}`);
  let depth = 1, end = open + 1;
  for (; depth; end++) { if (source[end] === '{') depth++; if (source[end] === '}') depth--; }
  return source.slice(start, end);
}
async function renderModule(path, B) {
  const url = new URL(path, import.meta.url), key = `__t033_${path.replace(/\W/g,'')}`;
  globalThis[key] = B;
  let code = read(path).replace(/import \{ B \} from [^;]+;/, `const B = globalThis.${key};`)
    .replace(/from (['"])(\.[^'"]+)\1/g, (_,q,p) => `from ${q}${new URL(p,url).href}${q}`);
  try { return await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`); }
  finally { delete globalThis[key]; }
}

test('T-074 thời tiết tất định, mỗi mùa có mưa hoặc tuyết và tỉ lệ gần bảng', () => {
  const names = ['sunny','cloudy','rain','storm','snow'];
  assert.equal(WEATHER_SPELL_MS, SEASON_MS / 8);
  for (let season = 0; season < 4; season++) {
    const counts = Object.fromEntries(names.map(n => [n,0]));
    for (let seed = 0; seed < 1000; seed++) {
      const start = epoch + seed * 1009;
      for (let year = 0; year < 4; year++) {
        const spells = [];
        for (let spell = 0; spell < 8; spell++) {
          const now = start + (year * 4 + season) * SEASON_MS + spell * WEATHER_SPELL_MS;
          const name = weatherAt(now, start);
          assert.equal(weatherAt(now + WEATHER_SPELL_MS - 1, start), name);
          assert.equal(weatherAt(now, start), weatherAt(now, start));
          counts[name]++; spells.push(name);
        }
        assert.ok(spells.some(name => isRain(name) || (season === 3 && name === 'snow')));
      }
    }
    names.forEach((name,i) => {
      const pct = WEATHER_CHANCES[season][i] - (WEATHER_CHANCES[season][i-1] ?? 0);
      assert.ok(Math.abs(counts[name] / 320 - pct) < 2, `${season}/${name}: ${counts[name]}`);
      if (!pct) assert.equal(counts[name],0);
    });
  }
  assert.equal(weatherAt(epoch-1,epoch),weatherAt(epoch,epoch));
  assert.throws(() => weatherAt(NaN, epoch));
});

test('T-033 settings v1 Mưa -> Tự động/v2, giữ graphics/audio/bindings; tùy chọn v2 qua tải lại', () => {
  const store = memoryStore();
  for (const old of ['rain','storm','snow','Mưa']) {
    store.setItem('myfarm.settings', JSON.stringify({ version:1, weather:old, weatherEffects:old,
      graphics:{fpsCap:30}, audio:{master:.3}, controls:{bindings:{wave:['KeyV']}} }));
    const settings = new Settings(new EventBus(),store);
    assert.equal(settings.data.version,SETTINGS_VERSION); assert.equal(SETTINGS_VERSION,3);
    assert.equal(settings.data.weatherEffects,'auto'); assert.equal(settings.data.graphics.fpsCap,30);
    assert.equal(JSON.parse(store.getItem('myfarm.settings')).version,SETTINGS_VERSION);
    assert.equal(settings.data.audio.master,.3); assert.deepEqual(settings.data.controls.bindings,{wave:['KeyV']});
    settings.set('weatherEffects','sunny');
    assert.equal(new Settings(new EventBus(),store).data.weatherEffects,'sunny');
    settings.set('weatherEffects','rain'); assert.equal(settings.data.weatherEffects,'auto');
  }
});

// Run the actual Weather renderer with particle/texture adapters; no WebGL is simulated.
function weatherB() {
  class Vec { constructor(x=0,y=0,z=0) { this.set(x,y,z); } set(x,y,z) { Object.assign(this,{x,y,z}); } static Zero() { return new Vec(); } }
  class Color { constructor(){} set(){} }
  class Particle { constructor(){ this.color1=new Color();this.color2=new Color();this.colorDead=new Color(); } start(){} addSizeGradient(){} }
  return {Vector3:Vec,Color4:Color,ParticleSystem:Particle,NoiseProceduralTexture:class {},Texture:class {},RawTexture:class {update(){}},Engine:{}};
}
test('T-033 renderer: ẩn mưa vẫn tưới thật; mưa hình ảnh còn sót khi trời nắng không tưới', async () => {
  const B=weatherB(), {createWeather}=await renderModule('../src/sky/Weather.js',B);
  const make = mode => {
    const farm = new FarmState(epoch); farm.setTilled(1); farm.plantAt(1,'cai_ngot',epoch);
    const env={cloudCover:.25,rainAmt:0,snowAmt:0,wetness:0,snowCover:0,wind:1,lightLevel:1,windDir:{x:1,y:0},sunDir:{y:1}};
    let pulses=0;
    const weather=createWeather({},env,{td:{NX:2,NY:2,X0:0,Y0:0,hAt:()=>0},material:{setTexture(){}}}, {tex:{},waterAll(){throw Error('must use farm');}},
      {surfaceAt:()=>null,river:{getVerticesData:key=>key==='position'?[0,0,0]:[1]}}, {onRain(){pulses++;farm.waterAll(time);}});
    weather.set(mode); return {farm,env,weather,get pulses(){return pulses;}};
  };
  let time=epoch;
  const auto=make('auto'), sunny=make('sunny'), camera={target:{x:0,y:0,z:0}}, pos={x:0,y:0,z:0};
  for(let second=0;second<SEASON_MS/1000;second+=4) {
    time=epoch+second*1000;
    for(const s of [auto,sunny]) s.weather.update(4,camera,pos,time,epoch);
    assert.equal(auto.pulses,sunny.pulses);
    assert.deepEqual(auto.farm.exportState(),sunny.farm.exportState());
    assert.equal(auto.farm.growthAt(1,time),sunny.farm.growthAt(1,time));
  }
  assert.ok(auto.pulses>0); assert.equal(sunny.env.rainAmt,0);
  while(isRain(weatherAt(time,epoch))) time+=WEATHER_SPELL_MS;
  const pulses=auto.pulses; auto.env.rainAmt=1; auto.weather.update(4,camera,pos,time,epoch);
  assert.equal(auto.pulses,pulses,'residual visual rain cannot water');
  auto.weather.set('rain'); auto.weather.update(4,camera,pos,time,epoch); assert.equal(auto.pulses,pulses);
});

test('T-033 revision theo thay đổi, đọc/thất bại không đổi, có wallet/inventory/quest/debug/import', () => {
  let farm=new FarmState(epoch,10000);
  const change = fn => { const before=farm.revision; fn(); assert.ok(farm.revision>before); };
  const same = fn => { const before=farm.revision; fn(); assert.equal(farm.revision,before); };
  same(()=>{farm.getTile(1);farm.growthAt(1,epoch);farm.refreshQuests(epoch);farm.exportState();farm.plantAt(1,'cai_ngot',epoch);});
  change(()=>farm.setTilled(1)); same(()=>farm.setTilled(1)); change(()=>farm.plantAt(1,'cai_ngot',epoch));
  change(()=>farm.waterAll(epoch+4000)); change(()=>farm.waterAt(1,epoch+5000));
  change(()=>farm.wallet.add({coins:1})); same(()=>farm.wallet.add({coins:0}));
  change(()=>farm.inventory.add('rau',1)); change(()=>farm.inventory.setCapacity('rau',200));
  same(()=>farm.inventory.spend('rau',1000)); same(()=>farm.inventory.setCapacity('rau',200));
  change(()=>farm.debugSetLevel(2)); change(()=>farm.debugCompleteQuests()); same(()=>farm.debugCompleteQuests());
  change(()=>farm.claimQuest(farm.questList()[0].id,epoch+10000));
  change(()=>farm.changeQuest(farm.questList()[0].id,epoch+11000));
  change(()=>farm.removeTile(1)); same(()=>farm.removeTile(1));
  change(()=>farm.refreshQuests(epoch+3*SEASON_MS));
  const snapshot=farm.exportState(); farm=FarmState.importState(snapshot,{now:epoch+3*SEASON_MS});
  assert.equal('revision' in snapshot,false); same(()=>farm.refreshQuests(epoch+3*SEASON_MS));
  change(()=>farm.setTilled(2));
});

test('T-033 refreshFarm bỏ lượt trùng; thời gian, mùa/độ ướt/production và đổi farm/world vẫn cập nhật', () => {
  let farm = new FarmState(epoch), world = 0; const calls={};
  const method = id => (...args) => { calls[id]=(calls[id]??0)+1; };
  const bindings={tiles:{syncFarm:method('tiles')},cropView:{update:method('crops')},sprinklerView:{update:method('sprinklers')},animalView:{update:method('animals')},farmHud:{update:method('hud')},ui:{updateItems:method('items')},marketPanel:null,questPanel:{update:method('quests')},processingPanel:null,buildingLabels:{update:method('labels')},occupancy:{},updateTileStatus:method('status'),updateTractorHud:method('tractor')};
  const refresh=Function('getFarm','getWorld',...Object.keys(bindings), `let lastFarm=null,lastRevision=-1,lastWorldRevision=-1,lastFarmTime=-Infinity;
    ${functionSource(read('../src/game/main.js'),'refreshFarm').replace('farm.refreshQuests(now);','const farm=getFarm(), farmWorldRevision=getWorld(); farm.refreshQuests(now);')}; return refreshFarm;`)(()=>farm,()=>world,...Object.values(bindings));
  refresh(epoch);const initial={...calls};for(let i=0;i<100;i++)refresh(epoch);assert.deepEqual(calls,initial);
  refresh(epoch+1000);assert.equal(calls.hud,2);assert.equal(calls.crops,2);assert.equal(calls.labels,2);assert.equal(calls.sprinklers,1);assert.equal(calls.items,1);
  farm.setTilled(1);refresh(epoch+1000);assert.equal(calls.sprinklers,2);
  world++;refresh(epoch+1000);assert.equal(calls.sprinklers,3);
  farm=FarmState.importState(farm.exportState(),{now:epoch+1000});refresh(epoch+1000);assert.equal(calls.sprinklers,4);
  refresh(epoch+SEASON_MS);assert.equal(calls.hud,6);refresh(epoch);assert.equal(calls.hud,7);
});

test('T-033 CropView chỉ cập nhật instance khi đổi giai đoạn/state/địa hình/asset', async () => {
  const { treeStage } = await import('../src/systems/farming/perennials.ts');
  const { wildTreeOffset, wildTreeVariation } = await import('../src/systems/farming/wildTrees.ts');
  const source=read('../src/world/CropView.js');
  const factorySource=functionSource(source,'createCropView');
  let updates=0, last=[];
  const create = Function('createFarmInstances','treeStage','wildTreeOffset','wildTreeVariation','plantStage','createRipenessMarkers','ripenessMarker','getPlant','showRipenessMarker', `${factorySource};return createCropView;`)
    (()=>({update(entries){updates++;last=entries;}}),treeStage,wildTreeOffset,wildTreeVariation,p=>p>=1?3:p>=.5?2:p>0?1:0,()=>({update(){}}),()=> 'unripe',()=>({requiredLevel:1}),()=>true);
  const farm=new FarmState(epoch);farm.setTilled(1);farm.plantAt(1,'cai_ngot',epoch);
  const stages=[{name:'seed'},{name:'small'},{name:'half'},{name:'ripe'}];let loaded=true,height=0;
  const view=create({}, {NX:100,cellCenter:(c,r)=>[c+.5,r+.5],hAt:()=>height},{}, {get:()=>loaded?{kind:'crop',sources:stages}:null,ensure(){}});
  view.update(farm,epoch); assert.equal(updates,1);assert.equal(last[0].source,stages[0]);
  view.update(farm,epoch);assert.equal(updates,1);
  view.update(farm,epoch+1000);assert.equal(updates,2);assert.equal(last[0].source,stages[1]);
  const previous=last[0]; view.update(farm,epoch+2000);assert.equal(updates,2);
  view.update(farm,epoch+150000);assert.equal(updates,3);assert.equal(last[0].source,stages[2]);assert.equal(previous.source,stages[1]);
  height=2;view.update(farm,epoch+150000,1);assert.equal(last[0].y,2);
  loaded=false;view.update(farm,epoch+150000,2);assert.equal(last.length,0);
  loaded=true;view.update(farm,epoch+150000,3);assert.equal(last.length,1);
  farm.removeTile(1);view.update(farm,epoch+150000,3);assert.equal(last.length,0);
});

test('T-033 nhãn cây hoang khóa chỉ hiện trong 15m hoặc đúng ô đang trỏ', async () => {
  const oldDocument=globalThis.document, oldWindow=globalThis.window, oldResize=globalThis.ResizeObserver;
  const nodes=[];
  globalThis.document={createElement:()=>({hidden:true,style:{},appendChild(node){nodes.push(node);},remove(){}})};
  globalThis.window={addEventListener(){},removeEventListener(){}};globalThis.ResizeObserver=class {observe(){}disconnect(){}};
  class Vec {set(x,y,z){Object.assign(this,{x,y,z});}static TransformCoordinatesToRef(a,v,out){out.set(0,0,1);}static ProjectToRef(a,i,t,v,out){out.set(100,100,.5);}}
  try {
    const {createBuildingLabels}=await renderModule('../src/ui/buildingLabels.js',{Vector3:Vec,Matrix:{Identity:()=>({})},Viewport:class {}});
    const labels=createBuildingLabels({getTransformMatrix(){}},{after(){},getBoundingClientRect:()=>({width:500,height:500,left:0,top:0})}, {NX:100,cellCenter:()=>[20,0],hAt:()=>0});
    const {PERENNIALS}=await import('../src/systems/farming/data.ts');
    const plant=PERENNIALS.find(p=>p.kind==='tree'&&p.requiredLevel>1);
    labels.update({objects:[]},{level:1,wildTreeList:()=>[{id:20,plantId:plant.id,dug:false}]},epoch);
    const node=nodes.at(-1),camera={minZ:.1,viewport:{toGlobalToRef(){}},getViewMatrix(){}};
    labels.project(camera,{x:0,z:0},null);assert.equal(node.hidden,true);
    labels.project(camera,{x:5,z:0},null);assert.equal(node.hidden,false);
    labels.project(camera,{x:4.99,z:0},null);assert.equal(node.hidden,true);
    labels.project(camera,{x:0,z:0},{c:20,r:0});assert.equal(node.hidden,false);
    labels.project(camera,{x:0,z:0},{c:21,r:0});assert.equal(node.hidden,true);
    labels.dispose();
  }finally{globalThis.document=oldDocument;globalThis.window=oldWindow;globalThis.ResizeObserver=oldResize;}
});


test('T-033 Sky palette tái dùng màu, giữ nội suy ở các mốc và biên', () => {
  let allocated=0;
  class Color {
    constructor(r=0,g=0,b=0){allocated++;Object.assign(this,{r,g,b});}
    static LerpToRef(a,b,t,out){for(const key of ['r','g','b'])out[key]=a[key]+(b[key]-a[key])*t;}
  }
  const code=read('../src/sky/Sky.js');
  const start=code.indexOf('const C3 ='),end=code.indexOf('export function createSky');
  const {palette,KEYS}=Function('B',`${code.slice(start,end)};return {palette,KEYS};`)({Color3:Color});
  const out=Array.from({length:6},()=>new Color()),before=allocated;
  for(let i=-100;i<=100;i++) {
    const e=i/100;palette(e,out);
    let a=KEYS[0],b=KEYS[0],t=0;
    if(e>=KEYS.at(-1)[0])a=b=KEYS.at(-1);
    else for(let k=0;k<KEYS.length-1;k++)if(e>=KEYS[k][0]&&e<=KEYS[k+1][0]){a=KEYS[k];b=KEYS[k+1];t=(e-a[0])/(b[0]-a[0]);break;}
    t=t*t*(3-2*t);
    out.forEach((color,k)=>{for(const key of ['r','g','b'])assert.equal(color[key],a[k+1][key]+(b[k+1][key]-a[k+1][key])*t);});
  }
  assert.equal(allocated,before);
});
