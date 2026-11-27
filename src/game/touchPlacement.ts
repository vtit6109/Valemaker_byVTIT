// T-046: trạng thái đặt đồ thuần; xác nhận chỉ trả dữ liệu, không chi tài nguyên.
export type PlacementPreview = { c: number; r: number; rot: number };

export class TouchPlacement {
  preview: PlacementPreview | null = null;
  private tool: number | null = null;

  selectTool(tool: number): void { if (this.tool !== tool) this.cancel(); this.tool = tool; }
  begin(c: number, r: number, rot = 0): void {
    this.preview = { c, r, rot: ((rot % 4) + 4) % 4 };
  }
  move(c: number, r: number): void {
    if (this.preview) this.preview = { ...this.preview, c, r };
  }
  rotate(): void {
    if (this.preview) this.preview = { ...this.preview, rot: (this.preview.rot + 1) % 4 };
  }
  cancel(): void { this.preview = null; }
  confirm(): PlacementPreview | null {
    const result = this.preview;
    this.cancel();
    return result;
  }
}
