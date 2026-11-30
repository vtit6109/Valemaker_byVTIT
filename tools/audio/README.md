# ValeMaker – Sound Effects (83 âm thanh)

Công cụ sinh âm thanh. File âm thanh thật nằm ở `public/assets/audio/`.

Toàn bộ được **tổng hợp bằng code** (`_generator_synth.py`, Python + numpy/scipy + ffmpeg) → không dính bản quyền, sửa/sinh lại tùy ý:
`python3 tools/audio/_generator_synth.py out/audio` (chép kết quả vào `public/assets/audio/`)

- Định dạng: `.ogg` (Vorbis, chính) + `.mp3` (fallback cho Safari/iOS). Mono 44.1 kHz.
- `sounds.json`: manifest — key → `file` (không đuôi), `category`, `bus` (ui/sfx/ambience/music), `volume` mặc định, `loop`, `spatial`, `duration`, `desc`.
- `groups`: các biến thể ngẫu nhiên (vd. `footstep_grass` → 4 file) để phát xoay vòng + random pitch.
- `preview.html`: chép tạm vào `public/assets/audio/` rồi mở qua `npm run dev` để nghe thử (để ở đây để không bị đóng gói vào bản online).

Thư mục: ui, reward, farming, player, fishing, building, animals, ambience, music.

Ghi chú: tiếng vật nuôi (gà, bò, cừu, heo, vịt) là bản synth tạm — nếu cần chân thực hơn có thể thay bằng file CC0 (vd. Kenney.nl, freesound.org lọc CC0) giữ nguyên tên file.
