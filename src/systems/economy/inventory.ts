import { assertAmount } from './wallet.ts';

export interface InventoryState {
  defaultCapacity: number;
  capacities: Record<string, number>;
  resources: Record<string, number>;
}

export class Inventory {
  revision = 0;
  private defaultCapacity: number;
  private capacities = new Map<string, number>();
  private resources = new Map<string, number>();

  constructor(defaultCapacity = 100) {
    assertAmount(defaultCapacity);
    this.defaultCapacity = defaultCapacity;
  }

  get(type: string): number { return this.resources.get(type) ?? 0; }
  capacity(type: string): number { return this.capacities.get(type) ?? this.defaultCapacity; }

  setCapacity(type: string, capacity: number): void {
    assertAmount(capacity);
    if (capacity < this.get(type)) throw new RangeError('Sức chứa mới nhỏ hơn lượng đang có.');
    if (this.capacity(type) !== capacity) this.revision++;
    this.capacities.set(type, capacity);
  }

  /** Overflow is discarded, not stored for a later capacity upgrade. */
  add(type: string, qty: number): number {
    assertAmount(qty);
    const received = Math.min(qty, this.capacity(type) - this.get(type));
    if (received > 0) {
      this.revision++;
      this.resources.set(type, this.get(type) + received);
    }
    return received;
  }

  spend(type: string, qty: number): boolean {
    assertAmount(qty);
    if (this.get(type) < qty) return false;
    if (qty > 0) this.revision++;
    this.resources.set(type, this.get(type) - qty);
    return true;
  }

  exportState(): InventoryState {
    return {
      defaultCapacity: this.defaultCapacity,
      capacities: Object.fromEntries(this.capacities),
      resources: Object.fromEntries(this.resources),
    };
  }
}
