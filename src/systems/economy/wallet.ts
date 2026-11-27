export const CURRENCIES = ['coins', 'diamonds', 'medals'] as const;
export type Currency = typeof CURRENCIES[number];
export type WalletState = Record<Currency, number>;
export type Money = Partial<WalletState>;

/** Currency and resource quantities are whole, nonnegative safe integers. */
export function assertAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError('Số lượng phải là số nguyên không âm hợp lệ.');
  }
}

function validate(money: Money) {
  for (const [key, amount] of Object.entries(money)) {
    if (!(CURRENCIES as readonly string[]).includes(key)) throw new RangeError('Loại tiền không hợp lệ.');
    assertAmount(amount);
  }
}

export class Wallet {
  revision = 0;
  private balances: WalletState;

  constructor(initial: Money = {}) {
    validate(initial);
    this.balances = { coins: 0, diamonds: 0, medals: 0, ...initial };
  }

  get(currency: Currency): number { return this.balances[currency]; }

  canAfford(cost: Money): boolean {
    validate(cost);
    return CURRENCIES.every(key => this.balances[key] >= (cost[key] ?? 0));
  }

  /** Multi-currency spending is atomic; insufficient funds never change balances. */
  spend(cost: Money): boolean {
    if (!this.canAfford(cost)) return false;
    if (CURRENCIES.some(key => (cost[key] ?? 0) > 0)) this.revision++;
    for (const key of CURRENCIES) this.balances[key] -= cost[key] ?? 0;
    return true;
  }

  add(reward: Money): void {
    validate(reward);
    for (const key of CURRENCIES) assertAmount(this.balances[key] + (reward[key] ?? 0));
    if (CURRENCIES.some(key => (reward[key] ?? 0) > 0)) this.revision++;
    for (const key of CURRENCIES) this.balances[key] += reward[key] ?? 0;
  }

  exportState(): WalletState { return { ...this.balances }; }
}
