/** Chặn màn hình dọc trên thiết bị có con trỏ cảm ứng chính. */
export function shouldBlockPortrait(touch: boolean, width: number, height: number): boolean {
  return touch && height > width;
}
