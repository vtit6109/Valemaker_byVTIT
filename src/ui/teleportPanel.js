export function createTeleportPanel() {
  const panel = document.getElementById('teleportPanel');
  const list = document.getElementById('teleportList');
  const fade = document.getElementById('teleportFade');
  let onCancel = () => {};
  panel.addEventListener('cancel', event => { event.preventDefault(); onCancel(); });
  document.getElementById('teleportClose').onclick = () => onCancel();
  return {
    show(source, destinations, select, cancel) {
      onCancel = cancel;
      document.getElementById('teleportSource').textContent = `Từ ${source.name} · Chọn trụ đích`;
      list.replaceChildren();
      for (const post of destinations) {
        const button = document.createElement('button');
        button.textContent = `${post.name} (${post.c}, ${post.r})`;
        button.onclick = () => select(post);
        list.appendChild(button);
      }
      panel.showModal();
      document.getElementById('teleportClose').focus();
    },
    hide() { if (panel.open) panel.close(); document.activeElement?.blur(); },
    fade(on) { fade.classList.toggle('on', on); },
  };
}
