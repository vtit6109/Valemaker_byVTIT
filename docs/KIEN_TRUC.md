# Kiến trúc map – ValeMaker

Tài liệu này giải thích cách các phần của map ghép với nhau, và chỗ cắm thêm các tính năng sau này: đào hồ, đắp bờ, đào núi, đào hầm.

Entry đang chạy: `index.html` → `src/game/main.js`. Camera, công cụ và thế giới được ghép tại đây;
phím đi qua `InputManager`/`bindings.ts`, tab Phím được nối bởi `src/input/bindingsUI.js`.
Không còn luồng menu/SystemManager riêng; các adapter cũ (toolController, playerSystem, createWorld,
context, worldTypes) đã được xóa.

## 1. Nguyên tắc

1. **Blender làm tài nguyên, code làm chuyển động.** Mô hình và ảnh được xuất vào `public/assets/`; nguồn Blender không kèm trong repo.
2. **Một nguồn dữ liệu cho mặt đất.** `TerrainData` là nơi duy nhất lưu độ cao và các lớp của đất. Mọi thứ khác (mesh, nước, ô đất, cỏ, nhân vật) đọc từ đó và tự cập nhật khi nó thay đổi.
3. **Một nguồn ánh sáng và thời tiết.** Object `env` do `Sky` và `Weather` ghi. Mọi vật liệu đọc cùng một `env`, nên luôn đồng bộ.

## 2. Luồng dữ liệu

```
Tài nguyên đã xuất: public/assets/data/, public/assets/models/, public/assets/textures/

TerrainData  (độ cao H, đất mới DIRT, lỗ HOLE, bề mặt SURF, vòng mở khóa, mật độ cỏ...)
   │  td.notify(rect)  ← Terraform: dig / raise / flatten / smooth / setHole
   ├─> TerrainMesh   cập nhật lại đúng các mảnh 32×32 m bị đụng + ảnh độ cao
   ├─> PondWater     tính lại các hồ bị đụng: dâng, cạn, nhập hồ, nước sông tràn vào
   └─> Tiles         ô bị đào/đắp: mất cỏ cao, mất luống nếu đất bị xới dốc

Sky + Weather ──> env ──> mọi ShaderMaterial (đất, nước, cỏ, cầu, nhân vật)
```

## 3. Các file

| File | Việc |
|---|---|
| `src/core/shaderlib.js` | Đoạn GLSL dùng chung: ánh sáng, sương, bóng mây, nhiễu |
| `src/core/env.js` | `createEnv()`, `applyEnv()` |
| `src/core/props.js` | `propMaterial()` cho cầu, nhà, đồ trang trí, nhân vật |
| `src/core/assets.js` | `loadGlb()`, `fixGlbRoot()`, `toSrgb()` |
| `src/world/terrain/TerrainData.js` | Lưới độ cao và các lớp; lưu/khôi phục chỉnh sửa |
| `src/world/terrain/TerrainMesh.js` | Vẽ địa hình theo mảnh; shader đất, cỏ thấp, ô đất, ướt, tuyết, dấu chân |
| `src/world/terrain/Terraform.js` | Đào, đắp, san phẳng, làm mịn, khoét lỗ |
| `src/world/water/WaterMaterial.js` | Shader nước dùng chung cho sông, hồ, hồ đào |
| `src/world/water/RiverWater.js` | Sông, ao, hồ có sẵn từ Blender |
| `src/world/water/PondWater.js` | Nước trong hồ do người chơi đào |
| `src/world/Walkables.js` | Những gì đứng lên được (địa hình, cầu, sau này sàn hầm) và những gì chặn đường (nhà, hàng rào) |
| `src/world/Surface.js` | Lớp bề mặt mỗi ô: loại nền, cờ luật, công cụ sơn nền |
| `src/world/Occupancy.js` | Lưới chiếm chỗ: đặt, xoay, dỡ nhà và đồ; luật đặt; san móng; bóng chân tường |
| `src/game/SaveGame.js` | Một file lưu duy nhất, có số phiên bản |
| `src/world/Regrowth.js` | Đất trống tự mọc lại cỏ sau 2–3 ngày trong game |
| `src/world/Tiles.js` | Trạng thái ô đất canh tác |
| `src/world/Grass.js` | Bụi cỏ cao, cỏ đuôi chồn, hoa dại; gió, sóng sáng khi gió lướt, xuyên sáng |
| `src/world/FineGrass.js` | Cỏ ngắn mịn chỉ quanh nhân vật, chạy bằng GPU |
| `src/sky/Sky.js` | Bầu trời, ngày đêm, mặt trời, trăng, mây |
| `src/sky/Weather.js` | Nắng, mưa, tuyết, cầu vồng, dấu chân |
| `src/sky/Ambience.js` | Phấn hoa ban ngày, đom đóm ban đêm |
| `src/game/Player.js` | Nhân vật thử |
| `src/game/main.js` | Ghép mọi thứ + giao diện thử |

## 4. Đào hồ và đắp bờ (đã chạy được)

```js
terraform.dig(x, z, { radius: 1.3, depth: 0.4 });   // đất đào cộng vào terraform.soil
terraform.raise(x, z, { radius: 1.3, amount: 0.3 }); // dùng đất đã đào; hết đất thì báo lỗi
terraform.flatten(x, z, { target: y });
terraform.smooth(x, z);
ponds.fill(c, r);   // đổ nước vào hố
```

- **Mực nước** dâng tới mép thấp nhất của hố, chỗ nước sẽ tràn ra, giống nước thật. Hố hở ra đồng bằng thì báo "nước chảy đi mất".
- **Đào sát sông hoặc hồ có sẵn** thì nước tự tràn vào, lấy theo mực của sông.
- **Đắp bờ cao lên** thì hồ giữ được nhiều nước hơn khi đổ lại. **Phá bờ** thì hồ tự tính lại và có thể cạn.
- Hai hồ chạm nhau thì nhập thành một. `ponds.ponds[i].cells.length` là diện tích, dùng để tính sản lượng cá như ao cá Farm Together 2.
- **Giới hạn:** `td.MIN_H` là độ sâu tối đa, `td.MAX_RAISE` là độ cao đắp tối đa. `createTerraform(td, { canEditVertex })` dùng để cấm đào ở khu chưa mở hoặc dưới nhà.
- **Lưu game:** gọi `td.exportEdits()` và `ponds.exportState()`. Hai hàm này chỉ trả về phần khác so với map gốc, nên dữ liệu lưu rất nhỏ.

## 5. Đào núi (đã chạy được)

Đào núi cũng là `dig()` nhưng trên sườn dốc: tạo được rãnh, bậc, đường xẻ qua đồi. Vách đào dốc tự hiện màu đá, sườn thoải hiện màu đất. Muốn làm bậc thang thì dùng `flatten()` từng tầng.

## 6. Đào hầm (đã chừa sẵn chỗ, chưa làm)

Lưới độ cao chỉ có một độ cao cho mỗi điểm, nên không tự tạo được hang có trần. Hướng làm đề xuất, giống cách Farm Together 2 làm mỏ:

1. **Cửa hầm:** dùng `terraform.setHole(c, r)` để khoét lỗ trên địa hình tại chân núi. Lỗ này đã được hỗ trợ: mesh bỏ ô đó, nhân vật không đứng lên được. Đặt một mô hình khung cửa hầm (làm trong Blender) che mép lỗ.
2. **Lòng hầm:** làm bằng các khúc hầm rời trong Blender: thẳng, rẽ, ngã ba, phòng, dốc. Ghép theo lưới 4 m dưới lòng núi. Sàn mỗi khúc đăng ký bằng `walkables.add(mesh)`. `Walkables.groundY()` đã tự chọn sàn hầm khi nhân vật đang ở dưới địa hình.
3. **"Đào" hầm** là mở thêm một khúc ở ô lưới kế bên, tốn thời gian và công cụ. Lưu danh sách các khúc đã mở.
4. **Máy quay trong hầm:** thu gần lại và không cho xuyên trần. Thêm vào `main.js` khi làm phần này.

Cần làm thêm trong Blender: bộ khúc hầm (cùng phong cách đá low-poly với vách núi) và khung cửa hầm bằng gỗ.

## 7. Lớp bề mặt

Mỗi ô 1 m có một loại nền (`td.SURF`), mặc định là "Tự nhiên" (màu nướng từ Blender), riêng các đường đi có sẵn là "Đường đất".

| id | Loại | Cuốc được | Cỏ cao | Cỏ mịn | Tốc độ đi |
|---|---|---|---|---|---|
| 0 | Tự nhiên | có | có | có | 1.0 |
| 1 | Thảm cỏ | có | không | phủ đều | 1.0 |
| 2 | Đường đất | không | không | không | 1.15 |
| 3 | Cát | không | không | không | 0.9 |
| 4 | Luống hoa (`flowerBed`) | không | không | không | 1.0 |
| 5 | Bùn (bóng ướt) | không | không | không | 0.75 |
| 6 | Sỏi | không | không | không | 1.05 |
| 7 | Đá lát | không | không | không | 1.2 |
| 8 | Tuyết | không | không | không | 0.85 |

- Hình ảnh lấy từ `assets/textures/surface_atlas.webp` (WebP chất lượng 0.95), 8 ô 512 px lặp liền mạch, render trong scene `Bake_Clouds`. Mép giữa hai loại nền được làm mềm và hơi lởm chởm.
- Thêm loại mới: thêm một dòng cuối `SURFACES` trong `Surface.js`, thêm ô vào atlas, thêm tỉ lệ vào `surfScale()`.
- `surface.paint(c, r, type, radius)`. Các luật (khu khóa, nước, đồ đặt, ô đất trồng) nằm trong `surface.canPaint`, khai báo ở `main.js`.

## 8. Lưới chiếm chỗ và đặt đồ

- `occupancy.canPlace(itemId, c, r, rot)` kiểm tra: trong bản đồ, khu đã mở, ô trống, không có ô đất trồng, không trên nước, độ dốc trong giới hạn (nhà 1,6 m, đồ nhỏ 0,8 m).
- `occupancy.place(...)` làm 4 việc: san móng về độ cao trung bình và làm mềm mép, ẩn cỏ cao dưới chân, tạo bóng tối mềm quanh chân tường, chặn nhân vật đi xuyên.
- Danh mục vật phẩm là `assets/data/items.json`, mô hình là `assets/models/buildings.glb`. Nguồn Blender không kèm trong repo.
- Vật phẩm mới cần mô hình và mục tương ứng trong danh mục.

## 9. Lưu game

`createSaveGame(...)` gộp chỉnh sửa địa hình và bề mặt, hồ, ô đất, vật đã đặt, lượng đất đào, khu đã mở, giờ và thời tiết. File có `version`, và hàm `migrate()` đọc được bản lưu cũ. Một nông trại vừa sơn nền, đặt 16 vật nặng khoảng 2–3 KB.

## 10. Cỏ mọc lại

- Mọi chỗ đất mới (`td.DIRT` > 0) tự mọc lại cỏ sau trung bình `REGROW_DAYS = 2.5` ngày trong game. Mỗi điểm mọc nhanh chậm khác nhau từ 0,8 đến 1,2 lần, nên một chỗ mất từ 2 đến 3 ngày và cỏ lên thành từng đốm.
- Những chỗ được tính là đất mới: đào, đắp, nền nhà vừa dỡ (`occupancy.remove`), ô đất vừa "Trả về cỏ" (`regrowth.bare(...)`).
- Không mọc lại: loại nền đã sơn (trừ "Tự nhiên" và "Thảm cỏ"), ô đang có đồ, ô đất trồng, hồ, lỗ, vách dốc (chênh trên 0,55 m).
- Cỏ thấp, cỏ mịn và bụi cỏ cao đều mọc lại dần. Kênh G của ảnh ô đất giờ là mức độ trống từ 0 đến 255, nên bụi cỏ cao lớn dần từ gốc lên.
- Thời gian tính theo ngày trong game (`sky.daysFor(dt)`), dừng khi dừng thời gian. `sky.skip(ngày)` dùng cho các tính năng như đi ngủ. Không cần lưu thêm gì vì trạng thái nằm sẵn trong `DIRT`.

## 11. Không khí và hậu kỳ

- `applyFog()` trong `shaderlib.js`: sương nhìn về phía mặt trời ánh vàng, sương thấp đọng ở chỗ trũng. `env.mist` do `Sky.js` tính theo giờ (sáng sớm, chiều tối), độ ẩm sau mưa và ban đêm.
- `gustAt()`: một trường gió dùng chung cho cỏ cao, cỏ mịn và mặt đất, nên những gợn sóng sáng lướt qua đồng cỏ khớp với nhau.
- `main.js` có `DefaultRenderingPipeline`: ánh sáng lan, tông màu ACES, chỉnh màu, viền tối, hạt phim. Tắt được bằng ô "Hiệu ứng ảnh" cho máy yếu.
- Chất lượng cỏ: Thấp (không có cỏ mịn), Vừa (4.000 cụm cỏ mịn), Cao (8.000 cụm).

## 12. Thêm tài nguyên mới

| Loại | Cách làm |
|---|---|
| Nhà, hàng rào, trang trí | Dựng trong scene `Assets_Buildings` (tên `bld_ten_WxH`, custom property `footprint_w/h`, `kind`, `blocking`, `name_vi`, màu đỉnh `Col`) và xuất vào danh mục tài nguyên |
| Cây | Như bụi cỏ: mẫu `.glb` + rải theo mật độ, thêm gió trong shader như `Grass.js` |
| Hiệu ứng hạt | Render ảnh PNG trong scene `Sprites` của file Blender |

## Tối ưu tài nguyên
- Sau mỗi lần xuất GLB từ Blender: `npm run optimize:assets` (= `node tools/optimize-assets.mjs`). Script nén pháp tuyến (int8) và màu đỉnh (uint8) bằng `KHR_mesh_quantization`, giữ nguyên vị trí/chỉ số; file đã nén thì bỏ qua. Babylon nạp phần mở rộng này trong `src/engine/babylon.ts`.
- Ảnh lớn (`surface_atlas`, `cloud_noise`, `moon`, `sun_halo`) dùng WebP chất lượng 0.95. Xuất lại từ Blender thì chọn định dạng WebP (hoặc chuyển PNG → WebP) và giữ tên file.
- Icon `public/assets/icons/*.png` lưu 128×128 (hiển thị tối đa 40 px, đủ nét màn 3×).

