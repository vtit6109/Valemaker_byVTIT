import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { configureTouchCamera } from '../src/input/touchCamera.js';

const hook = registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('@babylonjs/') && !specifier.endsWith('.js') ? specifier + '.js' : specifier, context);
} });
let B, NullEngine;
try { ({ B, NullEngine } = await import('../src/engine/babylon.ts')); }
finally { hook.deregister(); }

function environment(run) {
  const engine = new NullEngine(), scene = new B.Scene(engine);
  const create = name => new B.ArcRotateCamera(name, -1.8, 1.05, 16, new B.Vector3(), scene);
  const camera = create('touch'), baseline = create('baseline');
  camera.panningSensibility = 0; baseline.panningSensibility = 0;
  const reset = configureTouchCamera(camera);
  try { run(camera, baseline, reset); }
  finally { engine.dispose(); }
}

test('ArcRotate thật: pinch dùng zoom sẵn có, thu/mở đổi radius theo tỉ lệ', () => environment(camera => {
  const p = camera.inputs.attached.pointers, a = { type: 'touch' }, b = { type: 'touch' };
  const center = { x: 500, y: 400 };
  p.onMultiTouch(a, b, 0, 10000, null, center);
  assert.equal(camera.radius, 16, 'bước đầu chỉ lấy mốc');
  p.onMultiTouch(a, b, 10000, 40000, center, center);
  assert.equal(camera.radius, 8);
  p.onMultiTouch(a, b, 40000, 10000, center, center);
  assert.equal(camera.radius, 16);
  p.onMultiTouch(a, null, 10000, 0, center, null);
  assert.equal(camera.radius, 16, 'thả ngón không đổi zoom hoặc chia cho 0');
}));

test('ArcRotate thật: hai ngón kéo dọc nghiêng, không pan hay xoay ngang', () => environment(camera => {
  const p = camera.inputs.attached.pointers;
  p.onMultiTouch({ type: 'touch' }, { type: 'touch' }, 10000, 10000, { x: 500, y: 400 }, { x: 500, y: 460 });
  camera._checkInputs();
  assert.ok(camera.beta < 1.05); assert.equal(camera.alpha, -1.8); assert.equal(camera.radius, 16);
  assert.deepEqual(camera.target.asArray(), [0, 0, 0]);
}));

test('ArcRotate thật: một ngón và chuột giữ cùng độ nhạy với camera cũ; reset dùng lại được', () => environment((camera, baseline, reset) => {
  for (const pointerType of ['touch', 'mouse']) {
    for (const c of [camera, baseline]) {
      const p = c.inputs.attached.pointers;
      p.onButtonDown({ button: 0, pointerType, ctrlKey: false, altKey: false, shiftKey: false });
      p.onTouch({ type: pointerType }, 30, 20);
      c._checkInputs();
    }
    assert.equal(camera.alpha, baseline.alpha); assert.equal(camera.beta, baseline.beta);
    assert.equal(camera.radius, baseline.radius);
  }
  reset();
  const radius = camera.radius;
  camera.inputs.attached.pointers.onMultiTouch({ type: 'touch' }, { type: 'touch' }, 10000, 40000, { x: 0, y: 0 }, { x: 0, y: 0 });
  assert.equal(camera.radius, radius / 2);
}));
