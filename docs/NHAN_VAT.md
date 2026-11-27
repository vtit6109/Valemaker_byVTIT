# Nhân vật chính: Nông dân (char_farmer)

Trạng thái ngày 18/11/2026: đã có model, rig, 14 animation, 7 dụng cụ cầm tay và đã thay capsule trong game.

## File

| File | Vai trò |
|---|---|
| `public/assets/models/char_farmer.glb` | Mô hình, xương và animation nhân vật |
| `src/game/Player.js` | Nạp glb, máy trạng thái animation, dụng cụ theo hành động |
| `src/game/locomotion.ts` | Tăng/giảm tốc và quay người thuần, không Babylon/DOM; test Node ở `tests/locomotion.test.mjs` |
| `src/core/props.js` | `propSkinMaterial`: shader có skin, cùng ánh sáng/sương/ướt mưa/tuyết với nhà gỗ |

Nguồn Blender không kèm trong repo.

## Ngoại hình

Low-poly, màu đỉnh (lớp `Col`), khoảng 3,6k tam giác thân + 0,8k cho 7 dụng cụ. Cao 1,73 m tính cả mũ. Đầu to, thân chắc.

Mũ rơm vành rộng có băng đỏ và bông hoa vàng, tóc nâu, má hồng, khăn cổ vàng, áo đỏ xắn tay, quần yếm jean có túi ngực và nút đồng, túi da đựng hạt bên hông trái, ủng da nâu.

## Xương (`rig_farmer`)

`root → hips → spine → chest → neck → head`; mỗi bên: `upperarm → forearm → hand → tool`, `thigh → shin → foot`. Dụng cụ gắn cứng vào `tool_R` (riêng giỏ gắn `tool_L`).

## Animation

| Tên | Lặp | Dụng cụ | Gọi từ |
|---|---|---|---|
| Idle, Walk, Run, Wade | có | — | tự động theo tốc độ / `inWater` |
| Dig | không | tool_shovel | tool 5 Đào, 6 Đắp, 7 San |
| Hoe | không | tool_hoe | tool 1 Cuốc |
| Water | không | tool_can | tool 2 Tưới, 8 Đổ nước |
| Plant | không | tool_seeds | tool 3 Gieo hạt |
| Harvest | không | tool_basket | tool 4 Trả về cỏ (sau này: thu hoạch) |
| Build | không | tool_hammer | 0 Đặt đồ, X Dỡ bỏ |
| Paint | không | tool_brush | 9 Sơn nền |
| Sit | có | — | phím C (bấm lại để đứng) |
| Sleep | có | — | nút "Qua 1 ngày" |
| Wave | không | — | phím G |

API mới: `player.act(name)` phát một hành động (đi lại sẽ hủy hành động), `player.action` cho biết hành động đang chạy. Chuyển animation bằng trọng số trong **0,16 giây**, cập nhật theo `dt`, kể cả Walk↔Run; không dùng blend theo số khung hình. Hành động một lần bắt đầu fade về Idle trong khoảng 0,16 giây cuối, tính từ frame/FPS/speedRatio của clip; rút ngắn fade theo thời gian còn lại để hoàn tất trước khi clip dừng. Callback kết thúc giữ clip Idle đang chạy để không bật trọng số hoặc khởi động lại tư thế.

## Di chuyển

- Thông số gom trong `MOTION` đầu `Player.js`: đi **3 m/s**, chạy **5,4 m/s**, gia tốc **16 m/s²**, giảm tốc **20 m/s²**, quay tối đa **12 rad/s** theo cung ngắn nhất. Đạt tốc độ sau khoảng 0,19/0,34 giây; thả phím dừng sau **0,15/0,27 giây** (đi/chạy), trượt khoảng 0,225/0,729 m trên nền thường.
- `stepVelocity` tính vận tốc và tích phân quãng đường theo giây, ghi vào object `out` tái sử dụng; `approach` dùng cùng object kể cả khi quay đầu, không tạo object kết quả mỗi frame. Không lấy vận tốc cuối khung nhân `dt`. Khi đích lệch hơn 90° với vận tốc hiện tại, phanh về 0 trước khi tăng tốc hướng mới. Hướng nhìn lấy `atan2` của hướng input mong muốn, quay mượt ngay cả khi đang phanh hoặc bị chặn; không có input thì giữ hướng cũ. Test so sánh 30/60/144 FPS.
- Dùng `input.moveVector()` và bộ đệm tái sử dụng: giữ độ nghiêng analog, bàn phím đi chéo không nhanh hơn đi thẳng. Không thay phím hoặc InputManager.
- Giữ hệ số lội nước ×0,45, tuyết dày ×0,85 và `speedAt(x,z)` của mặt nền. Luật bậc cao, vùng khóa, vật cản, cao độ lội nước và dấu chân vẫn dùng hệ hiện có. Vật cản chặn bước thì xóa vận tốc, về Idle, không chạy chân tại chỗ.
- Chọn Idle/Walk/Run từ **quãng đường thực đã đi / dt** sau va chạm, không theo phím Shift; Idle dưới 0,04 m/s. Với Walk/Run, chia vận tốc thực cho `mult = (inWater ? 0,45 : 1) × (tuyết dày ? 0,85 : 1) × speedAt(x,z)` rồi vào Run trên **4,3 m/s**, trở về Walk dưới hoặc bằng **3,9 m/s** để tránh rung clip. Tính `mult` trong khối có input di chuyển, giữ giá trị cuối khi thả phím để phanh đúng clip. Đi bộ trên đá lát vẫn Walk (3 × 1,2 = 3,6 m/s thực, chuẩn hóa 3 m/s); chạy trên sỏi rồi thả Shift về Walk; chạy trên bùn có tuyết vẫn Run (3,4425 m/s thực, chuẩn hóa 5,4 m/s). Trong nước dùng Wade. Cả clip cũ và mới đang blend đều cập nhật `speedRatio` theo vận tốc thực, giữ hệ số nhịp bước gốc: Walk = tốc độ / (4,2 / 1,55), Run = tốc độ / (7,5 / 1,25), Wade = tốc độ / 1,9. Lặp `anim.active` bằng `forEach` với callback tái sử dụng trong cập nhật từng frame, không tạo cặp `[clip, state]`. Độ khớp chân với hình ảnh thực cần kiểm tra trên trình duyệt.
- Khóa input/điều khiển dừng ngay. `act()` không xóa vận tốc: chỉ `update()` xóa quán tính khi đang có hành động/ngồi và không có input di chuyển; giữ E lúc đi/chạy không làm giảm tốc. `teleport()` xóa vận tốc, dấu bước tích lũy và clip cũ, về Idle; không thêm dữ liệu save. Máy kéo và camera giữ nguyên mã/hành vi.

## Lưu ý kỹ thuật

- Giữ nguyên `__root__` của glb và gắn làm con `player.root`; không tách mesh.
- glb có `COLOR_0` dạng RGBA nên Babylon tưởng là trong suốt: phải đặt `mesh.hasVertexAlpha = false`, nếu không sẽ nhìn xuyên ra lưng.
- Mesh skin dùng `alwaysSelectAsActiveMesh = true` để không bị cắt khung khi tư thế vươn ra ngoài bounding box.
- Khi xuất, chỉ xuất lớp màu `Col` (`export_vertex_color='NAME'`), nếu không exporter Blender 5 thêm một `COLOR_0` trắng.
- Babylon đọc animation glTF ở 60 khung/giây: khung Blender f tương ứng khung Babylon f × 2,5.

## Việc tiếp theo có thể làm

Căn chân theo dốc (IK) bằng `td.hAt`, đổ bóng (làm cùng lúc với cây), thêm trang phục/màu tùy biến (đổi màu theo vùng `Col`), máy kéo, thú cưng.
