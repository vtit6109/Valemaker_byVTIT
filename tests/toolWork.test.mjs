import test from 'node:test';
import assert from 'node:assert/strict';
const marker = (source, text, from = 0) => { const index = source.indexOf(text, from); assert.ok(index >= 0, `Không tìm thấy mốc: ${text}`); return index; };
import { readFileSync } from 'node:fs';
import { edgeDistance, HeldWorkPointer, WorkQueue, walkDestination, WORK_REACH } from '../src/game/workQueue.ts';

// Chạy đường apply/giữ E của entry thật (main.js); giả biên DOM/picking.
const mainSource = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
const applySource = mainSource.slice(marker(mainSource, '  const walkHoldTool ='), marker(mainSource, '  function executeTool('));
const cancelSource = mainSource.slice(marker(mainSource, '    if ((manualMove.x || manualMove.y || !input.enabled'), marker(mainSource, '    work.update(dt);', marker(mainSource, '    if ((manualMove.x || manualMove.y || !input.enabled')));
const holdSource = mainSource.slice(marker(mainSource, '    if (!input.enabled) { holdT = 0; }'), marker(mainSource, '    workMarkers.update();', marker(mainSource, '    if (!input.enabled) { holdT = 0; }')));
function mainTools(tool = 1) {
  const keys = new Set(['useToolHold']), pressed = new Set(), ensured = [], effects = [];
  let impact, done;
  const work = new WorkQueue({ position:()=>({x:1.75,z:2.5}), speed:()=>0, move(){}, face(){}, facing:()=>true,
    perform(name,hit,end){impact=hit;done=end;}, cancel(){} }, {approach:()=>true}, ()=>{});
  const s = {
    T: {HOE:1,CLEAR:4,SEED:3,DIG:5,RAISE:6,FLATTEN:7,PAINT:9,PLACE:10,REMOVE:11,MOVE:14}, tool,
    input: {enabled:true, pointer:{x:100,y:100,overCanvas:true}, down:a=>keys.has(a), pressed:a=>pressed.has(a)},
    teleport:{active:false}, vehicle:{driving:false}, manualMove:{x:0,y:0}, player:{position:{x:1.75,z:2.5}},
    hover:{c:3,r:2,x:3.5,z:2.5}, heldPointer:new HeldWorkPointer(), heldCells:new Set(),
    farm:{isWildTree:()=>false}, storedTreeIndex:null,
    occupancy:{at:()=>null}, td:{NX:100,idx:(c,r)=>r*100+c,X0:0,Y0:0,inside:()=>true,zoneAt:()=>0}, tiles:{unlock:0},
    work, workMarkers:{update(){}}, TOOL_ANIM:{1:'Hoe',3:'Plant',5:'Dig',6:'Dig',7:'Dig'},
    plantAssets:{ensure(seed){ensured.push(seed);return Promise.resolve({});}},
    farmHud:{selectedSeed:()=> 'carrot'}, $:()=>({value:'0'}), isShape:t=>t>=5&&t<=7,
    executeTool:job=>effects.push(job), getProcessingBuilding:()=>null,
  };
  s.apply = new Function('s', `
    const {T, tool, input, teleport, vehicle, occupancy, td, tiles, work, workMarkers, heldCells,
      plantAssets, farmHud, $, isShape, executeTool, getProcessingBuilding, TOOL_ANIM, farm, storedTreeIndex} = s;
    const FEATURES={animals:false,processing:false};
    const hover=s.hover, movingObject=null, rot=0;
    const {walkDestination, cancelWork, toast, player, edgeDistance, WORK_REACH} = s;
    const TELEPORT_POST={id:'teleport_post'}, FUEL_STATION={id:'fuel_station'};
    ${applySource}
    return apply;
  `)(Object.assign(s, {
    walkDestination, edgeDistance, WORK_REACH, cancelWork: () => work.cancel(), toast: () => {},
  }));
  const tick = new Function('s', `
    const {T, input, vehicle, manualMove, heldPointer, heldCells, tool, isShape, apply}=s;
    let holdT=0, suppressHeld=false, hover=null, tractorHeldKey=null, tractorHolding=false;
    const HOLD_REPEAT=0.12, tractorHeld={count:0,warned:false};
    const walkHoldTool=t=>t>=T.HOE&&t<=T.CLEAR; let walkHeldWarned=false;
    const updateHover=()=>{hover=s.hover;};
    return dt=>{${holdSource}};
  `)(s);
  return {s,tick,keys,pressed,ensured,effects,hit:()=>impact?.(),done:()=>done?.()};
}
test('main: giữ E đứng chuột chỉ nhận một đích khi camera đi, rê đủ 3 px mới xếp ô mới', () => {
  const {s,tick,keys} = mainTools(); tick(.13);
  for (let c=4;c<10;c++) { s.hover={c,r:2,x:c+.5,z:2.5}; tick(.13); }
  assert.equal(s.work.pending.length, 1); assert.equal(s.work.pending[0].x, 3.5);
  s.input.pointer.x+=2; tick(.13); assert.equal(s.work.pending.length, 1);
  s.input.pointer.y+=3; tick(.13); assert.equal(s.work.pending.length, 2);
  s.work.pending.length=0; s.hover={c:3,r:2,x:3.5,z:2.5}; s.input.pointer.x+=4; tick(.13);
  assert.equal(s.work.pending.length, 0); // heldCells vẫn chặn ô cũ của công cụ thường
  keys.clear(); tick(.13); keys.add('useToolHold'); tick(.13); assert.equal(s.work.pending.length, 1);
});
test('T-072: giữ E khi đi làm từng ô trước mặt trong tầm, không xếp đường đi', () => {
  const {s,tick,effects} = mainTools();
  s.input.mouseLook = true; s.manualMove.x = 1;
  for (let c = 3; c < 7; c++) {
    s.player.position.x = c - 1.25;
    s.hover = {c,r:2,x:c+.5,z:2.5};
    tick(.13); tick(.13);
  }
  assert.deepEqual(effects.map(job => job.hover.c), [3,4,5,6]);
  assert.equal(s.work.pending.length, 0);
  s.hover = {c:20,r:2,x:20.5,z:2.5}; tick(.13);
  assert.equal(effects.length, 4);
});

test('T-072: bắt đầu đi sau mốc chạm không làm lại ô đang phát hoạt ảnh', () => {
  const f = mainTools(), {s,tick} = f;
  tick(.13); s.work.update(.02); f.hit();
  assert.equal(f.effects.length, 1);
  s.manualMove.x = 1; s.input.mouseLook = true; s.player.controllable = true;
  new Function('s', `const {manualMove,input,player,vehicle,work,heldCells,heldPointer,tool,T}=s;
    const walkHoldTool=t=>t>=T.HOE&&t<=T.CLEAR, cancelWork=()=>work.cancel(); ${cancelSource}`)(s);
  tick(.13);
  assert.equal(f.effects.length, 1);
});
test('T-072: giữ E đi với Dỡ bỏ không thực hiện việc', () => {
  const {s,tick,effects} = mainTools(11);
  s.manualMove.x = 1; s.input.mouseLook = true;
  tick(.13); tick(.13);
  assert.equal(effects.length, 0); assert.equal(s.work.pending.length, 0);
});
test('T-072: lỗi khi đi giữ E chỉ báo một lần, thả E cho phép báo lại', () => {
  const source = mainSource.slice(marker(mainSource, '  let walkHeldWarned = false;'), marker(mainSource, '  function apply('));
  const messages = [];
  const report = new Function('toast', `${source} return {walkToast, reset:()=>{walkHeldWarned=false;}};`)((...args)=>messages.push(args));
  report.walkToast('', 'error'); // Tưới thành công gọi toast với lý do rỗng: không được dùng mất lượt báo
  report.walkToast('Chỉ tưới được ô đã cuốc', 'error'); report.walkToast('Sát mép nước', 'error');
  assert.equal(messages.filter(m => m[0]).length, 1); messages.length = 1; report.reset(); report.walkToast('Sát mép nước', 'error');
  assert.equal(messages.length, 2);
});
test('main: đào/đắp/san giữ E lặp cùng ô đã xong dù camera đổi hover, không nhân việc đang chạy', () => {
  for (const tool of [5,6,7]) {
    const f=mainTools(tool), {s,tick}=f;
    tick(.13); s.work.update(.02); tick(.13); assert.equal(s.work.pending.length, 0);
    f.hit(); f.done(); assert.equal(f.effects.length, 1);
    s.hover={c:9,r:2,x:9.5,z:2.5}; tick(.13); s.work.update(.02);
    f.hit(); f.done(); assert.equal(f.effects.length, 2);
    assert.deepEqual(f.effects.map(e=>e.hover), [{c:3,r:2,x:3.5,z:2.5},{c:3,r:2,x:3.5,z:2.5}]);
  }
});
test('main: gieo bắt đầu tải mô hình khi nhận việc, chưa tác động/trừ tài nguyên trước mốc', () => {
  const f=mainTools(3); f.s.apply();
  assert.deepEqual(f.ensured, ['carrot']); assert.equal(f.effects.length, 0);
  f.s.work.update(.02); assert.equal(f.effects.length, 0);
  f.hit(); f.done(); assert.equal(f.effects.length, 1); assert.equal(f.effects[0].seed, 'carrot');
});

test('main: nhấp tay không thay đích đi và không chạy đường công cụ', () => {
  const f = mainTools(0); f.keys.clear();
  f.s.work.enqueue({key:'old',x:1,z:1,bounds:{x0:1,x1:1,z0:1,z1:1},execute(){}});
  f.s.apply();
  assert.equal(f.s.work.pending.length, 1); assert.equal(f.s.work.pending[0].walkOnly, true);
  assert.deepEqual([f.s.work.pending[0].x, f.s.work.pending[0].z], [3.5, 2.5]);
  assert.deepEqual(f.effects, []);
});

test('T-070: nhấn E nhanh (1 khung hình) là làm ngay, không cần giữ đủ 0,12 s', () => {
  const {s,tick,keys} = mainTools(); keys.clear(); tick(.016);
  keys.add('useToolHold'); tick(.016);
  assert.equal(s.work.pending.length, 1);
});
test('T-070: lái máy kéo giữ E – làm 3×3 mỗi khi tâm vùng sang ô mới, không lặp chỗ vừa làm', () => {
  const {s,tick,keys} = mainTools(1); keys.clear(); tick(.016);
  const calls = []; s.vehicle.driving = true;
  const t2 = new Function('s', `
    const {T, input, vehicle, manualMove, heldPointer, heldCells, tool, isShape}=s;
    const apply=()=>s.calls.push({...hover});
    let holdT=0, suppressHeld=false, hover=null, tractorHeldKey=null, tractorHolding=false;
    const HOLD_REPEAT=0.12, tractorHeld={count:0,warned:false};
    const walkHoldTool=t=>t>=T.HOE&&t<=T.CLEAR; let walkHeldWarned=false;
    const updateHover=()=>{hover=s.hover;};
    return dt=>{${holdSource}};
  `)(Object.assign(s, { calls }));
  t2(.016); keys.add('useToolHold');
  t2(.016); t2(.13); t2(.13);
  assert.equal(calls.length, 1);
  s.hover = {c:4,r:2,x:4.5,z:2.5}; t2(.13);
  assert.equal(calls.length, 2);
  keys.clear(); t2(.016); keys.add('useToolHold'); t2(.016);
  assert.equal(calls.length, 3, 'thả E rồi nhấn lại thì làm lại được chỗ cũ');
});
test('T-070 sửa: nhấn rồi thả E trong cùng 1 khung hình (máy yếu) vẫn làm 1 lần', () => {
  const {s,tick,keys,pressed} = mainTools(); keys.clear(); tick(.016);
  pressed.add('useToolHold'); tick(.17); pressed.clear();
  assert.equal(s.work.pending.length, 1);
});

test('T-071: giữ E trên vùng không làm được chỉ báo lý do một lần mỗi lượt giữ', () => {
  const start = marker(mainSource, '        if (result.ok) audio.play(TOOL_SFX[tool]);');
  const end = marker(mainSource, '\n      } catch (error)', start);
  const feedback = new Function('result', 'tractorHolding', 'tractorHeld', 'toast', 'audio', 'TOOL_SFX', 'tool', 'message', mainSource.slice(start, end));
  const messages = [], held = { count: 0, warned: false };
  const report = result => feedback(result, true, held, (...args) => messages.push(args), { play() {} }, {}, 1, result.reason);
  const invalid = { ok: false, fuel: 20, reason: 'Chỉ tưới được ô đã cuốc' };
  report(invalid); report(invalid);
  assert.deepEqual(messages, [[invalid.reason, 'error']]);
  held.warned = false; // vòng giữ E mới sau khi thả phím
  report(invalid);
  assert.equal(messages.length, 2);
  held.warned = false;
  report({ ok: false, fuel: 0, reason: 'Hết xăng' });
  report({ ok: false, fuel: 0, reason: 'Hết xăng' });
  assert.equal(messages.length, 3);
});
