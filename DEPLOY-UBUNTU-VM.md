# Hướng dẫn Triển khai EasyWrite trên Ubuntu 24.04 LTS VM (Node.js 22 LTS + PM2)

Tài liệu hướng dẫn từng bước để triển khai **EasyWrite (Essay Atelier)** trực tiếp bằng **Node.js 22 LTS + npm + PM2** (không bắt buộc Docker) trên máy chủ Ubuntu **24.04 LTS (`x86_64`)** tại thư mục **`/opt/english-writing`**.

> **Ghi chú:** Các file Docker (`Dockerfile`, `docker-compose.yml`, `.dockerignore`) vẫn được giữ nguyên trong repo như một **phương thức triển khai tùy chọn**.
>
> **Nguyên tắc bảo mật:**
> - Ứng dụng chỉ bind vào **`127.0.0.1:10000`** (cấu hình sẵn trong `ecosystem.config.cjs`, không mở thẳng port `10000` ra Internet).
> - Kiểm thử ban đầu qua **SSH Port Forwarding**.
> - Khi mở cho người dùng ngoài Internet, chỉ cho traffic đi qua **Nginx Reverse Proxy** ở port **`80/443`** với **HTTPS (Let's Encrypt Certbot)**.
> - **Không** mở port database (`5432`), **không** commit `.env`, mật khẩu, API key hoặc `client_secret_*.json` lên Git.

---

## Mục lục

1. [Kiến trúc triển khai trên VM](#1-kiến-trúc-triển-khai-trên-vm)
2. [Bước 1 — Kiểm tra tài nguyên & dịch vụ đang chạy](#2-bước-1--kiểm-tra-tài-nguyên--dịch-vụ-đang-chạy)
3. [Bước 2 — Cài đặt Node.js 22 LTS, npm và PM2](#3-bước-2--cài-đặt-nodejs-22-lts-npm-và-pm2)
4. [Bước 3 — Pull code mới nhất trên branch setup](#4-bước-3--pull-code-mới-nhất-trên-branch-setup)
5. [Bước 4 — Kiểm tra & tái sử dụng file `.env`](#5-bước-4--kiểm-tra--tái-sử-dụng-file-env)
6. [Bước 5 — Cài dependencies, build & khởi chạy bằng PM2](#6-bước-5--cài-dependencies-build--khởi-chạy-bằng-pm2)
7. [Bước 6 — Tự khởi động lại sau khi reboot VM](#7-bước-6--tự-khởi-động-lại-sau-khi-reboot-vm)
8. [Bước 7 — Kiểm thử nội bộ qua SSH Port Forwarding](#8-bước-7--kiểm-thử-nội-bộ-qua-ssh-port-forwarding)
9. [Bước 8 — Cấu hình DNS, Nginx Reverse Proxy & HTTPS (Certbot)](#9-bước-8--cấu-hình-dns-nginx-reverse-proxy--https-certbot)
10. [Bước 9 — Firewall (UFW) & Google OAuth (tùy chọn)](#10-bước-9--firewall-ufw--google-oauth-tùy-chọn)
11. [Quản lý logs, trạng thái & cập nhật phiên bản](#11-quản-lý-logs-trạng-thái--cập-nhật-phiên-bản)
12. [Rollback & ngắt AI khẩn cấp](#12-rollback--ngắt-ai-khẩn-cấp)
13. [Xử lý sự cố thường gặp (Troubleshooting)](#13-xử-lý-sự-cố-thường-gặp-troubleshooting)
14. [Triển khai bằng Docker Compose (Tùy chọn)](#14-triển-khai-bằng-docker-compose-tùy-chọn)
15. [Checklist bảo mật trước khi mở public](#15-checklist-bảo-mật-trước-khi-mở-public)

---

## 1. Kiến trúc triển khai trên VM

```text
Internet (HTTPS :443 / HTTP :80)
        │
        ▼
   Nginx Reverse Proxy (trên Ubuntu host)
   ├── SSL/TLS termination (Certbot / Let's Encrypt)
   ├── SSE unbuffered proxy cho /api/grading/submit-stream
   └── Proxy về http://127.0.0.1:10000
        │
        ▼
   PM2 Process Manager (app: easywrite, fork, 1 instance)
   └── Node.js 22 LTS: dist/server/main.js (bind 127.0.0.1:10000)
       ├── REST API (/api/*) + SSE Streaming
       ├── React SPA (dist/client/) + SSG public pages (dist/pages/)
       ├── Static datasets (777 đề viết + biểu đồ Task 1 + bài mẫu)
       └── Tự động nạp cấu hình & bí mật từ /opt/english-writing/.env
        │
        ├──► Database: Supabase PostgreSQL (qua DATABASE_URL, SSL=true)
        └──► AI Gateway: ShopAIKey Gemini API (backend only, SHOPAIKEY_API_KEY)
```

> **Vì sao dùng `exec_mode: "fork"` và `instances: 1`?**
> Ứng dụng giữ L1 LRU grading cache, rate limiter, AI concurrency semaphore và circuit breaker trong RAM. Chạy 1 tiến trình duy nhất giúp tiết kiệm RAM, giữ trạng thái nhất quán và tránh lỗi tranh chấp quota/rate limit.

---

## 2. Bước 1 — Kiểm tra tài nguyên & dịch vụ đang chạy

Đăng nhập SSH vào VM (`ssh <user>@221.121.1.184`), sau đó kiểm tra:

```bash
cat /etc/os-release
nproc
free -h
df -h
ss -tulpn | grep -E ':(80|443|10000)\b' || echo "Port 80/443/10000 dang trong"
ls -la /opt/english-writing
```

**Yêu cầu khuyến nghị tối thiểu:**
- CPU: ≥ 1 vCPU (khuyên dùng 2 vCPU khi build Vite).
- RAM: ≥ 1 GB (khuyên dùng **2 GB RAM**). Nếu VM < 2 GB RAM và chưa có swap, nên tạo thêm 2 GB swap để bước `npm run build` không bị OOM (`Killed`):

```bash
swapon --show
# Chỉ chạy 2 dòng dưới nếu swapon --show trả về trống:
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

---

## 3. Bước 2 — Cài đặt Node.js 22 LTS, npm và PM2

> Nếu bạn dùng user non-root (ví dụ `deploy`), giữ quyền `sudo` khi cài gói hệ thống. Không cần chạy `apt upgrade` toàn hệ thống.

```bash
# 1. Gói cơ bản
sudo apt update
sudo apt install -y git curl ca-certificates gnupg

# 2. Cài Node.js 22 LTS (kèm npm) từ kho chính thức NodeSource
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# 3. Cài PM2 global
sudo npm install -g pm2

# 4. Kiểm tra phiên bản
node -v    # Kỳ vọng v22.x.x
npm -v
pm2 -v
```

*(Tùy chọn — có thể cài ngay hoặc để tới Bước 8 khi cấu hình domain):*
```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo systemctl enable nginx
```

---

## 4. Bước 3 — Pull code mới nhất trên branch setup

Vì bạn đã clone repository sẵn tại `/opt/english-writing`, chỉ cần fetch và pull đúng branch `feature/english-writing-vm-setup`:

```bash
cd /opt/english-writing
git fetch origin
git checkout feature/english-writing-vm-setup
git pull --ff-only origin feature/english-writing-vm-setup

# Kiểm tra đã có ecosystem.config.cjs và đúng commit mới nhất
git status
git log -n 3 --oneline
ls -la ecosystem.config.cjs
```

*(Nếu `git status` báo file bị sửa ngoài ý muốn trên VM trước đó, kiểm tra bằng `git diff` trước khi pull.)*

---

## 5. Bước 4 — Kiểm tra & tái sử dụng file `.env`

Ứng dụng tự động nạp `/opt/english-writing/.env` qua `dotenv/config` khi PM2 chạy `dist/server/main.js`.

```bash
cd /opt/english-writing
chmod 600 .env
# Kiểm tra tên các biến chính đã tồn tại (không in giá trị secret ra màn hình)
grep -E '^(NODE_ENV|PORT|HOST|APP_URL|COOKIE_SECURE|DATABASE_URL|DB_SSL|JWT_SECRET|SHOPAIKEY_API_KEY|AI_ENABLED|AI_TEST_PAGE_ENABLED|DATASET_DIR)=' .env | cut -d= -f1
```

Các giá trị cần lưu ý cho giai đoạn kiểm thử ban đầu (qua SSH tunnel):

```env
NODE_ENV=production
APP_URL=http://127.0.0.1:10000
COOKIE_SECURE=false
DATABASE_URL=postgresql://postgres.YOUR_PROJECT_REF:YOUR_PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres?pgbouncer=true
DB_SSL=true
DB_POOL_MAX=5
JWT_SECRET=... # >= 32 ký tự ngẫu nhiên
SHOPAIKEY_API_KEY=...
AI_ENABLED=true
AI_TEST_PAGE_ENABLED=false
DATASET_DIR=auto
```

> **Lưu ý:** `ecosystem.config.cjs` đã đặt sẵn **`HOST=127.0.0.1`** và **`PORT=10000`**, nên dù `.env` cũ của bạn đang có `HOST=0.0.0.0` (từ cấu hình Docker cũ) hoặc `PORT=3000`, tiến trình PM2 vẫn bind an toàn vào **`127.0.0.1:10000`**.
>
> Nếu chưa tạo `JWT_SECRET` mạnh, sinh nhanh bằng `openssl rand -base64 48` rồi dán vào `.env`.

---

## 6. Bước 5 — Cài dependencies, build & khởi chạy bằng PM2

```bash
cd /opt/english-writing

# 1. Cài dependencies chính xác theo package-lock.json
npm ci

# 2. Build backend (dist/server), frontend SPA (dist/client) và SSG public pages (dist/pages)
npm run build

# 3. Khởi chạy production bằng PM2 ecosystem config
pm2 start ecosystem.config.cjs --env production

# 4. Kiểm tra trạng thái & log khởi động
pm2 status
pm2 logs easywrite --lines 50 --nostream
```

*(Tùy chọn — khuyên dùng để tự xoay vòng log tránh đầy đĩa):*
```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 5
```

> **Lưu ý về `npm ci`:** Không dùng `--omit=dev` trước khi build, vì `vite`, `typescript` nằm trong `devDependencies` cần cho bước `npm run build`. Nếu muốn dọn nhẹ đĩa sau khi build, cứ giữ nguyên `node_modules` là gọn và ổn định nhất cho lần update sau.

---

## 7. Bước 6 — Tự khởi động lại sau khi reboot VM

```bash
# Lưu danh sách process PM2 hiện tại
pm2 save

# Sinh lệnh đăng ký PM2 vào systemd
pm2 startup
```

> **Quan trọng:** Lệnh `pm2 startup` sẽ in ra **một dòng lệnh `sudo env PATH=...`**. Hãy **copy và chạy đúng dòng lệnh đó**, sau đó chạy lại:
> ```bash
> pm2 save
> ```

Kiểm tra dịch vụ PM2 đã được enable trong systemd:
```bash
systemctl list-unit-files | grep -i pm2
```

---

## 8. Bước 7 — Kiểm thử nội bộ qua SSH Port Forwarding

### Trên VM:

```bash
# 1. Kiểm tra app CHỈ lắng nghe trên 127.0.0.1:10000 (không phải 0.0.0.0)
ss -tlnp | grep 10000

# 2. Health check API (kỳ vọng status:"ok" và database.ok:true)
curl -sS http://127.0.0.1:10000/api/health
echo ""

# 3. Kiểm tra trang chủ SSR/SSG trả HTTP 200
curl -sI http://127.0.0.1:10000/

# 4. Kiểm tra unknown API trả 404 JSON (không trả index.html)
curl -sS -o /dev/null -w "HTTP %{http_code}\n" http://127.0.0.1:10000/api/does-not-exist

# 5. Kiểm tra số lượng đề từ local dataset
curl -sS http://127.0.0.1:10000/api/topics/meta
echo ""
```

### Trên máy tính cá nhân (Windows PowerShell / Terminal):

```bash
ssh -L 10000:127.0.0.1:10000 <user>@221.121.1.184
```

Giữ cửa sổ SSH mở và truy cập trên trình duyệt:
- Ứng dụng: `http://127.0.0.1:10000`
- Health check: `http://127.0.0.1:10000/api/health`
- Thư viện đề: `http://127.0.0.1:10000/topics`

---

## 9. Bước 8 — Cấu hình DNS, Nginx Reverse Proxy & HTTPS (Certbot)

### 9.1. Trỏ DNS về IP VM (`221.121.1.184`)

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| `A` | `@` | `221.121.1.184` | Auto / 300 |
| `A` | `www` | `221.121.1.184` | Auto / 300 |

- Nếu dùng **Cloudflare**: để **DNS only (đám mây xám)** khi chạy Certbot lần đầu. Sau khi cấp SSL xong có thể bật lại Proxied, nhưng **bắt buộc** đặt **SSL/TLS → Full (strict)** (không chọn `Flexible` để tránh vòng lặp redirect `308`).
- Kiểm tra DNS trước khi xin SSL: `dig +short easywrite.io.vn` phải trả `221.121.1.184`.

### 9.2. Cấu hình Nginx Reverse Proxy (hỗ trợ SSE Streaming)

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo cp /opt/english-writing/deploy/nginx/easywrite.conf.example /etc/nginx/sites-available/easywrite

# Thay domain thật của bạn (ví dụ easywrite.io.vn)
sudo sed -i 's/your-domain.com/easywrite.io.vn/g' /etc/nginx/sites-available/easywrite

sudo ln -sf /etc/nginx/sites-available/easywrite /etc/nginx/sites-enabled/easywrite
sudo rm -f /etc/nginx/sites-enabled/default

sudo nginx -t
sudo systemctl reload nginx
```

Template Nginx đã tách riêng `location = /api/grading/submit-stream` với `proxy_buffering off;`, `proxy_cache off;`, `gzip off;` và `proxy_read_timeout 300s;` để chấm bài SSE streaming hiển thị theo thời gian thực.

### 9.3. Bật HTTPS với Certbot & cập nhật `.env`

```bash
sudo certbot --nginx -d easywrite.io.vn -d www.easywrite.io.vn
sudo certbot renew --dry-run
```

Sau khi HTTPS hoạt động, mở `/opt/english-writing/.env`:
```env
APP_URL=https://easywrite.io.vn
COOKIE_SECURE=true
```

Restart ứng dụng để nạp lại `.env`:
```bash
pm2 restart easywrite --update-env
```

---

## 10. Bước 9 — Firewall (UFW) & Google OAuth (tùy chọn)

### Firewall UFW

> Luôn `allow OpenSSH` **trước** khi `ufw enable` để tránh mất kết nối SSH!

```bash
sudo ufw status verbose
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'   # Mở port 80 & 443
# KHÔNG mở port 10000 hoặc 5432
sudo ufw enable
sudo ufw status numbered
```

### Google OAuth (tùy chọn)

1. Vào Google Cloud Console → **APIs & Services → Credentials → OAuth 2.0 Client IDs**.
2. Thêm Redirect URI: `https://easywrite.io.vn/api/auth/google/callback`.
3. Điền `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` vào `/opt/english-writing/.env`.
4. Chạy `pm2 restart easywrite --update-env`.

---

## 11. Quản lý logs, trạng thái & cập nhật phiên bản

### Xem trạng thái & logs

```bash
pm2 status
pm2 show easywrite
pm2 logs easywrite --lines 100         # Real-time (Ctrl+C để thoát)
pm2 logs easywrite --err --lines 50    # Chỉ xem stderr
pm2 monit                              # Theo dõi CPU / RAM trực tiếp
```

### Cập nhật phiên bản mới

```bash
cd /opt/english-writing
git fetch origin
git pull --ff-only origin feature/english-writing-vm-setup
npm ci
npm run build
pm2 restart ecosystem.config.cjs --env production --update-env
pm2 save
curl -sS http://127.0.0.1:10000/api/health
```

---

## 12. Rollback & ngắt AI khẩn cấp

### Rollback về commit ổn định trước đó

```bash
cd /opt/english-writing
git log --oneline -n 10
git checkout <commit_on_dinh>
npm ci
npm run build
pm2 restart ecosystem.config.cjs --env production --update-env
curl -sS http://127.0.0.1:10000/api/health
```

### Ngắt AI khẩn cấp (không cần build lại)

Đặt `AI_ENABLED=false` trong `/opt/english-writing/.env`, sau đó chạy:
```bash
pm2 restart easywrite --update-env
```

---

## 13. Xử lý sự cố thường gặp (Troubleshooting)

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
| --- | --- | --- |
| `EADDRINUSE` trên port `10000` | Tiến trình khác đang chiếm port `10000` | `ss -tulpn \| grep 10000`; dừng tiến trình cũ (ví dụ container Docker cũ nếu có) hoặc đổi `PORT` trong `ecosystem.config.cjs` và `proxy_pass` trong Nginx. |
| `npm run build` bị `Killed` | Hết RAM khi build Vite | Thêm 2 GB swap (Bước 1) rồi chạy lại `npm run build`. |
| `502 Bad Gateway` từ Nginx | PM2 app chưa chạy hoặc crash | Kiểm tra `pm2 status`, `pm2 logs easywrite --err --lines 50`, `curl http://127.0.0.1:10000/api/health`. |
| `/api/health` trả `"status":"degraded"` | `DATABASE_URL` sai, chưa URL-encode mật khẩu, hoặc sai `DB_SSL` | Kiểm tra log PM2; Supabase dùng `DB_SSL=true` & port `6543`. |
| Đăng nhập xong F5 bị đăng xuất | `COOKIE_SECURE=true` khi đang test `http://` | Test HTTP tunnel dùng `COOKIE_SECURE=false`; khi dùng HTTPS đổi thành `COOKIE_SECURE=true` rồi `pm2 restart easywrite --update-env`. |
| `403 CSRF_ORIGIN_MISMATCH` | `APP_URL` không khớp domain đang mở | Sửa `APP_URL` trong `.env` rồi `pm2 restart easywrite --update-env`. |
| SSE chấm bài bị đứng rồi trả hết 1 lần | Nginx đang buffer/gzip SSE | Kiểm tra `location = /api/grading/submit-stream` có `proxy_buffering off;` và `gzip off;`. |
| Vòng lặp redirect `308` | Cloudflare đặt SSL mode `Flexible` | Đổi Cloudflare **SSL/TLS → Full (strict)**. |
| PM2 không tự chạy lại sau reboot | Chưa chạy dòng lệnh `sudo env ...` do `pm2 startup` in ra hoặc quên `pm2 save` | Chạy lại `pm2 startup`, thực thi dòng `sudo env ...`, rồi `pm2 save`. |
| Đổi `.env` nhưng app chưa nhận | Chưa restart PM2 | Chạy `pm2 restart easywrite --update-env`. |

---

## 14. Triển khai bằng Docker Compose (Tùy chọn)

Dự án **không bắt buộc Docker**, nhưng vẫn giữ nguyên `Dockerfile`, `docker-compose.yml` và `.dockerignore` nếu bạn muốn chạy bằng container (lưu ý dừng PM2 trước nếu dùng chung port `10000`):

```bash
cd /opt/english-writing
# Dừng bản PM2 nếu đang chạy trên port 10000
pm2 stop easywrite

# Chế độ mặc định (Supabase PostgreSQL bên ngoài)
docker compose up -d --build

# Hoặc test cô lập với PostgreSQL local trong mạng Docker nội bộ
docker compose --profile local-db up -d --build
```

---

## 15. Checklist bảo mật trước khi mở public

- [ ] File `.env` có quyền `chmod 600 .env` và **không** được commit vào Git.
- [ ] `JWT_SECRET` dài ≥ 32 ký tự ngẫu nhiên.
- [ ] `NODE_ENV=production` và `AI_TEST_PAGE_ENABLED=false`.
- [ ] `HOST=127.0.0.1` và `PORT=10000` (kiểm tra `ss -tlnp | grep 10000` chỉ hiện `127.0.0.1:10000`).
- [ ] `COOKIE_SECURE=true` và `APP_URL=https://<your-domain>` sau khi bật HTTPS.
- [ ] UFW chỉ mở `22`, `80`, `443` (không mở `10000` hay `5432`).
- [ ] Certbot `renew --dry-run` thành công.
- [ ] `pm2 startup` + `pm2 save` đã hoàn tất để tự chạy lại sau reboot.
- [ ] `GET /api/submissions` khi chưa đăng nhập trả về `401`.
