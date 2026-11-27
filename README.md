# ValeMaker

ValeMaker là game nông trại 3D trên trình duyệt: trồng cây, chăm vật nuôi, xây dựng và khám phá nông trại. Có thể chơi khách ngay trên máy, không cần chạy server; dữ liệu khách được lưu trong trình duyệt.

## Bắt đầu

Cần Node.js ≥ 22.6 và npm. Tại thư mục dự án:

```sh
npm ci
npm run dev
```

Mở http://localhost:5174 và chọn Chơi khách. Các lệnh khác:

```sh
npm run build
npm run test
```

Lệnh test dùng GNU `timeout`: cần Linux hoặc macOS có GNU coreutils và lệnh `timeout` trên PATH.

## Điều khiển chính

- **WASD**: di chuyển; giữ **Shift** để chạy.
- **1–9, 0, X**: chọn công cụ; giữ **E** để thao tác liên tục.
- **T**: máy kéo; **M**: chợ; **J**: nhiệm vụ; **H**: hướng dẫn.
- **Esc**: đóng bảng hoặc mở menu; **F5**: lưu nhanh.

## Chạy API + PostgreSQL (không bắt buộc)

Để đăng ký tài khoản và lưu nông trại trên server, xem [hướng dẫn server](server/README.md). Lệnh `npm run db:migrate` chỉ chạy với database tên `myfarm_test`.

## Cấu trúc

- `src/`: game, thế giới, hệ thống và giao diện.
- `server/`: API và migration PostgreSQL.
- `public/assets/`: mô hình, hình ảnh và dữ liệu game.
- `tests/`: kiểm thử Node.

## Giấy phép

Mã nguồn theo MIT; tài nguyên trong `public/assets/` giữ toàn quyền. Xem [LICENSE](LICENSE).
