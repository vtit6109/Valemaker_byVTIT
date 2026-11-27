# ValeMaker — Danh sách vật phẩm và kế hoạch asset

Lập ngày 19/11/2026.
Tên dùng trong game là tên tiếng Việt riêng của ValeMaker; tên tiếng Anh trong ngoặc chỉ để đối chiếu với tài liệu tham chiếu.

## 0. Cách đọc

- **Họ mesh**: các giống cùng họ dùng chung hình (cây non, cây đang lớn), chỉ khác màu/cỡ quả ở giai đoạn chín. Nhờ vậy ~400 vật phẩm chỉ cần ~90 mô hình.
- **Đợt**: 1 = bộ khởi đầu (Farm Lv 1–20, đã làm), 2 = Lv 21–80, 3 = Lv 80+ và mỏ, 4 = thị trấn, nội thất, sự kiện. "Bạn" = người dùng tự làm (cây ăn quả, sinh vật).
- Mã asset: `crop_<họ>_s1`, `crop_<họ>_s2` (dùng chung), `crop_<họ>_<giống>_s3` (chín), `crop_hat_s0` (vừa gieo, dùng chung cho mọi cây). Công trình theo quy ước cũ `bld_<tên>_<w>x<h>`.

## 1. Tiền tệ (icon)

| Mã | Tên | Đợt |
|---|---|---|
| cur_xu | Xu | 1 |
| cur_kim_cuong | Kim cương | 1 |
| cur_huy_chuong | Huy chương | 1 |
| cur_ve | Vé | 1 |
| cur_an_hue | Ân huệ (Favor) | 1 |
| cur_sao | Sao sự kiện | 1 |
| cur_phao_giay, cur_manh_ghep | Pháo giấy, Mảnh ghép | 4 |

## 2. Tài nguyên (icon, 49 loại)

| Nhóm | Tài nguyên (mã `res_…`) | Đợt icon |
|---|---|---|
| Nông sản | rau_la (Greens), ngu_coc (Grains), rau_cu (Vegetables), dau (Legumes), ca_chua, ot, hat (Nuts), dua (Melons) | 1 |
| Nông sản | nho, qua_mong (Berries), gia_vi (Spices), tao (Apples), trai_cay (Fruits), cam_chanh (Citrus), nhiet_doi (Tropicals) | 2 |
| Vật nuôi | trung, sua, len, long_vu, mong_ngua, nam (lợn tìm) | 2 |
| Cá | ca_nho, ca_vua, ca_lon | 2 |
| Hoa | hoa_hong_dang (Rosette), hoa_dia (Salver), hoa_chuong (Bell), hoa_chen (Saucer), hoa_sao (Stellate) | 2 |
| Chế biến | mut, nuoc_ep, mat_ong, pho_mai, do_hop, vai | 2 |
| Nghề | mon_khai_vi, mon_chinh, trang_mieng, tranh_tinh_vat, chan_dung, phong_canh, khuc_nhac, ban_sonat, tuong | 4 |
| Mỏ | quang, da_quy, nam_trang (Mushrooms), nam_xanh (Fungi) | 3 |
| Thảo mộc | thao_moc | 2 |

## 3. Cây ngắn ngày (Crops) — 15 họ đợt 1, tổng ~32 họ

| Họ mesh | Giống (Farm Lv) | Đợt |
|---|---|---|
| rau_la — xà lách | Xà lách (1) | **1** |
| bap_cai — bắp cải | Cải Lombardy (9) · Bắp cải xanh (29), đỏ (42), Savoy (56), Radicchio (94) | **1** / 2 |
| cai_thao | Cải thảo (78) | 2 |
| cai_mam | Cải Brussels (69) | 2 |
| rau_chan_vit | Rau chân vịt (42), đỏ (73) | 2 |
| can_tay | Cần tây Monterey (85), vàng (102), hồng (142), đỏ (163) | 3 |
| ngo — ngô | Ngô (1), Ngô Junin (13) · Ngô đỏ dâu (34) | **1** / 2 |
| lua_mi — lúa mì, mạch | Lúa mì (12) · Lúa mạch đen (23), Đại mạch (33) | **1** / 2 |
| lua_gao — lúa | Arborio (90), Basmati (122), Japonica đen (148), Gạo đỏ thơm (169) | 3 |
| ca_rot — cà rốt | Cà rốt (1), Cà rốt tím (16) · Kyoto (27), Lobbericher (40), Cà rốt trắng (79) | **1** / 2 |
| cu_den — củ dền | Củ dền (2), Củ dền vàng (18) · Củ cải tròn (38) | **1** / 2 |
| khoai_tay | Khoai tây (3), Carolina (17) · Vitelotte tím (22) | **1** / 2 |
| bi_ngoi | Bí ngòi (4) · Bí ngòi Lodge (25) | **1** / 2 |
| dua_leo | Dưa leo (30) | 2 |
| bi_ngo — bí ngô | Bí ngô (15) · Bí acorn (29), Bí ma trắng (50) | **1** / 2 |
| ca_tim | Cà tím (18) · Cà tím dài (26), Cà tím trắng (37) | **1** / 2 |
| mang_tay | Măng tây Jersey (115), tím (138), Washington (161) | 3 |
| dau_lang — đậu bụi | Đậu lăng (11) · Đậu gà (21) | **1** / 2 |
| toi | Tỏi trắng (57), đỏ (75), đen (93), tím (111) | 2–3 |
| dau_que — đậu leo | Đậu que (99), Đậu nành (113), Đậu ván (128), Đậu tằm (155) | 3 |
| hanh | Hành vàng (47), ngọt (62), Hẹ tây (104), Hành trắng (141), Hành tím (162) | 2–3 |
| ca_chua | Cà chua (7), Cà chua tổ ong (19) · Cherokee (41), Beefsteak đỏ/đen/vàng (21/32/42), Cherry đỏ/vàng/đen (31/44/60) | **1** / 2 |
| ot — ớt chuông | Ớt đỏ (5) · vàng (24), xanh (39) | **1** / 2 |
| lac — lạc | Lạc Tây Ban Nha (8) · Lạc Virginia (150) | **1** / 3 |
| dua — dưa bò đất | Dưa vàng Cantaloupe (7), Dưa lưới (10), Dưa hấu (20) · Dưa Canary (32) | **1** / 2 |
| nho — giàn nho | Nho Concord (25), Thompson (34), Cabernet (43), Crimson (52) | 2 |
| dau_tay | Dâu tây (38), Dâu trắng (64) | 2 |
| tieu — trụ tiêu | Tiêu đen (80), xanh (96), hồng (117), trắng (135) | 3 |
| mui_tay | Mùi tây lá dẹt (125), xoăn (150), Ngò (175) | 3 |
| dua_thom — dứa | Dứa vàng (86), Mauritius (106), Dứa đỏ (132) | 3 |
| su_kien | 18 cây sự kiện (bóng bay, đồng xu, trứng màu, dango, bánh, pháo bông, chuông, bí ma, hộp quà) | 4 |

## 4. Thảo mộc (Farm Lv 60) — 6 họ, đợt 2

húng quế (thường, chanh, tím) · cúc La Mã (thường, nhuộm) · cam thảo · bạc hà (thường, sô-cô-la, cam, dứa) · trà (xanh, đen, matcha, phổ nhĩ) · cỏ xạ hương (thường, Pháp).

## 5. Hoa — 11 họ, đợt 2

hồng (5 giống) · cúc (5) · tulip (5) · cẩm chướng (5) · anh túc (6) · bìm bìm (5) · phong lữ (5) · hướng dương (5) · phlox (4) · trạng nguyên (5) · cẩm tú cầu (5). Hoa đặt trên nền luống hoa; mỗi họ cần 2 hình: chưa nở, nở.

## 6. Cây ăn quả — đã làm 17 cây ngày 20/11 (xem mục 13), còn lại bạn làm

14 họ, ~63 giống: táo (5), cam chanh (6: chanh, cam, chanh xanh, quýt, yuzu, quýt đỏ), lê/đào/mận (11), hạt (thông, óc chó ×3, hạnh nhân, dẻ cười), chuối (4), dừa, xoài (5), bơ (3), thanh long (2), dâu tằm/mâm xôi/việt quất/lý chua (6), anh đào (3 + hoa anh đào), nhựa ruồi (3), tre (3), gia vị (đinh hương, quế ×2, ca cao ×3), sung (2). Mỗi họ cần: cây non, cây lớn không quả, cây có quả.

## 7. Vật nuôi và cá — bạn làm

- Vật nuôi (~71 giống, 12 loài): gà, gà tây, lợn, bò, dê, cừu, thỏ, alpaca/lạc đà không bướu, vịt, công, ngựa, lừa.
- Cá (47 giống, 12 loài): cá hề, cá đuôi gai, cá mòi, cá piranha, kỳ giông, cá hồi, cá hồi suối, cá nóc, cá tráp, cá tuyết, cá vây chân, cá kiếm, cá hồng, cá koi.
- Đồ đi kèm đợt 1 mình đã làm: máng ăn.

## 8. Mỏ — đợt 3

- Khoáng (14): sắt, ngọc bích, thạch anh tím, hồng ngọc, hoàng ngọc, sa thạch, canxit, jasper, malachit, obsidian, opal, đồng, bạc, vàng. Cần: mạch quặng (đá + tinh thể đổi màu) 1 họ mesh, icon từng loại.
- Nấm (8): nấm mỡ trắng, porcini, nâu, thông đỏ, portobello, hương, dù, nấm cây dương.
- Bàn dò khoáng, lối vào hầm mỏ.

## 9. Công trình trên nông trại

| Mã | Tên | Farm Lv | Ô | Đợt |
|---|---|---|---|---|
| bld_gieng_1x1 | Giếng | 1 | 1×1 | đã có |
| bld_nha_go_4x4 | Nhà gỗ | 3 | 4×4 | đã có |
| bld_coi_xay_gio_2x2 | Cối xay gió | 10 | 2×2 | **1** |
| bld_mang_an_1x1 | Máng ăn | 11 | 1×1 | **1** |
| bld_chot_bao_ve_1x1 | Chòi bảo vệ | 15 | 1×1 | **1** |
| bld_voi_tuoi_1x1 | Vòi tưới | 16 | 1×1 | **1** |
| bld_tru_dich_chuyen_1x1 | Trụ dịch chuyển nhanh | 16 | 1×1 | **1** |
| bld_tram_xang_1x1 | Trạm xăng | 2 | 1×1 | **1** |
| bld_silo_2x1 | Silo | 35 | 2×1 | **1** (làm sớm) |
| veh_may_keo | Máy kéo | 2 | xe | **1** |
| bld_bien_bao_1x1 | Biển báo giới hạn cây | 22 | 1×1 | 2 |
| bld_que_sang_1x1 | Que phát sáng | 50 | 1×1 | 2 |
| bld_chong_lam_thue_1x1 | Chòi người làm thuê | 40 | 1×1 | 2 |
| bld_xuong_mut_3x3 | Xưởng mứt | 26 | 3×3 | 2 |
| bld_may_ep_2x1 | Máy ép nước | 37 | 2×1 | 2 |
| bld_to_ong_2x2 | Tổ ong | 49 | 2×2 | 2 |
| bld_xuong_pho_mai_2x2 | Xưởng phô mai | 68 | 2×2 | 2 |
| bld_may_bo_lac, bld_xuong_ruou, bld_may_dong_hop_ca, bld_may_dong_hop_ca_chua, bld_xuong_dau_phu, bld_xuong_tra, bld_khung_cui, bld_may_chiet_mau | 8 máy chế biến còn lại | 76–150 | 2×2 | 3 |
| bld_ham_mo | Hầm mỏ | 80 | 3×3 | 3 |
| bld_nha_mien_tay, bld_nha_trang_trai | 2 nhà còn lại | 62 / 109 | 5×5 | 3 |

## 10. Nội thất nghề — đợt 4

Bếp, giá vẽ, đàn piano, bàn điêu khắc, bàn dò khoáng; nhóm nội thất trang trí (12 nhóm).

## 11. Thị trấn — đợt 4

~27 công trình: tiệm rau, ga-ra, quầy trái cây, trung tâm hợp tác, quầy cá, tiệm bánh, tạp hóa, nhà kho, tiệm hoa, lều sự kiện, quầy nấm, nhà hàng, công ty cảnh quan, phòng thống kê, tủ đồ, tiệm kẹo, đại lý du lịch, tiệm thủ công, nghiệp đoàn người làm, xưởng mộc, phòng tranh, chợ vé, chợ nhiệm vụ, quầy đổi tiền, lò rèn, tòa thị chính, học viện nông nghiệp, tiệm thuốc thảo mộc.

## 12. Trang trí, thú cưng, tùy biến — đợt 4

Hàng rào (đã có 1 loại) + cổng, đường, đồ trang trí, thú cưng (chó, mèo), tiên nhỏ, trang phục nhân vật, phụ kiện máy kéo.

---

## 13. Kết quả (cập nhật 19/11/2026, đợt 1 + đợt 2)

Đã làm toàn bộ danh sách trên **trừ cây ăn quả và vật nuôi/cá** (bạn tự làm), cây sự kiện, đồ DLC, thú cưng/tiên nhỏ. Mã giống dùng tên tiếng Việt không dấu; 8 cây + 4 hoa đang có trong `src/systems/farming/data.ts` giữ nguyên ID.

| Nhóm | Số lượng | File (trong `public/assets/`) |
|---|---|---|
| Cây ngắn ngày | 103 giống (8 đợt 1 + 95) | `models/crop_<id>.glb`, mỗi file 4 mesh `crop_<id>_s0…s3` |
| Thảo mộc | 16 | `models/herb_<id>.glb` (4 giai đoạn) |
| Hoa | 58 (4 + 54, 11 họ) | `models/flower_<id>.glb` (mầm → nụ → hé → nở) |
| Cây lâu năm (bản chi tiết v2, 20/11) | 17: táo `tao`, lê `le`, hạnh nhân `hanh_nhan`, tre `tre`, cam `cam`, chanh `chanh`, đào `dao`, anh đào `anh_dao`, xoài `xoai`, óc chó `oc_cho`, chuối `chuoi`, dừa xiêm `dua_xiem`, thông `thong` + 4 cây game đang có: `oi_mat`, `quyt_nang`, `man_tim`, `khe_hong` (đã thêm vào `plant_models.json`) | `models/tree_<id>.glb` (s0 cây giống có cọc · s1 cây non · s2 trưởng thành / nở hoa (đào, anh đào, hạnh nhân, mận) · s3 có quả; tre s3 có măng, thông s3 có quả thông); icon `seed_<id>.png`. Mỗi cây 5–12k tam giác ở s2/s3 (hoa nở tới ~17k), file 0,5–2,7 MB |
| Khoáng | 14 mạch | `models/mine_<id>.glb` (s0 đá trống → s3 đầy tinh thể/quặng) |
| Nấm | 8 | `models/mush_<id>.glb` (s0 thảm rêu → s3 nấm lớn) |
| Công trình nông trại | 7 đợt 1 + 18 đợt 2 | `models/farm_props.glb` + `data/farm_props.json` (7 cái game đang dùng, giữ nguyên); `models/farm_buildings.glb` + `data/farm_buildings.json` (18 cái mới: 12 máy chế biến, biển báo, que sáng, chòi người làm, hầm mỏ, 2 nhà) |
| Thị trấn | 28 | `models/town.glb` + `data/town.json` |
| Trang trí | 10 | `models/decor.glb` + `data/decor.json` |
| Nội thất nghề | 5 | `models/furniture.glb` + `data/furniture.json` |
| Máy kéo | 1 | `models/veh_may_keo.glb` |
| Icon 256 px | 327 | `icons/`: `seed_<id>` (mọi cây/hoa/thảo mộc/nấm), `res_<loại>` (49 tài nguyên + 14 `res_khoang_<id>`), `cur_<tiền>` (8), `bld_/town_/deco_/fur_/veh_<id>` (ảnh menu xây dựng) |
| Bảng tra | | `data/plant_models_full.json` (v2): mọi ID → file glb, tên tiếng Việt, 4 mesh giai đoạn, icon; danh sách catalog. `data/plant_models.json` (12 cây/hoa game đang dùng) giữ nguyên |

Các file JSON danh mục công trình dùng đúng định dạng `items.json` (id, mesh, model, name, kind, footprint, blocking) và thêm `icon`.

### Bản chi tiết v2 (20/11): cây trồng, hoa, thảo mộc, nấm
Toàn bộ 103 cây ngắn ngày, 58 hoa, 16 thảo mộc, 8 nấm đã dựng lại theo kiểu giống thật (cùng ID, cùng tên mesh `_s0…s3`, cùng tên file — game không phải sửa gì):
- Lá có hình thật theo loài (lá xoăn xà lách, bẹ bắp cải ôm đầu, lá kép răng cưa cà chua, lá dải ngô/lúa, lá tròn có thùy bí, lá kim cà rốt, lá ống hành tỏi, lá dứa có gai…), 2 mặt, chuyển màu gốc → ngọn.
- Quả/củ có chi tiết: múi bí ngô, sọc dưa hấu, vân dưa lưới, đài sao cà chua, bẹ và râu ngô, hạt dâu tây, vảy mắt dứa, chùm nho, bông lúa trĩu, củ nhô khỏi đất.
- Hoa: hồng nhiều lớp cánh, cúc tia + nhụy, tulip chén 6 cánh, cẩm chướng diềm, anh túc 4 cánh + nhụy đen, bìm bìm loa kèn leo cọc, phong lữ/phlox chùm, hướng dương cao, trạng nguyên lá bắc, cẩm tú cầu cầu bông, chuông treo.
- Nấm mọc trên thảm rêu cạnh khúc gỗ mục, mũ có phiến dưới, nấm dù có vòng cổ.
- Trung bình ~3k tam giác mỗi mesh chín (ngũ cốc/tiêu tối đa ~7,5k).

### Họ mesh đã dựng
- Cây: lá (xà lách, bắp cải, cải thảo, radicchio, rau chân vịt), cải Brussels, cần tây, cỏ/ngũ cốc (lúa mì, mạch, lúa gạo), ngô, củ (cà rốt, củ dền, củ cải, khoai, măng tây, tỏi, hành), dây bò đất (bí ngòi, dưa leo, bí ngô, dưa), bụi quả (cà chua, ớt chuông, cà tím), đậu bụi + lạc, dây leo (đậu leo, tiêu, giàn nho), dâu tây, mùi tây/rau mùi, dứa.
- Hoa: hồng, cúc, tulip, cẩm chướng, anh túc, bìm bìm, phong lữ, hướng dương, phlox, trạng nguyên, cẩm tú cầu.
- Thảo mộc: bụi lá (húng quế, bạc hà, trà, xạ hương), cúc La Mã, cam thảo.

### Nguồn mô hình
Nguồn Blender không kèm trong repo.

Quy ước giữ như asset cũ: 1 unit = 1 m, gốc ở giữa footprint trên mặt đất, mặt tiền (cửa) hướng −Y Blender, màu đỉnh `COLOR_0`, không material. Cây 150–4.000 tam giác mỗi mesh; công trình 150–1.500.

### Việc nối vào code (chưa làm)
1. `farmAssets.loadPlantAssets` hiện nạp **mọi** glb trong `plant_models.json` lúc khởi động. Trước khi chuyển sang `plant_models_full.json` (200 mục, ~60 MB) cần đổi sang nạp lười: chỉ nạp glb của cây đã mở khóa / đang có trên ruộng.
2. Thêm dữ liệu cân bằng (giá, thời gian, cấp mở khóa) cho các giống mới vào `data.ts`, lấy theo bảng tham chiếu Phụ lục A.
3. `Occupancy`: nạp thêm `farm_buildings.json`, `decor.json` (+ `town.json` khi làm thị trấn, `furniture.json` khi làm nội thất nhà).
4. HUD/cửa hàng: dùng icon trong `assets/icons/`.
5. Cánh cối xay, vòi tưới, bánh máy kéo đang liền khối; tách bộ phận nếu cần animation.
