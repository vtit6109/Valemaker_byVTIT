import { FEATURES } from '../systems/features.ts';
import { getProcessingBuilding } from '../systems/processing/data.ts';
import { B } from '../engine/babylon.ts';
import { getPlant } from '../systems/farming/data.ts';
import { getBuilding } from '../systems/buildings/data.ts';

/** Reuse DOM nodes; only project ready buildings each frame. No scene geometry. */
export function createBuildingLabels(scene, canvas, td) {
  const layer = document.createElement('div');
  layer.id = 'buildingLabels';
  // Put world labels below the existing panels and dialogs in document paint order.
  canvas.after(layer);
  const labels = new Map();
  const identity = B.Matrix.Identity(), projected = new B.Vector3(), viewPosition = new B.Vector3();
  const viewport = new B.Viewport(0, 0, 0, 0);
  let rect = canvas.getBoundingClientRect();
  const resize = () => { rect = canvas.getBoundingClientRect(); };
  window.addEventListener('resize', resize);
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);

  function update(occupancy, farm, now) {
    const live = new Set();
    for (const obj of occupancy.objects) {
      const processing = getProcessingBuilding(obj.item.id), def = getBuilding(obj.item.id) ?? processing;
      if (processing && !FEATURES.processing) continue;
      const ready = processing ? farm.processingStatus(obj.c, obj.r, now)?.jobs.some(job => job.ready) : farm.buildingStatus(obj.c, obj.r, now)?.ready;
      if (!def || !ready) continue;
      live.add(obj.id);
      let label = labels.get(obj.id);
      if (!label) {
        const node = document.createElement('span');
        node.textContent = `${def.name} · ${processing ? 'Có sản phẩm · Nhấp hoặc Y để mở' : 'Sẵn sàng thu (4)'}`;
        node.className = 'buildingLabel';
        node.hidden = true;
        layer.appendChild(node);
        label = { node, anchor: new B.Vector3() };
        labels.set(obj.id, label);
      }
      obj.mesh.computeWorldMatrix(true);
      const top = obj.mesh.getBoundingInfo().boundingBox.maximumWorld.y;
      label.anchor.set(obj.mesh.position.x, top + 0.25, obj.mesh.position.z);
    }
    if (td) for (const tree of farm.wildTreeList() ?? []) {
      const def = getPlant(tree.plantId);
      if (tree.dug || farm.level >= def.requiredLevel) continue;
      const id = `wild:${tree.id}`; live.add(id);
      let label = labels.get(id);
      if (!label) {
        const node = document.createElement('span'); node.className = 'buildingLabel'; node.hidden = true;
        node.textContent = `🔒 ${def.name} · Cần cấp ${def.requiredLevel}`;
        layer.appendChild(node); label = { node, anchor: new B.Vector3(), treeId: tree.id }; labels.set(id, label);
      }
      const [x, z] = td.cellCenter(tree.id % td.NX, Math.floor(tree.id / td.NX));
      label.anchor.set(x, td.hAt(x, z) + 3.5, z);
    }
    for (const [id, label] of labels) if (!live.has(id)) { label.node.remove(); labels.delete(id); }
  }

  function project(camera, playerPosition, hover) {
    if (!labels.size) return;
    // Projection in CSS pixels handles browser zoom and engine resolution scaling.
    camera.viewport.toGlobalToRef(rect.width, rect.height, viewport);
    const view = camera.getViewMatrix(), transform = scene.getTransformMatrix();
    for (const label of labels.values()) {
      const { node, anchor } = label;
      // Locked wild trees are useful nearby or under the cursor, not across the map.
      if (label.treeId !== undefined && playerPosition && hover?.r * td.NX + hover?.c !== label.treeId &&
        (anchor.x - playerPosition.x) ** 2 + (anchor.z - playerPosition.z) ** 2 > 15 * 15) {
        if (!node.hidden) node.hidden = true;
        continue;
      }
      B.Vector3.TransformCoordinatesToRef(anchor, view, viewPosition);
      B.Vector3.ProjectToRef(anchor, identity, transform, viewport, projected);
      const hidden = viewPosition.z <= camera.minZ || projected.z < 0 || projected.z > 1 ||
        projected.x < 0 || projected.x > rect.width || projected.y < 0 || projected.y > rect.height;
      if (node.hidden !== hidden) node.hidden = hidden;
      if (!hidden) {
        const left = rect.left + projected.x, top = rect.top + projected.y;
        if (label.left !== left) { node.style.left = `${left}px`; label.left = left; }
        if (label.top !== top) { node.style.top = `${top}px`; label.top = top; }
      }
    }
  }
  return { update, project, dispose() {
    window.removeEventListener('resize', resize);
    resizeObserver.disconnect();
    layer.remove(); labels.clear();
  } };
}
