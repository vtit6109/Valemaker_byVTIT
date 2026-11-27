import { getDecor, decorRefund } from './data.ts';
import type { Wallet } from '../economy/wallet.ts';

type Buyer = { level: number; wallet: Wallet };

/** Geometry belongs to Occupancy; these rules only handle the purchase/refund. */
export function canBuyDecor(farm: Buyer, id: string): true | string {
  const def = getDecor(id);
  if (!def) return 'Không có đồ trang trí này.';
  if (farm.level < def.requiredLevel) return `Cần cấp ${def.requiredLevel}.`;
  return farm.wallet.canAfford(def.cost) ? true : 'Không đủ xu.';
}

export function buyDecor(farm: Buyer, id: string) {
  const check = canBuyDecor(farm, id);
  if (check !== true) return { ok: false, reason: check };
  farm.wallet.spend(getDecor(id)!.cost);
  return { ok: true };
}

/** Called once by Occupancy, only while the sold object still exists. */
export function refundDecor(wallet: Wallet, id: string) {
  if (!getDecor(id)) return { ok: false, reason: 'Đồ này không được hoàn tiền.' };
  const coins = decorRefund(id);
  try { wallet.add({ coins }); }
  catch { return { ok: false, reason: 'Ví xu đã đầy; chưa thể bán đồ.' }; }
  return { ok: true, coins };
}
