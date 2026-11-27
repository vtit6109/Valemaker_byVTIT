import test from 'node:test';
import assert from 'node:assert/strict';
const marker = (source, text, from = 0) => { const index = source.indexOf(text, from); assert.ok(index >= 0, `Không tìm thấy mốc: ${text}`); return index; };
import { readFileSync } from 'node:fs';
import { createTouchHUD } from '../src/ui/touchHUD.js';
import { EventBus } from '../src/core/eventBus.ts';

// Kiểm hành động/ẩn hiện và vòng đời DOM, không giả lập layout trình duyệt.
function environment(run) {
  const previous = { document: globalThis.document, window: globalThis.window };
  class Node extends EventTarget {
    children = []; parent = null; hidden = false; attributes = {}; textContent = '';
    classList = { values: new Set(), toggle(name, on) { on ? this.values.add(name) : this.values.delete(name); } };
    appendChild(child) { child.remove(); this.children.push(child); child.parent = this; return child; }
    append(...children) { children.forEach(child => this.appendChild(child)); }
    remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
    contains(child) { return child === this || this.children.some(node => node.contains(child)); }
    setAttribute(key, value) { this.attributes[key] = value; }
    getAttribute(key) { return this.attributes[key]; }
    options = [{ textContent: 'A' }, { textContent: 'B' }, { textContent: 'C' }]; selectedIndex = 0;
    get selectedOptions() { return [this.options[this.selectedIndex]]; }
  }
  const body = new Node(), win = new EventTarget(), nodes = new Map();
  const find = id => {
    const visit = node => node.id === id ? node : node.children.map(visit).find(Boolean);
    return nodes.get(id) ?? visit(body);
  };
  for (const id of ['gameUI','hudBR','toolContext','touchWorkActions','panelActions','surfSel','brush']) {
    const node = new Node(); node.id = id; nodes.set(id,node); body.appendChild(node);
  }
  globalThis.document = { body, getElementById: find, createElement: () => new Node() };
  globalThis.window = win;
  const input = { mode: 'touch', enabled: true }, bus = new EventBus(), calls = [], actions = [];
  let state = { tool:1, preview:false, driving:false, tractor:false, feed:false, processing:false, fuel:false, emotes:true };
  const hud = createTouchHUD({ input,bus,readContext:()=>state,onMenu:()=>calls.push('menu'),
    feed:()=>calls.push('feed'),processing:()=>calls.push('processing'),fuel:()=>calls.push('fuel') });
  bus.on('input:action', ({action})=>actions.push(action));
  try { run({$,input,bus,calls,actions,body,hud,win,setState:next=>{state={...state,...next};hud.update();}}); }
  finally {
    hud.dispose();
    for (const key of ['document','window']) {
      if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key];
    }
  }
  function $(id) { return find(id); }
}

test('HUD cảm ứng: context ẩn/hiện, dùng bus hành động và change select hiện có', () => environment(e => {
  for (const id of ['rotate','surface','brush','feed','processing','tractor','fuel']) assert.equal(e.$(`touch-${id}`).hidden,true);
  e.setState({tool:9,tractor:true,feed:true,processing:true,fuel:true});
  for (const id of ['surface','brush','feed','processing','tractor','fuel']) assert.equal(e.$(`touch-${id}`).hidden,false);
  let changes=0; e.$('brush').addEventListener('change',()=>changes++);
  e.$('touch-brush').onclick(); assert.equal(e.$('brush').selectedIndex,1); assert.equal(changes,1);
  e.$('touch-feed').onclick(); e.$('touch-processing').onclick(); e.$('touch-fuel').onclick();
  assert.deepEqual(e.calls,['feed','processing','fuel']);
  e.$('touch-tractor').onclick(); e.setState({tool:10,canRotate:true,preview:false,driving:true,emotes:false});
  assert.equal(e.$('touch-tractor').textContent,'🚜 Xuống xe');
  e.$('touch-rotate').onclick(); assert.deepEqual(e.actions,['tractorToggle','rotate']);
  e.setState({preview:true}); assert.equal(e.$('touch-rotate').hidden,true);
  e.setState({tool:1,driving:false,tractor:false,feed:false,fuel:false,processing:false});
  assert.equal(e.$('touch-tractor').hidden,true); assert.equal(e.$('touch-feed').hidden,true);
}));

test('menu/cử chỉ thu gọn, đổi mode/mở bảng đóng menu và không gọi nút khi input bị khóa', () => environment(e => {
  const menu=e.$('farmMenuToggle'); assert.ok(e.$('hudBR').contains(menu)); menu.onclick();
  assert.equal(menu.getAttribute('aria-expanded'),'true'); assert.deepEqual(e.calls,['menu']);
  e.$('panelActions').dispatchEvent(new Event('click'));
  assert.equal(menu.getAttribute('aria-expanded'),'false');
  e.$('touch-emotes').onclick(); assert.equal(e.$('touchEmotes').hidden,false);
  e.$('touchEmotes').children[0].onclick(); assert.deepEqual(e.actions,['sit']);
  assert.equal(e.$('touchEmotes').hidden,true);
  e.$('touch-emotes').onclick(); e.$('touchEmotes').children[1].onclick(); assert.deepEqual(e.actions,['sit','wave']);
  menu.onclick(); e.input.mode='mouse'; e.bus.emit('input:mode',{mode:'mouse'});
  // T-050: ☰ Menu cũng dùng trên PC; đổi mode chỉ đóng menu, ẩn context cảm ứng và nút Cử chỉ.
  assert.equal(menu.hidden,false); assert.equal(menu.getAttribute('aria-expanded'),'false');
  assert.equal(e.$('touchContextActions').hidden,true); assert.equal(e.$('touch-emotes').hidden,true);
  assert.ok(e.$('panelActions').contains(e.$('touch-emotes'))); // Cử chỉ nằm trong Menu
  menu.onclick(); e.hud.update(); assert.equal(menu.getAttribute('aria-expanded'),'true'); // PC: update không tự đóng
  menu.onclick();
  e.input.mode='touch'; e.input.enabled=false; e.hud.update();
  e.$('touch-rotate').onclick(); assert.deepEqual(e.actions,['sit','wave']);
  e.hud.dispose(); assert.equal(e.$('touchDock'),undefined);
  assert.ok(e.$('gameUI').contains(e.$('touchWorkActions'))); // giữ T-046 khi dọn HUD
}));

test('chạm đúp không zoom trang khi touch, ô nhập và chế độ chuột giữ hành vi trình duyệt', () => environment(e => {
  const doubleTap=editable=>{
    const event=new Event('dblclick',{cancelable:true});
    Object.defineProperty(event,'target',{value:{closest:()=>editable?{}:null}});
    e.win.dispatchEvent(event); return event.defaultPrevented;
  };
  assert.equal(doubleTap(false),true); assert.equal(doubleTap(true),false);
  e.input.mode='mouse'; assert.equal(doubleTap(false),false);
}));

const main=readFileSync(new URL('../src/game/main.js',import.meta.url),'utf8');
const contextSource=main.slice(marker(main, '  let feedTarget ='),marker(main, '  const touchHUD ='));
test('context entry thật: cấp máy kéo, khoảng cách máy/trạm và thức ăn đổi theo trạng thái', () => {
  const farm={level:1,canFeed:true,canFeedAt:(id,now)=>{ assert.equal(id,0); assert.equal(now,1000); return true; }};
  const vehicle={driving:false}, player={controllable:true}, objects=[];
  const read=new Function('deps', `
    const {farm,vehicle,player,objects}=deps;
    const FEATURES={animals:false,processing:false};
    const actorPosition=()=>({x:0,z:0}), gameNow=()=>1000, occupancy={objects,items:{}}, $=()=>({value:''});
    const td={X0:0,Y0:0,inside:(c,r)=>c===0&&r===0,idx:()=>0};
    const getProcessingBuilding=id=>id==='mill', processingDistance=obj=>obj.distance;
    const FUEL_STATION={id:'fuel',reach:3}, TRACTOR={requiredLevel:2}, B={Vector3:{Distance:(_actor,p)=>p.distance}}, WORK_REACH=1.4;
    let tool=9, placement={preview:null}, movingObject=null;
    ${contextSource}
    return readTouchContext;
  `)({farm,vehicle,player,objects});
  let state=read(); assert.equal(state.tractor,false); assert.equal(state.feed,false);
  farm.level=2; objects.push({item:{id:'mill'},mesh:{},distance:1.9},{item:{id:'fuel'},mesh:{position:{distance:2.5}}});
  state=read(); assert.equal(state.tractor,true); assert.equal(state.processing,false); assert.equal(state.fuel,true); // T-055: đi bộ cũng nạp trong 3 m như tractor.ts
  vehicle.driving=true; state=read(); assert.equal(state.fuel,true); assert.equal(state.feed,false); assert.equal(state.emotes,false);
  objects[0].distance=2.1; objects[1].mesh.position.distance=3.1; state=read();
  assert.equal(state.processing,false); assert.equal(state.fuel,false);
  vehicle.driving=false; farm.canFeedAt=()=>false; assert.equal(read().feed,false);
  farm.canFeedAt=()=>true; farm.canFeed=false; assert.equal(read().feed,false);
});

test('T-050: nút Test nằm trong ☰ Menu ở cả PC và cảm ứng', () => environment(e => {
  const debugToggle=document.createElement('button'); debugToggle.id='debugToggle';
  const source=main.slice(marker(main, '  function updateDebugToggleLocation()'),marker(main, '  if (import.meta.env.MODE === \'development\''));
  const relocate=new Function('input','debugToggle','$','document',`${source}; return updateDebugToggleLocation;`)(e.input,debugToggle,e.$,document);
  e.input.mode='mouse'; relocate(); assert.equal(debugToggle.parent,e.$('panelActions'));
  e.input.mode='touch'; relocate(); assert.equal(debugToggle.parent,e.$('panelActions'));
}));
