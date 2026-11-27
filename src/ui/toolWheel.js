// T-050: vòng chọn công cụ kiểu GTA. Dùng lại các nút #tools có sẵn (handler, trạng thái .on).
// PC: giữ phím (Tab) → rê chuột về hướng công cụ → thả phím chọn; nhấp ô cũng chọn.
// Cảm ứng: chạm nút công cụ để mở, chạm ô để chọn; hoặc giữ nút, kéo ngón tới ô rồi thả.

/** Ô theo hướng từ tâm vòng; ô 0 ở đỉnh, đi theo chiều kim đồng hồ (y màn hình hướng xuống). */
export function wheelSlot(dx, dy, count, dead = 48) {
  if (!count || Math.hypot(dx, dy) < dead) return -1;
  const turn = Math.PI * 2, angle = (Math.atan2(dx, -dy) + turn) % turn;
  return Math.round(angle / (turn / count)) % count;
}

export function createToolWheel({ root, center, label, keysOf, onOpen, onClose, onSelect }) {
  const events = new AbortController(), signal = events.signal;
  let open = false, source = null, hot = -1, slots = [], drag = null;
  const idle = () => source === 'key' ? 'Thả phím để giữ công cụ' : 'Chạm công cụ để chọn';
  function setHot(index) {
    if (hot === index) return;
    slots[hot]?.classList.remove('hot');
    hot = index;
    slots[hot]?.classList.add('hot');
    if (label) label.textContent = slots[hot]?.title ?? idle();
  }
  function layout() {
    slots = [...root.querySelectorAll('button[data-t]')].filter(button => button !== center && !button.hidden);
    // Ô nhỏ hơn khi màn hình hẹp/thấp (khớp CSS); mọi ô cách mép màn hình ≥ 20px.
    const size = Math.min(window.innerWidth, window.innerHeight) <= 560 ? 60 : 76;
    const radius = Math.max(90, Math.min(window.innerHeight / 2, window.innerWidth / 2) - size / 2 - 20);
    const r = Math.min(radius, 230);
    slots.forEach((button, i) => {
      const angle = i / slots.length * Math.PI * 2;
      button.style.transform = `translate(-50%, -50%) translate(${(Math.sin(angle) * r).toFixed(1)}px, ${(-Math.cos(angle) * r).toFixed(1)}px)`;
    });
  }
  function show(from) {
    if (open) return;
    open = true; source = from; hot = -2; layout(); setHot(-1);
    document.body.classList.add('wheel-open');
    onOpen();
  }
  function hide(select = false) {
    if (!open) return;
    const chosen = select ? slots[hot] : null;
    open = false; drag = null; setHot(-1);
    document.body.classList.remove('wheel-open');
    onClose();
    if (chosen) onSelect(+chosen.dataset.t);
  }
  const slotAt = (x, y) => {
    const button = document.elementFromPoint?.(x, y)?.closest?.('#tools button[data-t]');
    return button ? slots.indexOf(button) : -1;
  };
  window.addEventListener('pointermove', event => {
    if (!open) return;
    if (drag && event.pointerId === drag.id) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 12) drag.moved = true;
      setHot(slotAt(event.clientX, event.clientY));
    } else if (event.pointerType === 'mouse') {
      const box = root.getBoundingClientRect();
      setHot(wheelSlot(event.clientX - (box.left + box.width / 2), event.clientY - (box.top + box.height / 2), slots.length));
    }
  }, { signal });
  window.addEventListener('pointerup', event => {
    if (!open || !drag || event.pointerId !== drag.id) return;
    const moved = drag.moved;
    drag = null;
    // Chạm nhanh: để vòng mở cho chạm chọn. Kéo rồi thả: chọn ô dưới ngón (thả ngoài ô thì đóng).
    if (moved) hide(hot >= 0);
  }, { signal });
  window.addEventListener('pointercancel', event => { if (drag && event.pointerId === drag.id) drag = null; }, { signal });
  window.addEventListener('keyup', event => {
    if (open && source === 'key' && keysOf().includes(event.code)) hide(true);
  }, { signal });
  window.addEventListener('keydown', event => {
    if (!open || event.code !== 'Escape') return;
    event.preventDefault(); event.stopPropagation(); hide(false);
  }, { capture: true, signal });
  window.addEventListener('blur', () => hide(false), { signal });
  // Chạm/nhấp vào nền tối ngoài các ô thì đóng, không đổi công cụ.
  root.addEventListener('pointerdown', event => { if (open && event.target === root) hide(false); }, { signal });
  return {
    get open() { return open; },
    openFromKey() { show('key'); },
    /** Nút công cụ cảm ứng: pointerdown mở vòng và theo dõi ngón để kéo-chọn. */
    openFromTouch(event) {
      if (open) { hide(false); return; }
      show('touch');
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    },
    close: () => hide(false),
    dispose() { hide(false); events.abort(); },
  };
}
