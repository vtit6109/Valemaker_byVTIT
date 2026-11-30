# Chạy ValeMaker Online trên máy phát triển

API hỗ trợ đăng ký, đăng nhập bằng tên/mật khẩu và lưu nông trại theo tài khoản.
Người chơi vẫn có thể chọn Chơi khách; nông trại khách chỉ lưu trên trình duyệt.
Hướng dẫn này chỉ dùng **`myfarm_test`**. Chưa triển khai lên mạng thật.

## 1. Chuẩn bị

- Mở terminal tại thư mục gốc repo (nơi có `package.json`).
- Dùng Node.js ≥ 22.6 và chạy `npm ci` tại thư mục gốc.
- PostgreSQL đã chạy và quản trị viên đã cấp tài khoản `myfarm_app` cùng database
  `myfarm_test`. Tài khoản cần quyền tạo bảng/chạy migration trong database test.

- Cổng mặc định: API 8787, Vite 5174 và preview 4174.

## 2. Tạo cấu hình riêng

Nếu chưa có `.env`, sao chép mẫu tại gốc repo; `-n` giữ nguyên file đã tồn tại:

```sh
cp -n .env.example .env
chmod 600 .env
```

Dùng trình soạn thảo để điền `.env` cục bộ theo `.env.example`:

- `NODE_ENV=development`.
- `PORT=8787` để khớp proxy của Vite.
- `PUBLIC_APP_URL=http://localhost:5174` là địa chỉ mở game.
- `DATABASE_URL_TEST`: URL do quản trị viên cấp, đường dẫn phải kết thúc chính xác
  bằng `/myfarm_test`; điền mật khẩu thật tại máy, mã hóa ký tự đặc biệt theo URL.
  `DATABASE_URL` chỉ là dự phòng nếu thiếu `DATABASE_URL_TEST`; cũng chỉ được trỏ
  `myfarm_test` trong môi trường này.
- `SESSION_TTL_DAYS=30`: thời hạn phiên, cho phép số ngày nguyên từ 1 đến 400.
- `TRUST_PROXY=cloudflare` chỉ tin `CF-Connecting-IP` hợp lệ từ socket loopback; `none` dùng IP socket; ngoài production có thể để trống. Production bắt buộc chọn `cloudflare` hoặc `none`.
- `STATIC_DIR=dist` phục vụ game từ thư mục build; để trống tắt. Xem [hướng dẫn deploy](DEPLOY.md).

**Không in `.env`, gửi giá trị thật vào chat/log, hoặc commit file này.** File mẫu
không phải cấu hình chạy thật. Các lệnh API/migration tự đọc `.env` bằng Node.

Ngoài production, API chỉ chấp nhận tên DB `myfarm_test`. Production chỉ chấp nhận
`myfarm_prod` từ `DATABASE_URL_PROD` và bắt buộc có `PUBLIC_APP_URL`. Guard kiểm tên
trong URL trước kết nối và `SELECT current_database()` trên từng kết nối mới trước
truy vấn nghiệp vụ; sai tên sẽ từ chối khởi động/truy vấn, không in URL hay mật khẩu.
Migration chỉ cho phép `myfarm_test` ngoài production; production yêu cầu thêm `npm run db:migrate -- --prod` và kiểm đúng `myfarm_prod` trước DDL.

## 3. Tạo/cập nhật bảng

Tại thư mục gốc repo:

```sh
npm run db:migrate
```

Thành công sẽ báo số migration mới. Chạy lại an toàn: bỏ qua file đã áp dụng.
Migration kiểm tên database thực tế trước DDL và chạy từng file SQL trong transaction.
Không tự sửa file migration cũ đã chạy hoặc chuyển URL sang database ứng dụng khác.

## 4. Chạy trong hai terminal

Terminal thứ nhất, tại gốc repo:

```sh
npm run dev:api
```

Đợi dòng `API ValeMaker đang chạy tại http://127.0.0.1:8787`.
API chỉ mở cổng sau khi kết nối và kiểm tên DB thành công, chỉ nghe `127.0.0.1`.

Terminal thứ hai, cũng tại gốc repo:

```sh
npm run dev
```

Mở **http://localhost:5174**. Vite proxy các yêu cầu `/api` tới API 8787.
Chọn Đăng ký với tài khoản thử mới hoặc Đăng nhập. Chơi, lưu rồi tải lại trang để
kiểm nông trại được tải từ máy chủ. Có thể đăng nhập cùng tài khoản trên trình duyệt
khác. Đăng xuất rồi chọn Chơi khách để quay lại nông trại khách trên máy.
Dừng mỗi terminal bằng Ctrl+C. `npm run start:api` chạy API không có chế độ watch.

### Thử trên điện thoại trong mạng nhà

Giữ API chạy như trên, thay terminal Vite bằng `npm run dev:lan` khi cần thử.
Lệnh này nghe **0.0.0.0:5174**; Vite in địa chỉ **Network** của máy. Nối điện thoại
vào cùng Wi-Fi, mở `http://<IP-LAN-của-máy>:5174`, thử dọc/ngang, đăng nhập và lưu.
`/api` vẫn qua proxy tới **127.0.0.1:8787**, API không mở ra LAN. Proxy đặt rõ
`changeOrigin: false` để giữ Host của trang (cú pháp proxy chuỗi của Vite đổi Host
sang API). Vì vậy Origin LAN khớp origin request ở dev; không cần nới `jsonGuard`.
Cookie/localStorage riêng theo host: tài khoản cần đăng nhập lại trên địa chỉ LAN.
Đăng nhập/lưu cần API và database test sẵn có; Chơi khách dùng được khi API tắt.
Kết thúc thử, **Ctrl+C** terminal LAN; bật lại `npm run dev` nếu tiếp tục làm trên máy.
`npm run dev` giữ nguyên chỉ nghe **127.0.0.1:5174**. Không có HTTPS/PWA trong bước này.

Ngoài production, `localhost` và `127.0.0.1` cùng scheme/cổng của `PUBLIC_APP_URL`
đều được chấp nhận làm Origin. Cookie và localStorage vẫn riêng theo host: nên dùng
nhất quán một địa chỉ khi chơi thử. Trong production, Origin nếu được gửi phải
khớp chính xác origin đã cấu hình qua `PUBLIC_APP_URL`; Host của request không mở
rộng danh sách cho phép. Client nội bộ không gửi Origin vẫn được chấp nhận.

## 5. Kiểm tra API

Mở http://localhost:5174/api/health trên trình duyệt, hoặc chạy:

```sh
curl -i http://127.0.0.1:8787/api/health
curl -i http://localhost:5174/api/health
```

Bình thường trả HTTP 200 và `{"ok":true,"db":true}`. Nếu DB mất kết nối sau khi API
đã chạy, health trả 503 và `{"ok":false,"db":false}`. Nếu API chưa khởi động được,
bạn sẽ gặp lỗi kết nối hoặc lỗi proxy thay vì JSON health.

| API | Kết quả chính |
|---|---|
| POST `/api/auth/register` | 201 và cookie; dữ liệu sai 400; tên/email trùng 409; quá giới hạn 429 |
| POST `/api/auth/login` | 200 và cookie; sai thông tin 401; quá giới hạn 429 |
| POST `/api/auth/logout` | 204, xóa phiên và cookie |
| GET `/api/auth/me` | 200 với tài khoản hiện tại, hoặc 401 |
| GET `/api/farms` | Danh sách nông trại và giới hạn |
| POST `/api/farms` | Tạo nông trại với `name` |
| PATCH `/api/farms/:id` | Đổi tên bằng `name` |
| DELETE `/api/farms/:id` | Xóa với `confirmName` khớp tên; không xóa nông trại cuối |
| GET `/api/save?farm=<id>` | 200 với save/revision/updatedAt; 404 nếu chưa có; 401 nếu chưa đăng nhập |
| PUT `/api/save?farm=<id>` | 200 khi lưu thành công; 409 khi revision đã đổi; 401 nếu chưa đăng nhập |

`?farm=<id>` chọn nông trại thuộc tài khoản; nếu bỏ qua, dùng nông trại đầu tiên.

POST/PUT/PATCH/DELETE có body yêu cầu `Content-Type: application/json`. Auth nhận tối đa 16 KiB; save
nhận tối đa 1 MiB, kiểm byte thực và phiên bản save. Save cần đăng nhập trước khi
đọc body. Mật khẩu dùng scrypt; DB chỉ giữ hash token phiên. Cookie có HttpOnly,
SameSite=Lax, Path=/ và thêm Secure khi production.

Đăng ký nhận tối đa **5 yêu cầu/giờ/IP socket**, tính cả thành công, dữ liệu sai,
JSON lỗi và yêu cầu bị guard từ chối; lượt thứ 6 trả 429. Đăng nhập chặn sau 5 lần
sai/15 phút theo cặp IP socket + tên không phân biệt hoa thường. 429 có `Retry-After`
và `retryAfter` tính bằng giây. Hai bộ đếm độc lập, nằm trong bộ nhớ, tối đa 10.000
khóa mỗi bộ, tối đa 20 tên theo mỗi IP cho đăng nhập, tự dọn hết hạn và loại khóa cũ nhất khi đầy; mất khi restart API.
IPv6 được gom theo /64, IPv4-mapped được tính theo IPv4. Không tin `X-Forwarded-For`; `CF-Connecting-IP` chỉ được tin khi cấu hình Cloudflare và socket loopback. Qua Vite, nhiều
người có thể chung IP socket của proxy và chung hạn mức đăng ký.

## 6. Reset dữ liệu thử an toàn

Chỉ làm khi chấp nhận **mất toàn bộ tài khoản, phiên và nông trại trong `myfarm_test`**.
Dừng API bằng Ctrl+C. Nếu có công cụ `psql` sẵn, kết nối đích danh database test;
`-W` hỏi mật khẩu riêng, không đưa mật khẩu vào lệnh hay lịch sử terminal:

```sh
psql -h 127.0.0.1 -p 5432 -U myfarm_app -d myfarm_test -W
```

Trong `psql`, kiểm `SELECT current_database();` phải ra `myfarm_test`. Khối sau
kiểm lại tên ngay trong cùng thao tác xóa; sai tên sẽ báo lỗi trước TRUNCATE:

```sql
DO $$
BEGIN
  IF current_database() <> 'myfarm_test' THEN
    RAISE EXCEPTION 'Chỉ được reset myfarm_test';
  END IF;
  TRUNCATE TABLE public.farm_saves, public.farms, public.saves, public.sessions, public.users RESTART IDENTITY;
END
$$;
```

Giữ nguyên schema và bảng `schema_migrations`; không cần chạy lại migration sau
reset này. Gõ `\q` để thoát rồi bật lại API. Không dùng `DROP DATABASE`, không đổi
lệnh sang `myfarm_prod`, không đụng database khác. Nếu thiếu psql/quyền, nhờ quản
trị viên thực hiện đúng trên `myfarm_test`; không cài thêm công cụ ở bước này.

Reset DB không xóa dữ liệu trình duyệt. Khi kiểm lại, dùng hồ sơ trình duyệt sạch
hoặc xóa có chọn lọc cookie ValeMaker và các key `myfarm_save_u<id>` của origin đang thử
để tránh dùng dự phòng từ tài khoản test cũ. Key `myfarm_save` là nông trại khách;
chỉ xóa nếu cũng muốn bỏ nông trại khách.

## 7. Lỗi thường gặp

| Dấu hiệu | Cách xử lý |
|---|---|
| Báo thiếu `.env` hoặc biến DB | Tạo cấu hình từ mẫu, điền URL test; chạy lệnh tại gốc repo. Không gửi file thật để nhờ kiểm tra. |
| Báo chỉ được dùng DB chỉ định / DB thực tế sai tên | Sửa cấu hình về `myfarm_test` khi dev; nhờ quản trị viên kiểm đích kết nối. Giữ nguyên guard bảo vệ DB dùng chung. |
| API không khởi động / health 503 | Kiểm PostgreSQL có sẵn, thông tin kết nối và quyền trên `myfarm_test`; không đổi cấu hình hệ thống dùng chung. |
| Migration thất bại | Đọc mã lỗi và tên file được báo; kiểm quyền/bảng trong `myfarm_test`. `23505` có thể do email trùng trước migration unique index. |
| Không mở được cổng / proxy lỗi | Dừng API/Vite trùng đã mở, giữ API 8787 và Vite 5174. Không chiếm cổng dịch vụ khác. |
| 403 nguồn gửi không hợp lệ | Kiểm scheme/host/cổng của trang so với `PUBLIC_APP_URL`; production không nhận alias hoặc origin API riêng. |
| 415 cần JSON | Gửi `Content-Type: application/json`; form trong game đã làm sẵn. |
| 429 thử quá nhiều lần | Chờ số giây trong `Retry-After`; qua proxy, các trình duyệt có thể chung hạn mức. |
| 401 phiên hết hạn | Đăng nhập lại. Khi chơi tài khoản, bản dự phòng riêng vẫn nằm trên máy. |
| 409 khi lưu | Tab/máy khác đã lưu mới hơn: chọn Tải bản mới nhất hoặc xác nhận Ghi đè bằng bản này trong game. |
| Thiếu PUBLIC_APP_URL khi production | Cấu hình URL công khai trước khi chạy production; lượt phát triển này giữ NODE_ENV=development. |

## 8. Kiểm tra mã

```sh
npm run test
npm run build
```

`npm run test` không tự nạp `.env`; test DB thật được bỏ qua khi thiếu
`DATABASE_URL_TEST`. Test guard dùng DB giả nên không kết nối PostgreSQL.
Chỉ khi được phép kiểm DB test thật, chạy:

```sh
node --env-file=.env --experimental-strip-types --test --test-isolation=none --test-timeout=60000 tests/server*.test.mjs
```

Test DB thật chỉ nhận `DATABASE_URL_TEST` trỏ `myfarm_test` và dọn đúng dữ liệu test
ngẫu nhiên do nó tạo.

## Giới hạn hiện tại (trước khi deploy)

- Nếu không bật `TRUST_PROXY=cloudflare`, proxy có thể gộp nhiều người dùng vào một IP socket.
- Server chỉ kiểm tra phiên bản và dạng cơ bản, chưa kiểm cấu trúc nội dung save.
- Mã 409 khi đăng ký có thể tiết lộ email đã đăng ký.
- `/api/health` công khai.
