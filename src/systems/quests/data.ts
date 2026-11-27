import { CROPS, PERENNIALS } from '../farming/data.ts';
import { ANIMALS } from '../animals/data.ts';
import { SEASON_MS } from '../progression/season.ts';

export const QUEST_ITEMS = [...CROPS, ...PERENNIALS, ...ANIMALS];
export const QUEST_TIERS = [
  { name: 'Việc vườn nhỏ', harvests: 3, medals: 4, xpFactor: 0.25 },
  { name: 'Giỏ đầy hôm nay', harvests: 6, medals: 8, xpFactor: 0.30 },
  { name: 'Mùa bội thu', harvests: 10, medals: 12, xpFactor: 0.35 },
  { name: 'Bàn tay nhà nông', harvests: 16, medals: 20, xpFactor: 0.40 },
] as const;
export const SPRINKLER_COST = 2;

// A job covers the next 34 real-time minutes (two seasons). Parallel plots let
// crops meet harvest counts; trees are capped by actual future fruiting seasons.
export const QUEST_DURATION_MS = 2 * SEASON_MS;
// Leave three minutes after a fruiting boundary to reach the tree and harvest.
export const QUEST_FRUIT_HARVEST_BUFFER_MS = 3 * 60 * 1000;
// Shared across all three cards: one free change per ten game-clock minutes.
export const QUEST_CHANGE_FREE_MS = 10 * 60 * 1000;
export const QUEST_CHANGE_COINS = 25;
