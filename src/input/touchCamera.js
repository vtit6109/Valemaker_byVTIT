// ArcRotate đã xoay một ngón + chụm. Chỉ bổ sung nghiêng theo tâm hai ngón.
export function configureTouchCamera(camera) {
  const pointers = camera.inputs.attached.pointers;
  pointers.useNaturalPinchZoom = true;
  const original = pointers.onMultiTouch;
  pointers.onMultiTouch = function (a, b, previousDistance, distance, previousCenter, center) {
    original.call(this, a, b, previousDistance, distance, previousCenter, center);
    if (a?.type !== 'touch' && a?.type !== 'pen') return;
    if (!previousCenter || !center || !previousDistance || !distance) return;
    const dy = center.y - previousCenter.y;
    // Cùng độ nhạy và cùng chiều nghiêng như kéo một ngón của ArcRotate.
    camera.movement.activeInput = true;
    camera.movement.rotationAccumulatedPixels.y -= dy / this.angularSensibilityY;
  };
  // Menu, đổi thiết bị nhập hoặc mất capture: xóa cả cặp ngón mà ArcRotate giữ.
  return () => { pointers.detachControl(); pointers.attachControl(true); };
}
