import { PRODUCTS } from '../systems/processing/data.ts';
// Small DOM labels shared by HUD, market and quests. Paths always resolve to local assets.
const signatures = new WeakMap();
// Rau củ dùng res_rau_cu (củ cải + cà rốt) để không trùng mầm cây; Măng dùng icon cây Tre
// (seed_tre) tới khi xuất res_mang.png từ Blender.
const resourceIcons = { nam: 'nam_trang', rau: 'rau_cu', mang: 'seed_tre' };
const iconPath = name => name.startsWith('seed_') ? `assets/icons/${name}.png` : `assets/icons/res_${name}.png`;
export const currencyIcon = (id, alt) => ({ src: `assets/icons/cur_${id}.png`, alt });
export const resourceIcon = (id, alt) => ({ src: PRODUCTS[id] ? `assets/icons/${PRODUCTS[id].icon}.png` : iconPath(resourceIcons[id] ?? id), alt });
export function iconText(element, parts) {
  const signature = JSON.stringify(parts);
  if (signatures.get(element) === signature) return;
  element.replaceChildren(...parts.map(part => {
    if (typeof part === 'string') return document.createTextNode(part);
    const img = document.createElement('img');
    img.loading = 'lazy'; img.decoding = 'async';
    img.className = 'assetIcon'; img.src = part.src; img.alt = part.alt;
    img.width = img.height = 24;
    return img;
  }));
  signatures.set(element, signature);
}
