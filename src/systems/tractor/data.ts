// Số liệu riêng cho prototype ValeMaker, theo giây thực (không theo giờ trời).
export const TRACTOR = { requiredLevel: 2, capacity: 50, refillSeconds: 30, speed: 9, runSpeed: 12 } as const;
export const FUEL_STATION = {
  id: 'bld_tram_xang_1x1', name: 'Trạm xăng', requiredLevel: 2,
  cost: { coins: 150 }, capacity: 60, refillSeconds: 5, reach: 3, footprint: [1, 1],
} as const;
