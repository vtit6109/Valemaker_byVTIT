# Deploy ValeMaker online (có đăng ký tài khoản)

Tài liệu cho người vận hành, tự làm từng bước trên máy chủ. Mọi lệnh chạy bằng tài khoản thường,
không cần `sudo`, trừ phần PostgreSQL do quản trị viên DB làm.

> Cần T-096, T-100, T-101 đã merge. Các task này thêm `npm run db:migrate -- --prod`, biến `TRUST_PROXY` (bắt buộc ở production), `STATIC_DIR`, CSP và cookie `__Host-myfarm_session`.

## Sơ đồ

```
Người chơi ──https──> Cloudflare ──Tunnel──> máy chủ 127.0.0.1:8790
                                              ├─ /api/*  → API (Hono) → PostgreSQL myfarm_prod
                                              └─ còn lại → file game trong dist/
```

- Game và API dùng **chung một tên miền**, nên cookie đăng nhập và bộ kiểm tra nguồn gửi chạy y như lúc dev.
- API chỉ nghe ở `127.0.0.1`. Bên ngoài chỉ vào được qua Tunnel.
- Bản prod dùng cổng **8790**. Cổng 8787 để dành cho API dev, 3000/5432/5173/4173 thuộc dịch vụ khác.

## 0. Chuẩn bị (làm một lần)

- [ ] Có một tên miền đã thêm vào Cloudflare (gói Free là đủ). Ví dụ trong tài liệu này dùng `valemaker.example.com`.
- [ ] Quản trị viên PostgreSQL tạo database `myfarm_prod`. Chủ sở hữu, hoặc người có quyền tạo bảng trong schema `public`, là tài khoản `myfarm_app`. Mật khẩu phải khác với mật khẩu dev.
- [ ] Máy chủ có Node ≥ 22.6 (máy này đã có sẵn, không cài thêm) và có `cloudflared`.

## 1. Thư mục prod riêng

Không chạy prod trong thư mục dev, vì hai bên cần hai file `.env` khác nhau:

```sh
git clone ~/workspace/games/myfarm ~/valemaker-prod   # hoặc clone từ GitHub
cd ~/valemaker-prod
git checkout main
npm ci
npm run build          # tạo dist/
npm run test           # phải pass
```

## 2. File `.env` của prod

```sh
cp .env.example .env
chmod 600 .env
```

Sửa bằng trình soạn thảo. **Không** gửi nội dung file này cho ai, kể cả Claude:

```
NODE_ENV=production
PORT=8790
PUBLIC_APP_URL=https://valemaker.example.com     # đúng y địa chỉ người chơi mở, không có / ở cuối
SESSION_TTL_DAYS=30
DATABASE_URL_PROD="postgresql://myfarm_app:<mat_khau_prod>@127.0.0.1:5432/myfarm_prod"
TRUST_PROXY=cloudflare
STATIC_DIR=dist
# CSP_REPORT_ONLY=1        # chỉ bật tạm nếu nghi CSP chặn nhầm thứ gì (xem mục 11)
```

- `TRUST_PROXY=cloudflare` là bắt buộc: thiếu thì API không khởi động.
- Không điền `DATABASE_URL` hay `DATABASE_URL_TEST` ở đây.
- Ký tự đặc biệt trong mật khẩu phải mã hóa URL, ví dụ `@` → `%40`.

## 3. Sao lưu rồi tạo bảng

Lần đầu DB còn trống, nhưng từ lần cập nhật sau **luôn sao lưu trước**. File sao lưu chứa email và mã băm mật khẩu, nên thư mục chỉ mình bạn đọc được:

```sh
mkdir -p ~/valemaker-backup
chmod 700 ~/valemaker-backup
pg_dump -h 127.0.0.1 -U myfarm_app -d myfarm_prod -W -Fc -f ~/valemaker-backup/prod-$(date +%Y%m%d-%H%M).dump
npm run db:migrate -- --prod
```

Chạy migration thành công sẽ báo số migration mới. Chạy lại cũng an toàn.

### Sao lưu tự động mỗi ngày (nên làm)

1. Cho `pg_dump` đọc mật khẩu mà không hỏi: tạo `~/.pgpass` một dòng
   `127.0.0.1:5432:myfarm_prod:myfarm_app:<mat_khau_prod>` rồi `chmod 600 ~/.pgpass`.
2. `crontab -e`, thêm dòng (3 giờ sáng mỗi ngày, giữ 14 ngày gần nhất):

```cron
0 3 * * * pg_dump -h 127.0.0.1 -U myfarm_app -d myfarm_prod -Fc -f ~/valemaker-backup/prod-$(date +\%Y\%m\%d).dump && find ~/valemaker-backup -name 'prod-*.dump' -mtime +14 -delete
```

3. Hôm sau kiểm tra `ls -l ~/valemaker-backup` có file mới. Thỉnh thoảng chép một bản ra máy khác hoặc ổ ngoài.

## 4. Chạy thử API

```sh
npm run start:api
```

- Đợi dòng `API ValeMaker đang chạy tại http://127.0.0.1:8790`.
- Mở terminal khác và chạy `curl -i http://127.0.0.1:8790/api/health`. Kết quả phải là `200 {"ok":true,"db":true}`.
- Chạy `curl -I http://127.0.0.1:8790/`. Kết quả phải là `200`, kèm `Cache-Control: no-cache`.
- Xong thì Ctrl+C.

## 5. Giữ API luôn chạy (systemd của người dùng, không cần sudo)

Tạo file `~/.config/systemd/user/valemaker.service`:

```ini
[Unit]
Description=ValeMaker API + game
After=network-online.target

[Service]
WorkingDirectory=%h/valemaker-prod
ExecStart=<duong-dan-node> --env-file=.env server/index.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

Thay `<duong-dan-node>` bằng kết quả của lệnh `command -v node`. Đó là đường dẫn đầy đủ, vì systemd không đọc PATH của terminal.

```sh
systemctl --user daemon-reload
systemctl --user enable --now valemaker
systemctl --user status valemaker        # phải là active (running)
journalctl --user -u valemaker -n 50      # xem log
loginctl enable-linger $USER              # để API tiếp tục chạy khi bạn đăng xuất
```

## 6. Cloudflare Tunnel

Máy này **đã có cloudflared phục vụ một website khác**. Bạn chỉ **thêm một dòng** cho ValeMaker, không xóa dòng cũ.

**Nếu dùng chung tunnel đang có:** mở file cấu hình của tunnel đó, thường là `~/.cloudflared/config.yml` hoặc `/etc/cloudflared/config.yml`. Thêm dòng ValeMaker **phía trên** dòng `- service: http_status:404` ở cuối:

```yaml
ingress:
  # ... các dòng của website cũ giữ nguyên ...
  - hostname: valemaker.example.com
    service: http://127.0.0.1:8790
  - service: http_status:404
```

Sau đó:

```sh
cloudflared tunnel route dns <ten-tunnel> valemaker.example.com
# khởi động lại cloudflared theo cách website cũ đang chạy (service hệ thống hoặc lệnh riêng)
```

**Nếu muốn tunnel riêng:** chạy `cloudflared tunnel create valemaker`, rồi tạo một file config riêng có ingress như trên và chạy nó thành service riêng.

## 7. Cài đặt trên trang Cloudflare (gói Free)

- [ ] **SSL/TLS:** chọn `Full`. Tunnel đã mã hóa sẵn, không cần chứng chỉ trên máy.
- [ ] **Always Use HTTPS:** bật.
- [ ] **Caching:** để mặc định. Cloudflare không cache JSON của `/api`. Sau mỗi lần deploy, bấm *Purge Everything* nếu thấy người chơi còn bản cũ.
- [ ] **Bắt buộc – Security → WAF → Rate limiting rules** (gói Free có 1 rule): đường dẫn bắt đầu bằng `/api/auth/`, tối đa 20 yêu cầu/phút mỗi IP, quá thì chặn 10 giây. Đây là lớp chặn spam đăng nhập trước khi tới máy chủ.
- [ ] **SSL/TLS → Edge Certificates → HSTS:** bật, `max-age` 6 tháng, **chưa** bật *include subdomains*/*preload* nếu tên miền còn trang khác chưa chạy HTTPS. Chỉ bật sau khi đã mở được game bằng `https` ổn định.
- [ ] *(Tùy chọn)* **Bot Fight Mode:** chỉ bật nếu bị spam đăng ký. Bật xong thì thử lại đăng ký trên điện thoại.

## 8. Kiểm tra sau khi lên mạng

- [ ] Mở `https://valemaker.example.com/api/health`, phải thấy `{"ok":true,"db":true}`.
- [ ] Mở trang game: tab ghi "ValeMaker - Thung Lũng của bạn", console không có lỗi đỏ.
- [ ] **Đăng ký** tài khoản mới → chơi → lưu → tải lại trang thì còn tiến độ.
- [ ] Đăng nhập cùng tài khoản trên **điện thoại** (4G, không dùng Wi-Fi nhà): thấy đúng nông trại.
- [ ] Đăng xuất → Chơi khách vẫn dùng được.
- [ ] Đăng nhập sai 6 lần liên tiếp thì báo "thử quá nhiều lần". Thử ngay trên máy khác thì vẫn đăng nhập được, nghĩa là giới hạn tính theo IP thật của từng người.

## 9. Cập nhật bản mới

```sh
cd ~/valemaker-prod
pg_dump -h 127.0.0.1 -U myfarm_app -d myfarm_prod -W -Fc -f ~/valemaker-backup/prod-$(date +%Y%m%d-%H%M).dump
git rev-parse --short HEAD > ~/valemaker-backup/last-good.txt   # ghi lại bản đang chạy
git pull && npm ci && npm run test && npm run build
npm run db:migrate -- --prod
systemctl --user restart valemaker
```

Làm lại mục 8, ít nhất phần health, đăng nhập và lưu.

## 10. Quay lại bản cũ

```sh
cd ~/valemaker-prod
git checkout $(cat ~/valemaker-backup/last-good.txt)
npm ci && npm run build
systemctl --user restart valemaker
```

Nếu bản mới đã đổi bảng trong DB, nhờ quản trị viên phục hồi từ file `.dump` gần nhất:
`pg_restore --clean -d myfarm_prod <file>`. Lệnh này **mất dữ liệu phát sinh sau lúc sao lưu**.

## 11. Lỗi thường gặp

| Dấu hiệu | Xử lý |
|---|---|
| Cloudflare báo lỗi 502/1033 | API chưa chạy (`systemctl --user status valemaker`) hoặc ingress sai cổng 8790 |
| 403 "nguồn gửi không hợp lệ" | `PUBLIC_APP_URL` phải khớp đúng `https://tên-miền`, không thừa `/` hay `www` |
| Đăng nhập xong tải lại lại bị đăng xuất | Trang phải mở bằng `https` (bật Always Use HTTPS). Cookie prod có cờ Secure. |
| Mọi người cùng bị 429 khi đăng ký | Thiếu `TRUST_PROXY=cloudflare`, hoặc tunnel không trỏ vào `127.0.0.1` |
| API không khởi động, log ghi "Production cần TRUST_PROXY" | Thêm `TRUST_PROXY=cloudflare` vào `.env` rồi `systemctl --user restart valemaker` |
| 503 "Máy chủ đang bận" khi đăng nhập | Quá nhiều người đăng nhập cùng lúc (hoặc bị spam). Đợi vài giây; nếu kéo dài, kiểm luật rate limit trên Cloudflare |
| Game trắng, console báo "Content Security Policy" | Đặt `CSP_REPORT_ONLY=1`, restart, chụp lỗi console gửi Claude; xong nhớ xóa dòng đó |
| Sau khi cập nhật lên bản có T-101 ai cũng bị đăng xuất | Bình thường: cookie đổi tên thành `__Host-myfarm_session`, mọi người đăng nhập lại một lần |
| Migration từ chối | Thiếu `-- --prod`, `NODE_ENV` khác `production`, hoặc URL không kết thúc bằng `/myfarm_prod` |
| Người chơi thấy bản cũ | Purge cache trên Cloudflare; tải lại mạnh (Ctrl+Shift+R) |
