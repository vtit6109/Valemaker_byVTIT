// T-059: la bàn trên HUD. Mặt số xoay theo hướng camera; kim cố định chỉ hướng đang nhìn.
import { headingDeg } from '../sky/celestial.ts';

export function createCompass(root = document.getElementById('compass')) {
  if (!root) return { update() {} };
  const dial = root.querySelector('.compassDial'), label = root.querySelector('.compassHeading');
  const NAMES = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];
  let last = NaN, lastName = '';
  return {
    update(alpha) {
      const deg = headingDeg(alpha);
      if (Math.abs(deg - last) < 0.5) return; // chỉ đụng DOM khi đổi rõ
      last = deg;
      dial.style.transform = `rotate(${(-deg).toFixed(1)}deg)`;
      const name = NAMES[Math.round(deg / 45) % 8];
      if (name !== lastName) { lastName = name; label.textContent = name; root.setAttribute('aria-label', `La bàn: đang nhìn hướng ${name}`); }
    },
  };
}
