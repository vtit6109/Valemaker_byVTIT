import { setDomValue } from './dom.js';

// Shared by the three compact catalogs. Locked cards stay focusable so their
// requirements can be read with a keyboard or a tap without buying anything.
export function createCardDetails(strip) {
  const rows = [];
  let selected = null, hovered = null, focused = null;
  function refresh() {
    const visible = row => row && !row.button.hidden;
    const row = [hovered, focused].find(visible) ?? selected;
    setDomValue(strip, 'textContent', row ? row.read() : 'Chọn hoặc trỏ vào thẻ để xem chi tiết.');
  }
  return {
    add(button, read) {
      const row = { button, read }; rows.push(row);
      button.setAttribute('aria-describedby', strip.id);
      button.onpointerenter = () => { hovered = row; refresh(); };
      button.onpointerleave = () => { hovered = null; refresh(); };
      button.onfocus = () => { focused = row; refresh(); };
      button.onblur = () => { focused = null; refresh(); };
      button.onkeydown = event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        const visible = rows.filter(row => !row.button.hidden);
        const index = visible.indexOf(row);
        const columns = visible.filter(row => row.button.offsetTop === visible[0]?.button.offsetTop).length || 1;
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1
          : index + ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key]);
        event.preventDefault();
        visible[Math.max(0, Math.min(visible.length - 1, next))]?.button.focus();
      };
    },
    select(button) { selected = rows.find(row => row.button === button); refresh(); },
    refresh,
    clear() { rows.length = 0; selected = hovered = focused = null; refresh(); },
  };
}
