// Số liệu riêng của ValeMaker. Giữ cấp 16 trong prototype; sửa ở đây khi cân bằng.
export const TELEPORT_POST = {
  id: 'bld_tru_dich_chuyen_1x1', name: 'Trụ dịch chuyển', requiredLevel: 16,
  kind: 'building', blocking: true, cost: { diamonds: 20 }, limit: 10, reach: 2, landingRadius: 2, footprint: [1, 1],
} as const;
