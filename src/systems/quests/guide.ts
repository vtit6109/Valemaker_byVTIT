export const GUIDE_STEPS = [
  { event: 'plant', item: 'cai_ngot', target: 4, hint: 'Nhấn 1 cuốc, 3 gieo 4 Cải ngọt: đứng cạnh ô rồi nhấp (Alt hiện chuột để nhấp ô xa).', touchHint: 'Chạm ⛏️ mở vòng công cụ, chọn cuốc rồi gieo 4 Cải ngọt bằng cách chạm ô.', reward: { coins: 20 } },
  { event: 'water', target: 4, hint: 'Nhấn 2, đứng cạnh từng ô rồi nhấp để tưới 4 ô.', touchHint: 'Chạm ⛏️ mở vòng công cụ, chọn bình tưới rồi chạm 4 ô.', reward: { xp: 10 } },
  { event: 'harvest', item: 'cai_ngot', target: 4, hint: 'Nhấn 4, đứng cạnh rồi nhấp để thu 4 Cải ngọt chín.', touchHint: 'Chạm ⛏️ mở vòng công cụ, chọn thu hoạch rồi chạm 4 Cải ngọt chín.', reward: { xp: 20 } },
  { event: 'sell', target: 1, hint: 'Nhấn M, bán 1 lô rau tại Sạp Vườn rau.', touchHint: 'Chạm 🏪 Chợ, bán 1 lô rau tại Sạp Vườn rau.', reward: { medals: 2 } },
  { event: 'sprinkler', target: 1, hint: 'Giữ Tab, chọn 🚿 Vòi tưới, đứng cạnh ô trống rồi nhấp.', touchHint: 'Chạm ⛏️ mở vòng công cụ, chọn 🚿 Vòi tưới, rồi chạm ô trống.', reward: { xp: 30 } },
  { event: 'tractor', target: 9, hint: 'Nhấn T lên máy kéo, chọn công cụ và làm 9 ô.', touchHint: 'Chạm 🚜 Máy kéo, chọn công cụ và làm 9 ô.', reward: { coins: 50 } },
  { event: 'plant', item: 'oi_mat', target: 1, hint: 'Chọn Ổi mật, đứng cạnh ô trống rồi nhấp để trồng; cây ra quả đúng mùa.', touchHint: 'Chọn Ổi mật rồi chạm ô trống để trồng; cây chờ đúng mùa mới có quả.', reward: { xp: 40 } },
  { event: 'expansion', target: 1, hint: 'Đạt cấp 5, mở Kho → Mở vùng 2 (35 kim cương); bán rau ở chợ được kim cương, mỗi lô +5.', touchHint: 'Đạt cấp 5, chạm 🎒 Kho → Mở vùng 2: cần 35 kim cương – bán rau ở chợ để có kim cương (mỗi lô +5).', reward: { diamonds: 10 } },
] as const;
export type GuideSnapshot = { step: number; progress: number[] };
export class Guide {
  private state: GuideSnapshot = { step: 0, progress: [] };
  revision = 0;
  current() { const def = GUIDE_STEPS[this.state.step]; return def ? { ...def, step: this.state.step + 1, progress: this.state.progress.length, complete: this.state.progress.length >= def.target } : null; }
  record(event: { type: string; id?: number; item?: string }): void {
    const def = GUIDE_STEPS[this.state.step];
    if (!def || event.type !== def.event || ('item' in def && event.item !== def.item) || this.state.progress.length >= def.target) return;
    const id = event.id ?? 0;
    if (!Number.isSafeInteger(id) || id < 0 || this.state.progress.includes(id)) return;
    this.state.progress.push(id); this.revision++;
  }
  claim() { const current = this.current(); if (!current?.complete) return null; this.state = { step: this.state.step + 1, progress: [] }; this.revision++; return current.reward; }
  exportState(): GuideSnapshot { return { step: this.state.step, progress: [...this.state.progress] }; }
  static importState(input: unknown): Guide {
    if (!input || typeof input !== 'object') throw new RangeError('Sổ tay không hợp lệ.');
    const { step, progress } = input as GuideSnapshot;
    if (!Number.isInteger(step) || step < 0 || step > GUIDE_STEPS.length || !Array.isArray(progress) || progress.length > (GUIDE_STEPS[step]?.target ?? 0) || progress.some(id => !Number.isSafeInteger(id) || id < 0) || new Set(progress).size !== progress.length) throw new RangeError('Tiến độ sổ tay không hợp lệ.');
    const guide = new Guide(); guide.state = { step, progress: [...progress] }; return guide;
  }
}
