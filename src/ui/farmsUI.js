// T-060: Cài đặt → Nông trại & lưu: danh sách nông trại của tài khoản, tạo/đổi tên/xóa/chuyển, và Reset.

export function setupFarmsUI({ api, current, farms: initial, limit = 5, onSwitch, toast }) {
  const $ = id => document.getElementById(id);
  const box = $('farmManager'), list = $('farmList'), count = $('farmCount'), input = $('newFarmName'), create = $('createFarm');
  let farms = initial, busy = false;
  box.hidden = false;
  $('currentFarmName').textContent = current.name;
  function render() {
    count.textContent = `${farms.length}/${limit}`;
    create.disabled = busy || farms.length >= limit;
    input.disabled = farms.length >= limit;
    input.placeholder = farms.length >= limit ? `Đã đủ ${limit} nông trại` : 'Tên nông trại mới';
    list.replaceChildren(...farms.map(farm => {
      const row = document.createElement('li'), name = document.createElement('b'), info = document.createElement('small');
      name.textContent = farm.name;
      info.textContent = farm.id === current.id ? 'Đang chơi' : farm.updatedAt ? `Lưu ${new Date(farm.updatedAt).toLocaleString('vi-VN')}` : 'Chưa chơi';
      const buttons = document.createElement('span');
      buttons.className = 'buttonRow';
      const button = (text, fn, cls = '') => {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (cls) b.className = cls;
        b.disabled = busy; b.onclick = () => run(fn); buttons.append(b); return b;
      };
      if (farm.id !== current.id) button('Chơi', () => onSwitch(farm), 'primary');
      button('Đổi tên', async () => {
        const name = prompt('Tên mới cho nông trại (1–40 ký tự):', farm.name);
        if (name === null || name.trim() === farm.name) return;
        const { farm: renamed } = await api.rename(farm.id, name);
        farms = farms.map(f => f.id === farm.id ? { ...f, name: renamed.name } : f);
        if (farm.id === current.id) { current.name = renamed.name; $('currentFarmName').textContent = renamed.name; }
        toast('Đã đổi tên nông trại');
      });
      if (farms.length > 1 && farm.id !== current.id) button('Xóa', async () => {
        const typed = prompt(`Xóa vĩnh viễn "${farm.name}" và toàn bộ bản lưu của nó?\nGõ đúng tên nông trại để xác nhận:`);
        if (typed === null) return;
        if (typed !== farm.name) { toast('Tên xác nhận không khớp – chưa xóa.', 'error'); return; }
        ({ farms } = await api.remove(farm.id, typed));
        toast(`Đã xóa ${farm.name}`);
      }, 'danger');
      row.append(name, info, buttons);
      return row;
    }));
  }
  async function run(fn) {
    if (busy) return;
    busy = true; render();
    try { await fn(); } catch (error) { toast(error.message, 'error'); }
    finally { busy = false; render(); }
  }
  create.onclick = () => run(async () => {
    const name = input.value.trim() || `Nông trại ${farms.length + 1}`;
    const { farm } = await api.create(name);
    farms = [...farms, farm]; input.value = '';
    if (confirm(`Đã tạo "${farm.name}". Chuyển sang chơi nông trại mới ngay?`)) await onSwitch(farm);
  });
  render();
}
