import { SEASON_MS, seasonAt } from './season.ts';

export type WeatherName = 'sunny' | 'cloudy' | 'rain' | 'storm' | 'snow';
export type WeatherEffects = 'auto' | 'sunny';
// Eight spells per 17-minute season; no reroll on reload or UI changes.
const SPELLS_PER_SEASON = 8;
export const WEATHER_SPELL_MS = SEASON_MS / SPELLS_PER_SEASON;
// Cumulative percentages: sunny / cloudy / rain / storm / snow (Xuân, Hạ, Thu, Đông).
export const WEATHER_CHANCES = [
  [35, 55, 90, 100, 100], [50, 70, 90, 100, 100],
  [25, 55, 90, 100, 100], [25, 50, 65, 65, 100],
] as const;
const NAMES: readonly WeatherName[] = ['sunny', 'cloudy', 'rain', 'storm', 'snow'];

function spellRoll(epoch: number, spell: number): number {
  let seed = (epoch >>> 0) ^ Math.floor(epoch / 4294967296) ^ Math.imul(spell + 1, 0x9e3779b1);
  seed = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
  seed = Math.imul(seed ^ (seed >>> 15), 0x735a2d97);
  return ((seed ^ (seed >>> 15)) >>> 0) / 4294967296 * 100;
}

/** Pure game clock + farm epoch seed. Sky sliders and visual preferences are not inputs. */
export function weatherAt(now: number, epoch: number): WeatherName {
  const { season } = seasonAt(now, epoch);
  const spell = Math.floor(Math.max(0, now - epoch) / WEATHER_SPELL_MS);
  const roll = spellRoll(epoch, spell);
  // If all eight rolls are dry, replace the highest one with rain. Looking at
  // the whole season keeps the result stable even when loading mid-season.
  if (roll < WEATHER_CHANCES[season][1]) {
    const first = Math.floor(spell / SPELLS_PER_SEASON) * SPELLS_PER_SEASON;
    let highest = -1, wetSpell = first;
    for (let i = 0; i < SPELLS_PER_SEASON; i++) {
      const candidate = spellRoll(epoch, first + i);
      if (candidate >= WEATHER_CHANCES[season][1]) break;
      if (candidate > highest) { highest = candidate; wetSpell = first + i; }
      if (i === SPELLS_PER_SEASON - 1 && spell === wetSpell) return 'rain';
    }
  }
  return NAMES[WEATHER_CHANCES[season].findIndex(limit => roll < limit)];
}
export function isRain(name: WeatherName): boolean { return name === 'rain' || name === 'storm'; }
/** Old manual weather choices (including rain/storm/snow) become automatic. */
export function migrateWeatherEffects(value: unknown): WeatherEffects {
  return value === 'sunny' ? 'sunny' : 'auto';
}

/** Accumulate real seconds, limiting a stalled frame to one second. */
export function rainTick(timer: number, realDt: number): { timer: number; water: boolean } {
  const next = timer + Math.max(0, Math.min(1, realDt));
  return next >= 4 ? { timer: next - 4, water: true } : { timer: next, water: false };
}
