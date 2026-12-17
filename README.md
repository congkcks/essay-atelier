# Essay Atelier (Margin)

Nền tảng luyện viết tiếng Anh học thuật & IELTS Writing tích hợp **ShopAIKey Gemini Native API**, được thiết kế theo nguyên tắc **Local First · Dataset First · Cache First · AI Last** trên kiến trúc **NestJS + React Modular Monolith** (triển khai trên một **Render Free Web Service** duy nhất).

## Kiến trúc Giai đoạn 1 & Luồng xử lý AI

- **Frontend (SPA):** React 19, Vite 8, TanStack Router, TanStack Query, Tailwind CSS v4, shadcn/ui, Recharts.
- **Backend (NestJS Modular Monolith):**
  - `ShopAiKeyGeminiService`: Gateway duy nhất gọi Gemini Native API qua ShopAIKey Proxy (`GET /v1beta/models`, `POST /v1beta/models/{model}:generateContent`) bằng `fetch` + `AbortController`, giới hạn concurrency (`SHOPAIKEY_MAX_CONCURRENCY=1`), timeout mặc định `45s`, Circuit Breaker và xử lý tương thích HTTP `400`.
  - **Model Router:** `SHOPAIKEY_MODEL=auto` ưu tiên Gemini `flash-lite` / `flash` ổn định hỗ trợ `generateContent`; không tự chọn `pro`, `preview` hay model đa phương tiện.
  - **Topic Repository & Dataset (`ielts-writing-dataset/`):** Preload index nhẹ khi NestJS khởi động (184 đề: 26 Task 1 + 158 Task 2) mà không nạp file lớn vào RAM và không bịa đặt trường thiếu.
  - **In-Memory LRU Cache + Request Deduplication:** `IGradingResultCache` (`InMemoryLruGradingCache`) băm SHA-256 theo đề bài, bài viết, rubric, phiên bản prompt và model; loại bỏ request trùng đang chạy (`idempotencyKey` + hash).
  - **AiTelemetryService:** Đo `promptPrepMs`, `providerCallMs`, `responseParseMs`, `totalLatencyMs`, token thực tế (`promptTokenCount`, `candidatesTokenCount`, `totalTokenCount`, `thoughtsTokenCount`) và phân biệt rõ token tiêu thụ mới với token lịch sử của cache hit.

## Chạy và Kiểm thử Local (Giai đoạn 1 — Không cần Database)

1. Cài đặt dependencies:
   ```bash
   npm install
   ```
2. Sao chép `.env.example` sang `.env` (nếu chưa có) và điền API key ShopAIKey vào `.env`:
   ```env
   SHOPAIKEY_API_KEY=your_shopaikey_api_key
   SHOPAIKEY_BASE_URL=https://api.shopaikey.com
   SHOPAIKEY_MODEL=auto
   ```
3. Kiểm tra kết nối ShopAIKey & danh sách model (không gọi `generateContent`):
   ```bash
   npm run ai:test
   ```
4. Kiểm tra model sinh nội dung thực tế (1 request ngắn trả về `{"ok": true}`):
   ```bash
   npm run ai:test:generate
   ```
5. Khởi động website local (Vite `:5173` proxy `/api` sang NestJS `:3000`):
   ```bash
   npm run dev
   ```
   Mở `http://localhost:5173/ai-test` (**AI Lab**) để kiểm tra kết nối, chọn model, chọn đề từ dataset và chấm thử bài viết.

## Kiểm thử tự động & Build Production

```bash
npm test            # Chạy toàn bộ unit & integration tests (mock provider, 0 token)
npm run typecheck   # Kiểm tra TypeScript cho cả frontend và backend
npm run build       # Build dist/client và dist/server
npm run start:prod  # Khởi động single-process NestJS phục vụ cả SPA lẫn /api/*
```

## Triển khai trên Render Free (1 Web Service duy nhất)

1. Kết nối Git repository vào Render Web Service (hoặc dùng `render.yaml`):
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm run start:prod`
   - **Health Check Path:** `/api/health` (chỉ kiểm tra app/DB, không gọi AI)
2. Cấu hình Environment Variables trên Render:
   - `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=10000`
   - `SHOPAIKEY_API_KEY=<secret key>` (chỉ cấu hình ở backend, không dùng `VITE_*`)
   - `SHOPAIKEY_BASE_URL=https://api.shopaikey.com`
   - `SHOPAIKEY_MODEL=auto`
   - `SHOPAIKEY_MAX_CONCURRENCY=1`, `SHOPAIKEY_TIMEOUT_MS=45000`
   - `AI_TEST_PAGE_ENABLED=false` (hoặc bật khi có tài khoản admin + `JWT_SECRET` & `DATABASE_URL`)
3. Khi cần lưu trữ bền vững (người dùng, lịch sử bài nộp, PostgreSQL Job Queue), bổ sung `DATABASE_URL` (Neon/Supabase) và chạy:
   ```bash
   npm run db:migrate
   npm run dataset:import -- --dir ielts-writing-dataset
   ```
