/** Mô tả hành động chuột theo trạng thái điều khiển hiện tại. */
export function cursorHint({ touch, panel, locked, pending, aimTool, driving, key }: {
  touch: boolean; panel: boolean; locked: boolean; pending: boolean;
  aimTool: boolean; driving: boolean; key: string;
}): { id: string; icon: string; text: string } {
  if (touch || panel) return { id: 'hidden', icon: '', text: '' };
  if (locked) return driving
    ? { id: 'driving', icon: '🚜', text: `Làm 3×3 trước mũi xe · [${key}] hiện chuột` }
    : { id: 'locked', icon: '🎯', text: `Làm ô trước mặt · [${key}] hiện chuột` };
  if (pending) return { id: 'pending', icon: '👆', text: `Nhấp ruộng để điều khiển · hoặc [${key}]` };
  if (aimTool) return { id: 'aim', icon: '🖱️', text: `Chọn ô bằng chuột · [${key}] ẩn chuột` };
  return { id: 'free', icon: '🖱️', text: `Nhấp ô để đi tới làm · [${key}] ẩn chuột` };
}
