# EasyWrite (Essay Atelier)

Nền tảng luyện viết tiếng Anh học thuật & IELTS Writing tích hợp **ShopAIKey Gemini Native API**, thiết kế theo nguyên tắc **Local First · Dataset First · Cache First · AI Last** trên kiến trúc **NestJS + React Modular Monolith**.

## Kiến trúc dự án

- **Frontend (SPA + SSG public pages):** React 19, Vite 8, TanStack Router, TanStack Query, Tailwind CSS v4, shadcn/ui, Recharts.
  - `dist/client/`: SPA bundle và static assets (charts, biểu đồ Task 1, OG image, robots/sitemap).
  - `dist/pages/`: HTML tĩnh prerendered cho các trang công khai (`/`, `/privacy`, `/terms`, `/policies`, `/thu-vien-de`, `/hoc-writing`, ...).
- **Backend (NestJS 12 Modular Monolith):**
  - Phục vụ REST API (`/api/*`), **SSE Streaming** (`POST /api/grading/submit-stream`), static SPA, prerendered pages và static datasets trong **1 Node.js process duy nhất** (`dist/server/main.js`).
  - `ShopAiKeyGeminiService`: Gateway gọi Gemini Native API qua ShopAIKey Proxy (`SHOPAIKEY_API_KEY` chỉ dùng ở backend), giới hạn concurrency, timeout và circuit breaker.
  - `LocalDatasetService`: Nạp index nhẹ cho **777 đề viết** (50 Task 1 Academic, 68 Task 1 General Training, 158 Task 2, 501 General English) từ `ielts-writing-dataset/` và `datasetwrting/`.
  - **Authentication:** `bcryptjs` + JWT Access Token + Refresh Token (lưu SHA-256 hash trong bảng `sessions`) qua HTTP-only cookies; hỗ trợ tùy chọn Google OAuth.
  - **Cache & Dedup:** L1 In-Memory LRU cache + L2 PostgreSQL (`submissions`) + request deduplication.
- **Database:** PostgreSQL bên ngoài (Supabase Transaction Pooler qua `DATABASE_URL`). Tùy chọn PostgreSQL cục bộ cô lập trong Docker Compose (`--profile local-db`) nếu bạn dùng phương thức Docker tùy chọn.

## Yêu cầu môi trường

- **Local Development:** Node.js 22 LTS (hoặc mới hơn), npm 10+, Git.
- **Ubuntu 24.04 LTS VM Deployment (Native):** Node.js 22 LTS, npm, PM2, Git; Nginx + Certbot (HTTPS) khi gắn domain. *(Docker Compose vẫn được giữ như phương thức triển khai tùy chọn.)*

## Cài đặt & chạy Local

```bash
# 1. Cài đặt dependencies
npm install

# 2. Tạo file .env từ mẫu (không commit .env lên Git)
cp .env.example .env

# 3. Sinh JWT_SECRET ngẫu nhiên (>= 32 ký tự)
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 4. Chạy dev server (Vite :5173 proxy /api sang NestJS :3000)
npm run dev
```

Mở `http://localhost:5173` (hoặc `http://localhost:5173/ai-test` để kiểm tra AI Lab ở chế độ dev).

> **Kiểm thử ShopAIKey nhanh (tùy chọn):**
> ```bash
> npm run ai:test           # Kiểm tra kết nối & danh sách model (không gọi generateContent)
> npm run ai:test:generate  # Gọi thử 1 request ngắn trả {"ok": true}
> ```

## Biến môi trường chính

Xem mô tả đầy đủ trong [.env.example](.env.example).

| Biến | Bắt buộc | Mô tả |
| --- | --- | --- |
| `DATABASE_URL` | Có (đầy đủ) | PostgreSQL URL (Supabase pooler port `6543` hoặc `postgres:5432` với `--profile local-db`). |
| `DIRECT_URL` | Khi migrate | Session pooler (port `5432`) cho `npm run db:migrate`. |
| `SHOPAIKEY_API_KEY` | Có (AI thật) | API key ShopAIKey (backend only, không dùng `VITE_*`). |
| `JWT_SECRET` | Có (prod) | Chuỗi ngẫu nhiên ≥ 32 ký tự để ký JWT. |
| `APP_URL` | Khuyên dùng | URL công khai (dùng cho kiểm tra CSRF Origin). |
| `DB_SSL` | Tùy môi trường | `true` cho Supabase/managed DB; `false` cho container `local-db` nội bộ. |
| `COOKIE_SECURE` | Tùy môi trường | `true` khi chạy HTTPS; `false` khi test HTTP localhost / SSH tunnel. |
| `HOST_PORT` / `BIND_ADDRESS` | Docker tùy chọn | Mặc định `127.0.0.1:10000` (chỉ dùng nếu triển khai bằng `docker-compose.yml`). |
| `AI_PROVIDER_MODE` | Tùy chọn | Đặt `mock` để test UI/SSE không tốn token AI. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | Tùy chọn | Bật đăng nhập Google OAuth. |

## Kiểm thử & Build Production

```bash
npm run typecheck          # Kiểm tra TypeScript frontend & backend
npm run lint               # Kiểm tra ESLint
npm test                   # Chạy toàn bộ unit & integration tests (Vitest)
npm run build              # Build dist/server, dist/client và prerender dist/pages
npm run start:prod         # Chạy single-process production server
npm run test:seo -- http://127.0.0.1:3000   # Smoke test HTTP/SEO/status/privacy (sau khi server chạy)
```

> Lưu ý: `src/test/seo.test.ts` cần `dist/pages/index.html` có sẵn (tự động skip nếu chưa chạy `npm run build`).

## Triển khai

- **Ubuntu 24.04 LTS VM (Native Node.js 22 LTS + PM2 + Nginx + Certbot):** Xem hướng dẫn chi tiết từng bước bằng tiếng Việt tại [DEPLOY-UBUNTU-VM.md](DEPLOY-UBUNTU-VM.md).
  ```bash
  npm ci
  npm run build
  pm2 start ecosystem.config.cjs --env production
  pm2 save
  ```
- **Docker Compose (tùy chọn):** Các file `Dockerfile` và `docker-compose.yml` vẫn được giữ nguyên nếu bạn muốn triển khai bằng container.
  ```bash
  docker compose up -d --build
  ```
- **Render Free (Blueprint `render.yaml`):** Xem hướng dẫn tại [DEPLOY.md](DEPLOY.md).

## Khắc phục sự cố nhanh

- **Port đã được sử dụng:** Kiểm tra bằng `ss -tulpn | grep 10000` (Linux) hoặc đổi `PORT` trong `ecosystem.config.cjs` (và `proxy_pass` trong Nginx).
- **`/api/health` trả `status: "degraded"`:** Kiểm tra `DATABASE_URL`, `DB_SSL` (`true` cho Supabase, `false` cho DB local) và log `pm2 logs easywrite`.
- **Cookie đăng nhập không lưu khi test HTTP:** Đặt `COOKIE_SECURE=false` khi dùng `http://127.0.0.1:10000` qua SSH port forwarding; đổi lại `COOKIE_SECURE=true` sau khi bật HTTPS.
- **SSE streaming bị trễ hoặc đứng:** Đảm bảo Nginx dùng cấu hình `proxy_buffering off;` và `gzip off;` cho `location = /api/grading/submit-stream` như trong [deploy/nginx/easywrite.conf.example](deploy/nginx/easywrite.conf.example).

## Rollback

```bash
# Quay lại commit ổn định trước đó trên VM (không force push, không mất dữ liệu DB)
cd /opt/english-writing
git log --oneline -n 5
git checkout <commit_on_dinh>
npm ci
npm run build
pm2 restart easywrite --update-env
```

Nếu gặp sự cố khẩn cấp liên quan tới nhà cung cấp AI, đặt `AI_ENABLED=false` trong `.env` rồi chạy `pm2 restart easywrite --update-env` để tạm dừng gọi AI mà vẫn giữ website, lịch sử và công cụ phân tích cục bộ hoạt động bình thường.
