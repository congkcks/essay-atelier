# Margin — Hướng dẫn Triển khai Production (Docker + Render Free)

Tài liệu này hướng dẫn triển khai toàn bộ **Margin (Essay Atelier)** bằng **một Docker image duy nhất** trên **Render Free (Singapore region)**, sử dụng **Supabase làm PostgreSQL Database bên ngoài** và **ShopAIKey Gemini Native API** từ backend.

---

## 1. Kiến trúc triển khai

- **1 Repository · 1 Docker Image · 1 Render Web Service**
- **1 Node.js process duy nhất** chạy `dist/server/main.js` (NestJS) làm PID 1:
  - Phục vụ Frontend React/Vite đã build (`dist/client/`) trên cùng domain, cùng port.
  - Phục vụ REST API dưới prefix `/api/*`.
  - Phục vụ **SSE Streaming** (`POST /api/grading/submit-stream`) không bị gzip/buffer, kèm heartbeat mỗi 15 giây.
  - Phục vụ toàn bộ **dataset tĩnh (777 đề viết, biểu đồ Task 1 `.webp`/`.jpeg`, bài mẫu)** trực tiếp từ Docker image (`DATASET_DIR=auto`).
- **Database ngoài container:** Supabase chỉ dùng làm PostgreSQL qua `DATABASE_URL` (không dùng Supabase Auth, Storage, Realtime hoặc SDK frontend).
- **AI Gateway ngoài container:** ShopAIKey Gemini API chỉ được gọi từ backend ở runtime bằng `SHOPAIKEY_API_KEY`.
- **Không cần:** Nginx riêng, Redis, Worker Service, persistent disk hay Docker Hub.

---

## 2. Chuẩn bị trước khi Push lên GitHub

Kiểm tra `.gitignore` và `.dockerignore` đã loại trừ đầy đủ file nhạy cảm và dữ liệu dư thừa:

- `.env`, `.env.*` (KHÔNG BAO GIỜ commit `.env` lên GitHub).
- `node_modules/`, `dist/`, `logs/`, `coverage/`.
- `datasetwrting/offline-evaluation/`, `ielts-writing-dataset/scripts/`.
- `drizzle/`, `supabase/`, `*.sql`, `*.dump`, `*.bak`, `*.db`.

Kiểm tra trạng thái Git trước khi commit:

```bash
git status
git diff --stat
```

Push source code lên GitHub:

```bash
git add Dockerfile .dockerignore render.yaml .env.example DEPLOY.md README.md server/
git commit -m "chore: prepare Docker production deployment for Render Free"
git push origin main
```

*(Lưu ý với Lovable: tránh force push, rebase hoặc amend các commit đã push lên nhánh kết nối.)*

---

## 3. Database Migration an toàn (Supabase PostgreSQL)

> **Quan trọng:** Không chạy migration tự động mỗi lần container khởi động. Nếu database Supabase hiện tại **đã migrate đầy đủ** (có sẵn `users`, `sessions`, `submissions`, `grading_jobs`, `reserve_and_create_grading_job`, `finalize_grading_job`), hãy **bỏ qua bước này**.

Chỉ chạy khi triển khai phiên bản mới có thay đổi schema (chạy từ máy local có `.env` chứa `DIRECT_URL` — Session Pooler port `5432`):

```bash
# 1. Sao lưu schema/dữ liệu trên Supabase Dashboard (Database -> Backups) trước khi migrate
# 2. Chạy migration idempotent (không xóa dữ liệu, không reset schema)
npm run db:migrate
```

**Lưu ý kết nối Supabase:**
- **Runtime (`DATABASE_URL`):** Dùng **Transaction Pooler (port `6543`, IPv4)** với `?pgbouncer=true`. Backend đã đặt `prepare: false`, `ssl: "require"` và giới hạn `DB_POOL_MAX=5`.
- **Migration (`DIRECT_URL`):** Dùng **Session Pooler (port `5432`)** hoặc Direct connection.
- Nếu mật khẩu chứa ký tự đặc biệt như `@`, hãy URL-encode (ví dụ `@` → `%40`).

---

## 4. Triển khai lên Render Free (không cần Docker Hub)

Render sẽ tự kéo source code từ GitHub, build trực tiếp `Dockerfile` và chạy container.

### Cách A — Dùng Blueprint (`render.yaml`) *(Khuyên dùng)*

1. Đăng nhập [Render Dashboard](https://dashboard.render.com).
2. Chọn **New +** → **Blueprint**.
3. Kết nối repository GitHub của dự án Margin.
4. Render tự động đọc `render.yaml`:
   - **Runtime:** `Docker`
   - **Plan:** `Free`
   - **Region:** `Singapore`
   - **Dockerfile Path:** `./Dockerfile`
   - **Health Check Path:** `/api/health`
5. Nhập 2 biến bí mật khi được hỏi (`JWT_SECRET` sẽ được Render tự sinh ngẫu nhiên):
   - `DATABASE_URL`
   - `SHOPAIKEY_API_KEY`
6. Nhấn **Apply** để bắt đầu build & deploy.

### Cách B — Tạo Web Service thủ công

1. **New +** → **Web Service** → Chọn repository GitHub.
2. Cấu hình:
   - **Language / Runtime:** `Docker`
   - **Region:** `Singapore (Southeast Asia)`
   - **Instance Type:** `Free`
   - **Dockerfile Path:** `./Dockerfile`
   - **Docker Context:** `.`
   - **Health Check Path:** `/api/health`
   - *(Không nhập Build Command hay Start Command vì Docker runtime dùng `CMD` trong `Dockerfile`.)*
3. Trong mục **Environment Variables**, thêm các biến ở mục 5 bên dưới.
4. Nhấn **Create Web Service**.

---

## 5. Biến môi trường cần cấu hình trên Render Dashboard

### Bắt buộc (3 biến)

| Biến | Giá trị | Ghi chú |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://postgres.<REF>:<PASS>@aws-0-<REGION>.pooler.supabase.com:6543/postgres?pgbouncer=true` | Supabase Transaction Pooler (IPv4). |
| `SHOPAIKEY_API_KEY` | `<your-shopaikey-api-key>` | Chỉ dùng ở backend runtime, tuyệt đối không dùng `VITE_*`. |
| `JWT_SECRET` | Chuỗi ngẫu nhiên ≥ 32 ký tự | Blueprint tự sinh (`generateValue: true`), hoặc tự tạo bằng lệnh bên dưới. |

Lệnh sinh `JWT_SECRET` an toàn:

```bash
# Node.js
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# Hoặc OpenSSL
openssl rand -base64 48
```

### Tùy chọn (đã có default tối ưu trong `render.yaml` / `Dockerfile` / code)

| Biến | Mặc định Production | Mục đích |
| --- | --- | --- |
| `NODE_ENV` | `production` | Bật cấu hình production (ẩn chi tiết lỗi DB trong health check). |
| `HOST` | `0.0.0.0` | Bind tất cả interface trong container. |
| `PORT` | Render tự cấp (fallback `10000`) | Render tự inject `PORT` động vào container. |
| `DB_POOL_MAX` | `5` | Giữ số lượng kết nối nhỏ cho Render Free & Supabase pooler. |
| `DB_SSL` | `true` | Bắt buộc TLS tới Supabase PostgreSQL. |
| `COOKIE_SECURE` | `true` | Bật cờ `Secure` cho cookie JWT/Refresh qua HTTPS. |
| `SHOPAIKEY_BASE_URL` | `https://api.shopaikey.com` | Base URL của ShopAIKey proxy. |
| `SHOPAIKEY_MODEL` | `auto` | Tự chọn Gemini `flash-lite` / `flash` ổn định tiết kiệm chi phí. |
| `SHOPAIKEY_TIMEOUT_MS` | `45000` | Timeout mỗi lần gọi provider (ms). |
| `SHOPAIKEY_MAX_CONCURRENCY` | `1` | Giữ RAM & rate-limit ổn định trên Render Free. |
| `GRADING_MAX_OUTPUT_TOKENS` | `600` | Giới hạn token đầu ra cho chế độ chấm nhanh. |
| `GRADING_CACHE_TTL_MS` | `1800000` | TTL L1 memory cache (30 phút). |
| `GRADING_CACHE_MAX_ITEMS` | `100` | Giới hạn số mục L1 LRU cache (bảo vệ RAM 512 MB). |
| `AI_ENABLED` | `true` | Bật/tắt AI chấm bài khẩn cấp không cần redeploy. |
| `AI_TEST_PAGE_ENABLED` | `false` | Luôn tắt trang AI Lab công khai trên production. |
| `DATASET_DIR` | `auto` | Nạp đồng thời cả `ielts-writing-dataset` và `datasetwrting` (777 đề). |
| `JWT_EXPIRES_IN` | `15m` | Thời hạn access token JWT. |
| `JWT_REFRESH_TTL_DAYS` | `14` | Thời hạn refresh token session. |

---

## 6. Kiểm tra sau khi Deploy

1. **Health Check:**
   ```bash
   curl -i https://<your-service>.onrender.com/api/health
   ```
   Kỳ vọng HTTP `200`:
   ```json
   { "status": "ok", "uptimeSeconds": 42, "database": { "ok": true, "latencyMs": 12 }, "timestamp": "..." }
   ```
2. **Unknown API trả 404 JSON (không trả `index.html`):**
   ```bash
   curl -i https://<your-service>.onrender.com/api/does-not-exist
   ```
3. **Frontend routes & refresh trình duyệt:**
   Mở trực tiếp và nhấn F5 trên `/`, `/dashboard`, `/topics`, `/write`, `/history`, `/auth`, `/guide`, `/tools`, `/settings`.
4. **Static assets & biểu đồ Task 1:**
   Kiểm tra `/margin.svg`, `/margin-social.png`, và mở một đề IELTS Task 1 Academic để xác nhận ảnh `.webp` / `.jpeg` tải đúng `Content-Type`.
5. **Authentication & Cookie:**
   Đăng ký / đăng nhập trên HTTPS, xác nhận cookie `margin_token` và `margin_refresh` có đủ `HttpOnly`, `Secure`, `SameSite=Lax`.
6. **Chấm bài SSE Streaming & Cache:**
   Nộp 1 bài viết → kiểm tra sự kiện `job`, `progress`, `local_analysis`, `preliminary_scores`, `completed`. Nộp lại đúng bài đó → xác nhận `cacheHit: true` (L1/L2) không gọi AI lần 2.
7. **Dataset:**
   Mở `/api/topics/meta` hoặc trang Library để xác nhận đầy đủ số lượng đề viết (`777`+ sau deduplication).

---

## 7. Chạy và Kiểm thử Docker Local

Yêu cầu máy có cài Docker Engine / Docker Desktop:

```bash
# 1. Build Docker image
docker build -t margin:prod .

# 2. Xem dung lượng image
docker images margin:prod

# 3. Chạy thử container (mô phỏng giới hạn Render Free: 512MB RAM, 0.1-0.5 CPU)
docker run --rm -p 10000:10000 \
  --memory=512m \
  --cpus=0.5 \
  --env-file .env \
  -e NODE_ENV=production \
  -e PORT=10000 \
  -e HOST=0.0.0.0 \
  -e DATASET_DIR=auto \
  -e COOKIE_SECURE=false \
  -e JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))")" \
  margin:prod

# (Tùy chọn test UI/SSE không tốn token AI: thêm -e AI_PROVIDER_MODE=mock)
```

Kiểm tra container đang chạy, log và tài nguyên RAM/CPU:

```bash
docker ps
docker logs -f <container_id>
docker stats <container_id>
```

Kiểm tra không có file `.env` hay secret bên trong image:

```bash
docker run --rm --entrypoint sh margin:prod -c "ls -la /app && test ! -f /app/.env && echo 'OK: no .env inside image'"
```

Kiểm tra graceful shutdown (`SIGTERM`):

```bash
docker stop -t 10 <container_id>
```

---

## 8. Cập nhật phiên bản & Rollback

### Cập nhật phiên bản mới
1. Nếu bản mới có thay đổi database schema, chạy `npm run db:migrate` trước khi deploy (giữ tương thích ngược với bản cũ đang chạy).
2. `git push origin main` — Render tự động build lại Dockerfile và chuyển traffic sang container mới khi `/api/health` sẵn sàng.

### Rollback khi gặp sự cố
1. Mở **Render Dashboard** → chọn Web Service → tab **Events** / **Deploys**.
2. Tìm bản deploy ổn định gần nhất → nhấn **Rollback to this deploy**.
3. Trong trường hợp khẩn cấp liên quan tới AI provider (hết credit / lỗi provider), vào **Environment** đổi `AI_ENABLED=false` để người dùng vẫn viết bài, xem lịch sử và kiểm tra cục bộ bình thường.

---

## 9. Hành vi khi Render Free Sleep / Restart

- **L1 Memory Cache** (`gradingCache`, `sampleEssayCache`, `userCefrCache`) sẽ được giải phóng khi restart — hoàn toàn bình thường.
- **L2 PostgreSQL Cache**, lịch sử bài nộp, tài khoản, sessions và quota được giữ nguyên trên Supabase PostgreSQL.
- **Grading jobs bị gián đoạn:** Khi khởi động lại, `JobsService.recoverExpiredLeases()` tự động xử lý:
  - Job chưa gửi AI (`ai_dispatched_at IS NULL`): đưa về `pending` (nếu còn lượt thử) hoặc `failed` và hoàn quota.
  - Job đã gửi AI (`ai_dispatched_at IS NOT NULL`): đánh dấu `uncertain` để tránh tự động gọi lại AI gây tính phí trùng.
- **SIGTERM:** Server ngừng nhận request AI mới (trả `503`), gọi NestJS shutdown hooks để đóng PostgreSQL connection pool an toàn (tối đa 10s).
