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

## Triển khai Production (Docker + Render Free)

Dự án được đóng gói bằng **Multi-stage Dockerfile** thành 1 image duy nhất (1 Node.js process serving React/Vite SPA + NestJS API + SSE Streaming + dataset tĩnh) trên **Render Free (Singapore)**.

Xem hướng dẫn chi tiết từng bước tại [DEPLOY.md](DEPLOY.md).

Tóm tắt nhanh với Blueprint (`render.yaml`):
1. Push repository lên GitHub (đảm bảo không commit `.env`).
2. Trên Render Dashboard chọn **New +** → **Blueprint** → kết nối repository.
3. Điền biến bí mật bắt buộc: `DATABASE_URL` (Supabase Transaction Pooler port `6543`) và `SHOPAIKEY_API_KEY` (`JWT_SECRET` được Render tự sinh ngẫu nhiên).
4. Nhấn **Apply** — Render tự build `Dockerfile` và kiểm tra health check tại `/api/health`.
