import './helpers/audioStub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const marker = (source, text, from = 0) => { const index = source.indexOf(text, from); assert.ok(index >= 0, `Không tìm thấy mốc: ${text}`); return index; };
import { readFileSync } from 'node:fs';
import { EventBus } from '../src/core/eventBus.ts';
import { HeldWorkPointer, WorkQueue, walkDestination } from '../src/game/workQueue.ts';
import { TouchPlacement } from '../src/game/touchPlacement.ts';

// Chạy các handler của entry thật; giả biên DOM/picking và mốc hoạt ảnh.
// Không thay thế kiểm tra hình ảnh/camera trên trình duyệt.
const main = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
const between = (start, end) => main.slice(marker(main, start), marker(main, end, marker(main, start)));
const toolSource = between('  let tool = T.HOE', '  const chooseTool =');
const actionsSource = between("  const touchActions = document.createElement", '  const hl =');
const tapSource = between('  const previewAtPointer =', '  let holdT =');
const applySource = between('  const walkHoldTool =', '  function executeTool(');

function setup() {
  class Element {
    hidden = false; attributes = {}; listeners = {};
    append() {} appendChild() {} setAttribute(key, value) { this.attributes[key] = value; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    dispatch(type, event = {}) { for (const fn of this.listeners[type] ?? []) fn({ preventDefault() {}, pointerId: 1, ...event }); }
  }
  const bus = new EventBus(), effects = [], ghost = { enabled: false,
    setEnabled(on) { this.enabled = on; }, isEnabled() { return this.enabled; } };
  const input = { enabled: true, mode: 'touch', pointer: { x: 4.5, y: 6.5, overCanvas: true },
    down: () => false, setTouchInteraction(value) { this.interaction = value; } };
  let impact, done, failures = 0;
  const work = new WorkQueue({position:()=>({x:1,z:1}),speed:()=>0,move(){},face(){},facing:()=>true,
    perform(name, hit, end) { impact = hit; done = end; },cancel(){}}, {approach:()=>true}, () => failures++);
  const nodes = new Map();
  const $ = id => { if (!nodes.has(id)) nodes.set(id, new Element()); return nodes.get(id); };
  $('itemSel').value = 'bench'; $('brush').value = '0'; $('surfSel').value = '0';
  const occupancy = {items:{bench:{id:'bench',footprint:[2,1]}},at:()=>null,canPlace:()=>true,
    footprint: (item, rot) => rot % 2 ? [...item.footprint].reverse() : item.footprint};
  const td = { NX:100,X0:0,Y0:0,idx:(c,r)=>r*100+c,inside:()=>true,zoneAt:()=>0 };
  const scene = {pick:()=>null}, panels = { opened: [], open(id) { this.opened.push(id); } };
  const ui = {selectTool(){}};
  const farm = {canFeed:true,isWildTree:()=>false};
  const create = new Function('deps', `
    const {bus,input,ghost,work,$,occupancy,td,ui,farm,effects,TouchPlacement,HeldWorkPointer,walkDestination,Element,scene,panels}=deps;
    const FEATURES={animals:false,processing:false};
    const document={createElement:()=>new Element()};
    const cam={};
    const T={HOE:1,SEED:3,PLACE:10,REMOVE:11,MOVE:14,FEED:12,PAINT:9};
    const heldPointer=new HeldWorkPointer(), heldCells=new Set();
    const isShape=t=>t>=5&&t<=7, tiles={unlock:0}, plantAssets={ensure:()=>Promise.resolve({})};
    const farmHud={selectedSeed:()=>null}, TOOL_ANIM={1:'Hoe',10:'Build'};
    const vehicle={driving:false}, teleport={active:false}, TELEPORT_POST={id:'post'}, FUEL_STATION={id:'fuel'};
    const getProcessingBuilding=()=>null, toast=()=>{};
    let storedTreeIndex=null;
    const workMarkers={update(){}}, cancelWork=()=>{work.cancel();heldCells.clear();heldPointer.reset();};
    let cancelTouchPlacement=()=>{}, cancelItemMove, rot=0, hover=null, hoverTool=null, hoverC=NaN, hoverR=NaN;
    const player={position:{x:0,z:0},facing:0}, updateDebugToggleLocation=()=>{};
    const pickGround=(p=input.pointer)=>p.overCanvas===false?null:({x:p.x,z:p.y});
    function updateGhost(){ghost.setEnabled(!!placement.preview);}
    function updateHover(){
      const p=placement.preview;
      const c=p?p.c:Math.floor(input.pointer.x), r=p?p.r:Math.floor(input.pointer.y);
      const [w,h]=tool===T.PLACE?occupancy.footprint(occupancy.items.bench,rot):[1,1];
      hoverC=c; hoverR=r; hover={c:c-Math.floor((w-1)/2),r:r-Math.floor((h-1)/2),x:c+.5,z:r+.5};
      updateGhost();
    }
    const executeTool=job=>effects.push(job);
    ${toolSource}
    ${actionsSource}
    ${applySource}
    ${tapSource}
    return {setTool,placement,confirm:()=>confirmButton.onclick(),rotate:()=>rotateButton.onclick(),
      cancel:()=>cancelButton.onclick(),toolButton,
      get barHidden(){return placementBar.hidden;},get tool(){return tool;},
      moveObject(obj){setTool(T.PLACE);movingObject=obj;rot=obj.rot;},
      cancelPreview:()=>cancelTouchPlacement()};
  `);
  const api = create({bus,input,ghost,work,$,occupancy,td,ui,farm,effects,TouchPlacement,HeldWorkPointer,walkDestination,Element,scene,panels});
  return {api,input,work,ghost,effects,scene,panels,$,
    tap(x=4.5,y=6.5,fromStick=false) { Object.assign(input.pointer,{x,y}); bus.emit('input:tap',{x,y,fromStick}); },
    drag(x,y) { Object.assign(input.pointer,{x,y}); input.interaction.move(); },
    hit() { work.update(.02); impact?.(); done?.(); }, failures:()=>failures };
}

test('entry cảm ứng: chạm đồ chỉ xem trước, kéo trên ghost đổi ô, xoay, ✓ mới xếp việc đúng hướng', () => {
  const s = setup(); s.api.setTool(10); s.tap();
  assert.deepEqual(s.api.placement.preview, {c:4,r:6,rot:0});
  assert.equal(s.ghost.enabled,true); assert.equal(s.api.barHidden,false);
  assert.equal(s.work.pending.length,0); assert.deepEqual(s.effects,[]);
  assert.equal(s.input.interaction.wants(4.5,6.5),true);
  assert.equal(s.input.interaction.wants(9.5,10.5),false);
  s.input.interaction.start(); s.drag(8.5,9.5); s.input.interaction.end(false);
  s.api.rotate(); assert.deepEqual(s.api.placement.preview,{c:8,r:9,rot:1});
  s.api.confirm(); s.api.confirm();
  assert.equal(s.api.barHidden,true); assert.equal(s.work.pending.length,1); assert.deepEqual(s.effects,[]);
  s.hit(); assert.equal(s.effects.length,1);
  assert.equal(s.effects[0].tool,10); assert.equal(s.effects[0].rot,1);
  assert.deepEqual(s.effects[0].hover,{c:8,r:9,x:8.5,z:9.5});
});

test('vùng cần: cuốc/gieo/đặt đồ không làm việc ô; tay không vẫn đi tới', () => {
  const s = setup();
  for (const tool of [1,3,10,12]) {
    s.api.setTool(tool); s.tap(4.5,6.5,true);
    assert.equal(s.work.pending.length,0); assert.equal(s.api.placement.preview,null);
    assert.equal(s.api.barHidden,true);
  }
  s.api.setTool(0); s.tap(4.5,6.5,true);
  assert.equal(s.work.pending.length,1); assert.equal(s.work.pending[0].walkOnly,true);
  assert.deepEqual(s.effects,[]);
});

test('Đặt đồ chưa chọn món mở picker, không hiện ✓⟳✕ và không xếp việc', () => {
  const s = setup(); s.$('itemSel').value=''; s.api.setTool(10); s.tap();
  assert.deepEqual(s.panels.opened,['itemPanel']);
  assert.equal(s.api.placement.preview,null); assert.equal(s.api.barHidden,true);
  s.api.confirm(); assert.equal(s.work.pending.length,0); assert.deepEqual(s.effects,[]);
  s.api.moveObject({id:42,rot:0,item:{id:'bench',footprint:[2,1]}}); s.tap();
  assert.ok(s.api.placement.preview); // di chuyển đồ đã mua không phụ thuộc picker
});

test('entry cảm ứng: ✕/đổi công cụ/mở bảng không xếp việc; xem trước lại cùng ô hiện ghost', () => {
  for (const cancel of [s=>s.api.cancel(),s=>s.api.setTool(1),s=>s.api.cancelPreview()]) {
    const s=setup(); s.api.setTool(10); s.tap(); cancel(s); s.api.confirm();
    assert.equal(s.api.placement.preview,null); assert.equal(s.work.pending.length,0); assert.deepEqual(s.effects,[]);
    s.api.setTool(10); s.tap(); assert.equal(s.ghost.enabled,true);
  }
});

test('entry cảm ứng: kéo từ thân/mái bóng mờ giữ độ lệch điểm nắm, không nhảy sang ô ray dưới mái', () => {
  const s=setup(); s.api.setTool(10); s.tap();
  s.scene.pick = () => ({hit:true});
  Object.assign(s.input.pointer,{x:10.5,y:6.5});
  assert.equal(s.input.interaction.wants(10.5,6.5),true);
  s.input.interaction.start(); s.drag(11.5,6.5); s.input.interaction.end(false);
  assert.deepEqual(s.api.placement.preview,{c:5,r:6,rot:0}); assert.equal(s.work.pending.length,0);
});

test('entry cảm ứng: di chuyển đồ giữ ID/hướng qua preview và ✓, hủy giữ nguyên vật', () => {
  const s=setup(), obj={id:42,rot:3,item:{id:'bench',footprint:[2,1]}};
  s.api.moveObject(obj); s.tap(7.5,8.5); assert.equal(s.work.pending.length,0);
  assert.equal(s.api.placement.preview.rot,3); s.api.confirm(); s.hit();
  assert.equal(s.effects[0].movingObject,obj); assert.equal(s.effects[0].rot,3);
  s.api.moveObject(obj); s.tap(); s.api.cancel(); s.api.confirm();
  assert.equal(s.effects.length,1); assert.equal(s.api.tool,14);
});

test('entry cảm ứng T-051: chạm cuốc/tay không đi qua đường apply; không còn nút Làm, kéo canvas không làm ô', () => {
  const s=setup(); s.api.setTool(1); s.tap();
  assert.equal(s.work.pending.length,1); s.hit(); assert.equal(s.effects[0].tool,1);
  s.tap(8.5,6.5); assert.equal(s.work.pending.length,1); assert.equal(s.work.pending[0].x,8.5); // chạm ô khác: xếp thêm việc
  s.api.setTool(0); s.tap(); assert.equal(s.work.pending[0].walkOnly,true);
  assert.equal(s.api.toolButton.textContent,'✋');
  assert.equal(s.input.interaction.wants(4.5,6.5),false); // kéo canvas để xoay camera, không làm ô
});
