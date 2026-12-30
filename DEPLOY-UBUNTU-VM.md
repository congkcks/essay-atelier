# Hướng dẫn Triển khai EasyWrite trên Ubuntu 24.04 LTS VM

Tài liệu hướng dẫn từng bước để tự cài đặt, cấu hình, chạy thử nghiệm và đưa **EasyWrite (Essay Atelier)** lên máy chủ Ubuntu **24.04.2 LTS (`x86_64`)** tại địa chỉ **`221.121.1.184`** (`EngLishWriteSever`), thư mục dự án **`/opt/english-writing`**.

> **Nguyên tắc bảo mật:**
> - Container ứng dụng **chỉ bind vào `127.0.0.1:10000`** (không mở thẳng port `10000` ra Internet).
> - Kiểm thử ban đầu qua **SSH Port Forwarding**.
> - Khi mở cho người dùng ngoài Internet, chỉ cho traffic đi qua **Nginx Reverse Proxy** ở port **`80/443`** với **HTTPS (Let's Encrypt Certbot)**.
> - **Không** mở port database (`5432`), **không** commit `.env`, mật khẩu, API key hoặc `client_secret_*.json` lên Git.

---

## Mục lục

1. [Kiến trúc triển khai trên VM](#1-kiến-trúc-triển-khai-trên-vm)
2. [Bước 1 — Kiểm tra tài nguyên và dịch vụ đang chạy trên VM](#2-bước-1--kiểm-tra-tài-nguyên-và-dịch-vụ-đang-chạy-trên-vm)
3. [Bước 2 — Cài đặt công cụ cần thiết (Docker, Compose, Nginx, Certbot)](#3-bước-2--cài-đặt-công-cụ-cần-thiết)
4. [Bước 3 — Tạo thư mục dự án & clone source code (non-root user)](#4-bước-3--tạo-thư-mục-dự-án--clone-source-code)
5. [Bước 4 — Cấu hình biến môi trường (`.env`)](#5-bước-4--cấu-hình-biến-môi-trường-env)
6. [Bước 5 — Chạy ứng dụng bằng Docker Compose](#6-bước-5--chạy-ứng-dụng-bằng-docker-compose)
7. [Bước 6 — Kiểm thử nội bộ qua SSH Port Forwarding](#7-bước-6--kiểm-thử-nội-bộ-qua-ssh-port-forwarding)
8. [Bước 7 — Cấu hình DNS cho Domain](#8-bước-7--cấu-hình-dns-cho-domain)
9. [Bước 8 — Cấu hình Nginx Reverse Proxy (hỗ trợ SSE Streaming)](#9-bước-8--cấu-hình-nginx-reverse-proxy)
10. [Bước 9 — Bật HTTPS miễn phí với Certbot (Let's Encrypt)](#10-bước-9--bật-https-miễn-phí-với-certbot)
11. [Bước 10 — Firewall (UFW) & Google OAuth](#11-bước-10--firewall-ufw--google-oauth)
12. [Bước 11 — Database Migration & Tạo tài khoản Admin (tùy chọn)](#12-bước-11--database-migration--tạo-tài-khoản-admin)
13. [Bước 12 — Kiểm tra logs, status, sức khỏe & tài nguyên](#13-bước-12--kiểm-tra-logs-status-sức-khỏe--tài-nguyên)
14. [Cập nhật phiên bản mới & Rollback](#14-cập-nhật-phiên-bản-mới--rollback)
15. [Xử lý sự cố thường gặp (Troubleshooting)](#15-xử-lý-sự-cố-thường-gặp-troubleshooting)
16. [Checklist bảo mật trước khi mở public](#16-checklist-bảo-mật-trước-khi-mở-public)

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
   Docker Container: easywrite-app (non-root user `node`)
   ├── Node.js 22 LTS single-process (dist/server/main.js)
   ├── REST API (/api/*) + SSE Streaming
   ├── React SPA (dist/client/) + SSG public pages (dist/pages/)
   └── Static datasets (777 đề viết + biểu đồ Task 1 + bài mẫu)
        │
        ├──► Database: Supabase PostgreSQL (mặc định, qua DATABASE_URL, SSL=true)
        │      HOẶC container postgres:16-alpine cô lập (--profile local-db, nội bộ mạng Docker)
        └──► AI Gateway: ShopAIKey Gemini API (backend only, SHOPAIKEY_API_KEY)
```

> **Lưu ý về Node.js trên host:** Vì dự án chạy bằng **Docker Multi-stage** (`Dockerfile` đã dùng sẵn `node:22-bookworm-slim`), bạn **không bắt buộc** phải cài Node.js trực tiếp trên Ubuntu VM trừ khi muốn chạy `npm run dev` hoặc `npm run db:migrate` ngay ngoài container.

---

## 2. Bước 1 — Kiểm tra tài nguyên và dịch vụ đang chạy trên VM

Đăng nhập SSH vào VM (`ssh root@221.121.1.184`), sau đó chạy lệnh kiểm tra trước khi cài bất cứ thứ gì:

```bash
# Hệ điều hành & kiến trúc
cat /etc/os-release
uname -m
hostname

# CPU, RAM, Disk
nproc
free -h
df -h

# Các công cụ đã cài sẵn hay chưa
for cmd in git curl node npm python3 docker nginx certbot ufw; do
  if command -v "$cmd" >/dev/null 2>&1; then
    echo "[OK] $cmd -> $($cmd --version 2>&1 | head -n 1)"
  else
    echo "[CHUA CO] $cmd"
  fi
done
docker compose version 2>&1 || true

# Các port đang được sử dụng (tránh đụng dịch vụ khác)
ss -tulpn

# Kiểm tra thư mục /opt/english-writing
ls -la /opt/english-writing 2>&1 || echo "Thu muc chua ton tai"
```

**Yêu cầu khuyến nghị tối thiểu:**
- CPU: ≥ 1 vCPU (khuyên dùng 2 vCPU cho lúc build Docker image).
- RAM: ≥ 1 GB (khuyên dùng **2 GB RAM**; nếu VM chỉ có 1 GB RAM, nên tạo thêm 2 GB swap trước khi `docker compose build` để Vite/Node build không bị OOM).
- Disk trống: ≥ 10 GB.
- Port cần trống: `10000` (hoặc đổi `HOST_PORT` trong `.env`), và `80`/`443` nếu dùng Nginx.

*(Tùy chọn — chỉ chạy nếu VM < 2 GB RAM và chưa có swap):*
```bash
swapon --show
# Nếu trống (chưa có swap):
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' | tee -a /etc/fstab
```

---

## 3. Bước 2 — Cài đặt công cụ cần thiết

> Không chạy `apt upgrade` toàn hệ thống nếu máy chủ đang có dịch vụ khác. Chỉ cập nhật index và cài đúng gói cần thiết.

### 3.1. Cài gói cơ bản (`git`, `curl`, `ca-certificates`, `gnupg`)

```bash
sudo apt update
sudo apt install -y git curl ca-certificates gnupg
```

### 3.2. Cài Docker Engine & Docker Compose plugin (kho chính thức của Docker)

```bash
# Gỡ gói docker cũ xung đột nếu có (bỏ qua nếu không tồn tại)
sudo apt remove -y docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc 2>/dev/null || true

# Thêm GPG key & repository chính thức của Docker cho Ubuntu
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Bật Docker tự khởi động cùng hệ thống
sudo systemctl enable --now docker

# Xác nhận cài đặt thành công
docker --version
docker compose version
```

### 3.3. Cài Nginx & Certbot (chỉ cần khi gắn domain & HTTPS)

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo systemctl enable nginx
nginx -v
certbot --version
```

### 3.4. *(Tùy chọn)* Cài Node.js 22 LTS trên host

Chỉ cần nếu bạn muốn chạy lệnh dev/test/migrate trực tiếp trên Ubuntu host (không cần nếu dùng Docker Compose):

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v && npm -v
```

---

## 4. Bước 3 — Tạo thư mục dự án & clone source code

Nên dùng user không phải `root` để quản lý dự án (ví dụ: `deploy`):

```bash
# Tạo user deploy (nếu chưa có) và thêm vào nhóm docker
sudo id -u deploy >/dev/null 2>&1 || sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy

# Tạo thư mục dự án & phân quyền cho deploy
sudo mkdir -p /opt/english-writing
sudo chown -R deploy:deploy /opt/english-writing

# Chuyển sang user deploy
su - deploy
```

Clone repository và checkout đúng branch `feature/english-writing-vm-setup`:

```bash
cd /opt/english-writing

# Nếu repo private, hãy dùng Deploy Key SSH hoặc GitHub Fine-grained PAT (chỉ đọc)
git clone https://github.com/congkcks/essay-atelier.git .
git fetch origin
git checkout -b feature/english-writing-vm-setup origin/feature/english-writing-vm-setup

# Kiểm tra trạng thái Git
git status
git branch --show-current
git log -n 3 --oneline
```

---

## 5. Bước 4 — Cấu hình biến môi trường (`.env`)

Tạo file `.env` từ mẫu `.env.example` và giới hạn quyền chỉ chủ sở hữu được đọc:

```bash
cd /opt/english-writing
cp .env.example .env
chmod 600 .env
```

Sinh `JWT_SECRET` ngẫu nhiên an toàn (≥ 32 ký tự):

```bash
openssl rand -base64 48
```

Mở file `.env` bằng `nano .env` và chọn **1 trong 2 chế độ**:

### Chế độ A — Dùng Supabase PostgreSQL có sẵn *(Khuyên dùng cho production / staging thật)*

```env
NODE_ENV=production
HOST=0.0.0.0
PORT=10000
BIND_ADDRESS=127.0.0.1
HOST_PORT=10000

# Giai đoạn test qua SSH tunnel: http://127.0.0.1:10000 và COOKIE_SECURE=false
# Sau khi gắn domain + HTTPS: https://easywrite.io.vn và COOKIE_SECURE=true
APP_URL=http://127.0.0.1:10000
COOKIE_SECURE=false

# Supabase Transaction Pooler (IPv4, port 6543). URL-encode ký tự đặc biệt trong mật khẩu (@ -> %40)
DATABASE_URL=postgresql://postgres.YOUR_PROJECT_REF:YOUR_PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres?pgbouncer=true
DB_SSL=true
DB_POOL_MAX=5

# Secret tự sinh ở lệnh openssl rand -base64 48 phía trên
JWT_SECRET=YOUR_GENERATED_JWT_SECRET

# API Key ShopAIKey (backend only)
SHOPAIKEY_API_KEY=YOUR_SHOPAIKEY_API_KEY
SHOPAIKEY_BASE_URL=https://api.shopaikey.com
SHOPAIKEY_MODEL=auto
AI_ENABLED=true
AI_TEST_PAGE_ENABLED=false
DATASET_DIR=auto

# Tùy chọn Google OAuth (bỏ trống nếu chưa dùng)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=https://easywrite.io.vn/api/auth/google/callback
```

### Chế độ B — Test cô lập với PostgreSQL local trong Docker (`--profile local-db`)

Phù hợp khi bạn **không muốn chạm vào database Supabase production** trong lúc thử nghiệm VM.

Sinh thêm mật khẩu database ngẫu nhiên (chỉ dùng chữ và số để khỏi phải URL-encode):

```bash
openssl rand -hex 24
```

Cấu hình `.env`:

```env
NODE_ENV=production
HOST=0.0.0.0
PORT=10000
BIND_ADDRESS=127.0.0.1
HOST_PORT=10000
APP_URL=http://127.0.0.1:10000
COOKIE_SECURE=false

POSTGRES_DB=easywrite
POSTGRES_USER=easywrite
POSTGRES_PASSWORD=YOUR_RANDOM_LOCAL_DB_PASSWORD
DATABASE_URL=postgresql://easywrite:YOUR_RANDOM_LOCAL_DB_PASSWORD@postgres:5432/easywrite
DB_SSL=false
DB_POOL_MAX=5

JWT_SECRET=YOUR_GENERATED_JWT_SECRET

# Để test UI/SSE không tốn token AI, bật dòng dưới:
# AI_PROVIDER_MODE=mock
SHOPAIKEY_API_KEY=YOUR_SHOPAIKEY_API_KEY
AI_ENABLED=true
AI_TEST_PAGE_ENABLED=false
DATASET_DIR=auto
```

---

## 6. Bước 5 — Chạy ứng dụng bằng Docker Compose

### Với Chế độ A (Supabase PostgreSQL bên ngoài)

```bash
cd /opt/english-writing
docker compose config --quiet && echo "Compose file OK"
docker compose up -d --build
```

### Với Chế độ B (PostgreSQL local cô lập `--profile local-db`)

```bash
cd /opt/english-writing
docker compose --profile local-db config --quiet && echo "Compose file OK"
docker compose --profile local-db up -d --build

# Chờ postgres healthy rồi nạp schema (idempotent, KHÔNG sửa thư mục drizzle/)
set -a && source .env && set +a
docker compose --profile local-db exec -T postgres \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < drizzle/migrations/0001_margin_core.sql
docker compose --profile local-db exec -T postgres \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < server/src/db/supabase-setup.sql
```

*(Lưu ý: Nếu chạy chế độ B, lần sau luôn kèm `--profile local-db` khi chạy các lệnh `docker compose ...`.)*

---

## 7. Bước 6 — Kiểm thử nội bộ qua SSH Port Forwarding

Trước khi cấu hình domain/Nginx, xác nhận app chạy ngon ngay trên loopback `127.0.0.1:10000`:

### Trên VM:

```bash
# 1. Trạng thái container (phải thấy "Up ... (healthy)")
docker compose ps

# 2. Health check API (kiểm tra status:"ok" và database.ok:true)
curl -sS http://127.0.0.1:10000/api/health
echo ""

# 3. Kiểm tra trang chủ SSR/SSG trả HTML 200 (có <h1>)
curl -sI http://127.0.0.1:10000/

# 4. Kiểm tra unknown API trả 404 JSON (không trả index.html)
curl -sS -o /dev/null -w "HTTP %{http_code}\n" http://127.0.0.1:10000/api/does-not-exist

# 5. Kiểm tra số lượng đề từ local dataset
curl -sS http://127.0.0.1:10000/api/topics/meta
echo ""

# 6. Kiểm tra không có file .env lọt vào trong Docker image
docker exec easywrite-app sh -c "test ! -f /app/.env && echo 'OK: Khong co .env trong image'"
```

### Trên máy tính cá nhân (Windows PowerShell / Terminal):

```bash
ssh -L 10000:127.0.0.1:10000 root@221.121.1.184
```

Giữ cửa sổ SSH mở, sau đó mở trình duyệt trên máy bạn truy cập:
- **Frontend & Backend (cùng 1 URL):** `http://127.0.0.1:10000`
- **Health check:** `http://127.0.0.1:10000/api/health`
- **Thư viện đề:** `http://127.0.0.1:10000/topics` (hoặc `/thu-vien-de`)

Kiểm tra các tính năng cốt lõi: trang chủ, đăng ký/đăng nhập, xem đề & biểu đồ Task 1, viết bài & chấm bài SSE streaming, lịch sử bài nộp.

---

## 8. Bước 7 — Cấu hình DNS cho Domain

Vào trang quản lý DNS của nhà cung cấp tên miền (Cloudflare, Namecheap, Tenten, Mắt Bão, Nhân Hòa, ...):

| Type | Name / Host | Value / Content | TTL |
| --- | --- | --- | --- |
| `A` | `@` | `221.121.1.184` | `Auto` / `300` |
| `A` | `www` | `221.121.1.184` | `Auto` / `300` |

*(Ví dụ nếu dùng subdomain thử nghiệm `staging.easywrite.io.vn`: thêm 1 bản ghi `A` với Name = `staging`, Value = `221.121.1.184`.)*

### Lưu ý quan trọng nếu dùng Cloudflare:
- **Trong lúc xin chứng chỉ Certbot lần đầu:** đặt **Proxy status = DNS only (đám mây xám)** để Certbot xác thực trực tiếp tới `221.121.1.184`.
- **Sau khi Certbot cấp chứng chỉ xong:** có thể bật lại **Proxied (đám mây cam)**, **nhưng bắt buộc** vào **SSL/TLS → Overview** chọn chế độ **Full (strict)**. **Không chọn Flexible** (sẽ gây vòng lặp redirect HTTP ↔ HTTPS `308`!).

### Kiểm tra DNS đã trỏ đúng IP chưa (trên máy bạn hoặc VM):

```bash
dig +short easywrite.io.vn
dig +short www.easywrite.io.vn
# hoặc trên Windows:
nslookup easywrite.io.vn
```

Kết quả phải trả về **`221.121.1.184`** trước khi chạy Certbot.

> **Lưu ý mã nguồn:** `server/src/main.ts` đang chuẩn hóa `www.easywrite.io.vn` và `http://easywrite.io.vn` bằng `308` về `https://easywrite.io.vn`. Nếu bạn dùng domain khác (ví dụ `staging.example.com`), ứng dụng vẫn hoạt động bình thường và không redirect sang `easywrite.io.vn`.

---

## 9. Bước 8 — Cấu hình Nginx Reverse Proxy

Chạy với quyền `root` hoặc `sudo` trên VM. Thay `easywrite.io.vn` bằng domain thật của bạn (nếu chỉ dùng 1 subdomain như `staging.example.com`, xóa `www.your-domain.com` khỏi `server_name` và lệnh `certbot`).

```bash
# Copy template có sẵn trong repo
sudo cp /opt/english-writing/deploy/nginx/easywrite.conf.example /etc/nginx/sites-available/easywrite

# Đổi domain thật (ví dụ easywrite.io.vn)
sudo sed -i 's/your-domain.com/easywrite.io.vn/g' /etc/nginx/sites-available/easywrite

# Bật site
sudo ln -sf /etc/nginx/sites-available/easywrite /etc/nginx/sites-enabled/easywrite

# Tùy chọn: gỡ default site nếu không dùng
sudo rm -f /etc/nginx/sites-enabled/default

# Kiểm tra cú pháp Nginx
sudo nginx -t

# Tải lại cấu hình Nginx
sudo systemctl reload nginx
```

*(Nếu đổi `HOST_PORT` trong `.env` khác `10000`, nhớ cập nhật `proxy_pass http://127.0.0.1:<HOST_PORT>;` trong `/etc/nginx/sites-available/easywrite`.)*

*(Tùy chọn bảo mật thêm)* Ẩn phiên bản Nginx: mở `/etc/nginx/nginx.conf`, bỏ dấu `#` trước `server_tokens off;`, rồi `sudo nginx -t && sudo systemctl reload nginx`.

### Vì sao template Nginx tách riêng `location = /api/grading/submit-stream`?
Endpoint chấm bài dùng **SSE Streaming** (`text/event-stream`). Cấu hình template đã tắt `proxy_buffering`, `proxy_cache`, `gzip` và tăng `proxy_read_timeout 300s` để điểm/nhận xét stream về trình duyệt ngay lập tức thay vì bị Nginx giữ buffer tới khi chấm xong.

---

## 10. Bước 9 — Bật HTTPS miễn phí với Certbot

> Chỉ chạy sau khi DNS (`dig +short <domain>`) đã trỏ về `221.121.1.184` và port `80`/`443` truy cập được từ ngoài.

```bash
# Cấp chứng chỉ SSL & tự động cập nhật file Nginx sang HTTPS + redirect HTTP->HTTPS
sudo certbot --nginx -d easywrite.io.vn -d www.easywrite.io.vn

# Kiểm tra tự gia hạn chứng chỉ SSL (dry-run)
sudo certbot renew --dry-run

# Kiểm tra timer gia hạn tự động của systemd
sudo systemctl status certbot.timer --no-pager
```

### Quan trọng: Cập nhật `.env` sau khi bật HTTPS!

```bash
su - deploy
cd /opt/english-writing
nano .env
```

Đổi 2 dòng sau:
```env
APP_URL=https://easywrite.io.vn
COOKIE_SECURE=true
```

Rồi restart container (nhanh, không cần build lại):
```bash
docker compose up -d
# Hoặc nếu dùng local-db:
# docker compose --profile local-db up -d
```

---

## 11. Bước 10 — Firewall (UFW) & Google OAuth

### 11.1. Firewall UFW (chỉ thực hiện khi bạn sẵn sàng mở public port 80/443)

> **Cảnh báo:** Luôn `allow OpenSSH` (port 22) **TRƯỚC** khi `ufw enable` để tránh tự khóa SSH! Nếu VM của bạn dùng firewall của nhà cung cấp cloud/VPS (Security Group), cũng kiểm tra mở tương ứng `22`, `80`, `443`.

```bash
sudo ufw status verbose
# CHỈ chạy khi bạn xác nhận muốn bật UFW & mở web public:
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'   # Mở port 80 & 443
# KHÔNG mở port 10000 hay 5432!
sudo ufw enable
sudo ufw status numbered
```

### 11.2. Cấu hình Google OAuth (tùy chọn)

Nếu muốn bật đăng nhập bằng Google:
1. Vào [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Credentials → OAuth 2.0 Client IDs**.
2. Trong **Authorized redirect URIs**, thêm chính xác URL callback của môi trường bạn dùng:
   - Production: `https://easywrite.io.vn/api/auth/google/callback`
   - *(Lưu ý: Google OAuth yêu cầu HTTPS cho domain công khai.)*
3. Điền `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` vào `/opt/english-writing/.env` trên VM (tuyệt đối không upload file `client_secret_*.json` lên Git).
4. Áp dụng cấu hình: `docker compose up -d`.

---

## 12. Bước 11 — Database Migration & Tạo tài khoản Admin

- **Nếu dùng Supabase hiện tại (Chế độ A):** Database đã được migrate đầy đủ → **bỏ qua** bước migration.
- **Nếu dùng `local-db` (Chế độ B):** Đã chạy 2 file SQL ở [Bước 5](#6-bước-5--chạy-ứng-dụng-bằng-docker-compose).
- **Nếu cần tạo hoặc đặt lại tài khoản Admin** (cần Node 22 trên host hoặc chạy từ máy local có `.env` trỏ đúng DB):
  ```bash
  # KHÔNG lưu ADMIN_PASSWORD vào file .env hoặc Git — truyền tạm qua lệnh:
  ADMIN_EMAIL="admin@easywrite.io.vn" \
  ADMIN_PASSWORD="MatKhauManhCuaBan" \
  ADMIN_NAME="EasyWrite Admin" \
  npm run admin:seed
  ```

---

## 13. Bước 12 — Kiểm tra logs, status, sức khỏe & tài nguyên

```bash
cd /opt/english-writing

# Trạng thái container
docker compose ps

# Xem logs real-time (Ctrl+C để thoát)
docker compose logs -f --tail=100 app

# Xem logs lỗi gần nhất
docker compose logs --since=30m app | grep -iE "error|warn|fail" || true

# Mức tiêu thụ CPU / RAM thực tế của container
docker stats --no-stream

# Kiểm tra dung lượng image & ổ cứng
docker images easywrite
df -h

# Kiểm tra HTTPS public (sau khi cấu hình domain + Certbot)
curl -i https://easywrite.io.vn/api/health
curl -I https://easywrite.io.vn/
curl -I https://www.easywrite.io.vn/   # Kỳ vọng HTTP 308 -> https://easywrite.io.vn/

# Kiểm tra Nginx logs khi gặp lỗi HTTP
sudo tail -n 50 /var/log/nginx/error.log
sudo tail -n 50 /var/log/nginx/access.log
```

---

## 14. Cập nhật phiên bản mới & Rollback

### Cập nhật phiên bản mới

```bash
cd /opt/english-writing
git fetch origin
git status
git pull --ff-only
docker compose up -d --build
docker compose ps
curl -sS http://127.0.0.1:10000/api/health
# Dọn image cũ không còn dùng để tiết kiệm dung lượng đĩa
docker image prune -f
```

### Rollback khi gặp sự cố

```bash
cd /opt/english-writing

# 1. Xem lịch sử commit gần nhất
git log --oneline -n 10

# 2. Quay lại commit ổn định trước đó (ví dụ abc1234)
git checkout abc1234

# 3. Build & khởi động lại container
docker compose up -d --build

# 4. Kiểm tra lại health
curl -sS http://127.0.0.1:10000/api/health
```

**Ngắt AI khẩn cấp (không cần build lại):**
Đặt `AI_ENABLED=false` trong `.env` rồi chạy `docker compose up -d`. Người dùng vẫn viết bài, xem lịch sử và dùng bộ phân tích cục bộ bình thường mà không phát sinh chi phí AI.

---

## 15. Xử lý sự cố thường gặp (Troubleshooting)

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
| --- | --- | --- |
| `port is already allocated` khi `docker compose up` | Port `10000` đã bị tiến trình khác chiếm | Chạy `ss -tulpn \| grep 10000`; đổi `HOST_PORT=10001` trong `.env` (và cập nhật `proxy_pass` trong Nginx). |
| `docker compose build` bị kill / `Killed` | Hết RAM khi build Vite/Node | Thêm 2 GB swap (xem Bước 1) rồi chạy lại `docker compose up -d --build`. |
| `502 Bad Gateway` từ Nginx | Container chưa chạy, crashed, hoặc sai `HOST_PORT` | Kiểm tra `docker compose ps`, `docker compose logs app`, `curl http://127.0.0.1:10000/api/health`. |
| `/api/health` trả `"status":"degraded"` | `DATABASE_URL` sai, mật khẩu chưa URL-encode, hoặc sai `DB_SSL` | Kiểm tra `docker compose logs app`; Supabase dùng `DB_SSL=true` & port `6543`; `local-db` dùng `DB_SSL=false` & host `postgres:5432`. |
| Đăng nhập xong F5 bị đăng xuất | `COOKIE_SECURE=true` nhưng đang truy cập bằng `http://` | Khi test HTTP/SSH tunnel đặt `COOKIE_SECURE=false`; khi dùng HTTPS đặt `COOKIE_SECURE=true` rồi `docker compose up -d`. |
| `403 CSRF_ORIGIN_MISMATCH` | `APP_URL` không khớp domain đang mở | Cập nhật `APP_URL=https://<domain>` trong `.env` rồi `docker compose up -d`. |
| Chấm bài SSE bị đứng rồi trả hết 1 lần | Nginx hoặc proxy đang buffer/gzip SSE | Kiểm tra `location = /api/grading/submit-stream` có `proxy_buffering off;` và `gzip off;`. |
| Vòng lặp redirect `308` vô hạn | Cloudflare đặt SSL mode `Flexible` | Đổi Cloudflare **SSL/TLS → Full (strict)**. |
| `permission denied` khi chạy `docker` | User `deploy` chưa tải lại group `docker` | Chạy `newgrp docker` hoặc thoát SSH rồi đăng nhập lại bằng user `deploy`. |
| Lỗi quyền `.env` hoặc không tìm thấy `.env` | Chưa copy `.env.example` sang `.env` | `cp .env.example .env && chmod 600 .env`. |

---

## 16. Checklist bảo mật trước khi mở public

- [ ] File `.env` có quyền `chmod 600 .env` và **không** được commit vào Git.
- [ ] `JWT_SECRET` dài ≥ 32 ký tự ngẫu nhiên (không dùng secret mặc định của dev).
- [ ] `AI_TEST_PAGE_ENABLED=false` và `NODE_ENV=production`.
- [ ] `COOKIE_SECURE=true` và `APP_URL=https://<your-domain>` sau khi bật HTTPS.
- [ ] `BIND_ADDRESS=127.0.0.1` (container không expose thẳng `0.0.0.0:10000`).
- [ ] Port database (`5432`) **không** được publish ra host hoặc Internet.
- [ ] UFW chỉ mở `22` (SSH), `80`, `443` (hoặc cấu hình Security Group tương đương).
- [ ] Certbot `renew --dry-run` thành công (chứng chỉ HTTPS tự gia hạn).
- [ ] Không có file `.env` hay `client_secret_*.json` bên trong Docker image.
- [ ] Đã kiểm tra tài khoản/phân quyền (`GET /api/submissions` khi chưa đăng nhập phải trả `401`).
