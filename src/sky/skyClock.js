// One game day is 900 real seconds; a new farm starts at 09:00.
export const SKY_DAY_SECONDS = 900;
export function skyClockAt(now, epoch, dayLength = SKY_DAY_SECONDS) {
  const days = (now - epoch) / (dayLength * 1000) + 9 / 24;
  const whole = Math.floor(days);
  return { day: whole + 1, hour: (days - whole) * 24 };
}
export function regrowthDays(now, last, dayLength = SKY_DAY_SECONDS) {
  return Number.isFinite(last) ? Math.min(30, Math.max(0, (now - last) / (dayLength * 1000))) : 0;
}
