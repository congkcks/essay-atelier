# EasyWrite · Kiểm tra hiệu năng ngày 21/12/2026

## Phạm vi

Đã thử HTTP, HTTPS, www và API metadata của easywrite.io.vn. Máy đo không kết nối được cổng 80/443 và không phân giải được www. Công cụ web không truy cập được domain. Chrome headless báo lỗi tiến trình GPU và quyền truy cập, không thu được waterfall. Không thể suy ra tình trạng máy chủ từ lỗi kết nối của máy đo. Chưa triển khai bản sửa.

Chưa xác minh được DNS công khai, chứng chỉ, redirect, Cloudflare, thời gian tương tác Google, mạng từ Render đến PostgreSQL, container cold start, vùng triển khai thực tế hoặc p50/p95 production. Cấu hình render.yaml ghi Singapore. Không có căn cứ xác nhận Supabase ở Frankfurt hay quyết định di chuyển.

## Các phát hiện trong repository

- LocalDatasetService đã đọc một lần, loại 124 bản trùng và giữ 777 đề. Đo Node riêng với --expose-gc, chênh lệch heap sau GC trước và sau nạp kèm metadata là 1.571.800 byte. Con số này gồm chi phí khởi tạo liên quan. heapDelta trong log startup có thể âm khi GC chạy giữa hai lần đo.
- Metadata trước đây được tính lại. API chi tiết còn đọc tuần tự file bài mẫu tới khi tìm được ba bài hoặc hết file, ngay cả khi editor chưa cần bài mẫu. Bản sửa giữ API cũ cho client cũ. Editor dùng view=editor, giữ bản nháp, bỏ truy vấn bookmark và quét bài mẫu. Xem trước dùng API riêng. Khi yêu cầu bài mẫu, hệ thống vẫn quét file.
- Thư viện mặc định trước đây có thể tải danh sách hai lần khi trạng thái đổi từ khách sang đã đăng nhập. Khóa mới độc lập tài khoản. Trong trường hợp này vẫn có hai request gồm một danh sách công khai và một tiến độ. Nếu đã có phiên trước khi mount, số request tăng từ một lên hai nhưng thẻ không đợi các truy vấn tiến độ. Bộ lọc tiến độ cá nhân vẫn cần dữ liệu DB để phân trang chính xác.
- Giữ 12 thẻ mỗi trang theo giao diện hiện có. Tìm kiếm đợi 300 ms sau lần gõ cuối, giữ thẻ cũ khi chuyển trang, cache thẻ 10 phút. Trang chủ dùng chung API thẻ. Ảnh hero đã được ưu tiên, ảnh dưới trang có lazy loading, router đã tự chia mã. Tách thêm Recharts qua import động trong Dashboard và thư viện.
- Login email và đăng ký dùng hồ sơ đã xác minh từ response, giảm một GET /api/auth/me sau mỗi thao tác. Google vẫn cần GET /me sau redirect. Luồng Google dùng state, PKCE S256, một lần đổi code, một lần UserInfo và kiểm tra email_verified. Tra cứu email theo unique index rồi so khớp thông tin định danh Google đã băm. Không có cột Google subject độc lập. Đăng nhập lại bỏ INSERT thừa. Khi tạo mới dùng RETURNING và xử lý xung đột đồng thời. Không đổi cookie HttpOnly, SameSite Lax, Secure mặc định production hoặc trust proxy 1.
- postgres-js dùng pool dùng chung mặc định tối đa 5 kết nối, prepare tắt. Khởi tạo đối tượng pool không đo được thời gian SSL hay kết nối đầu tiên. Schema khai báo unique email, refresh hash, cặp user và prompt cho bookmark, user và ngày cho user_daily_quotas, cùng index phiên theo user và trạng thái thu hồi, submissions theo user và prompt hoặc thời gian tạo. Chưa đối chiếu catalog production hay chạy EXPLAIN ANALYZE.
- Khôi phục tác vụ chấm bài hết hạn từng chặn startup khi cấu hình DB. Nay chạy nền, dùng chung promise trong tiến trình. /api/health vẫn có thể chờ ping DB tới 2,5 giây khi cache hết hạn. AuthService vẫn kiểm tra bảng sessions lần đầu tạo phiên. Không thêm ping giữ máy thức, gọi AI hay đồng bộ dataset.

## Đọc kết quả

Đo fetch tới 127.0.0.1 với NODE_ENV=production, cùng dataset, không cấu hình DATABASE_URL. Mỗi endpoint bỏ lượt đầu, đo 20 lần tuần tự đến khi đọc hết body, lấy thứ hạng 10 và 19. Kích thước tính sau giải nén. HTML chỉ là tài liệu SPA. Các số không bao gồm chạy JS, render, đăng nhập thật hoặc tương tác. Các lượt chạy khác nhau chịu ảnh hưởng cache hệ điều hành và tải máy. Không dùng số startup đơn lẻ để khẳng định Render nhanh hơn.

Log startup tách thời gian từ đầu tiến trình tới bootstrap, tạo module, app.init và sẵn sàng nghe HTTP. Thời gian dataset nằm trong app.init. X-Request-ID liên kết response với log api_perf. Server-Timing đo đến khi gửi header. total trong log đo đến finish gồm cả streaming. Các nhãn db đo thời gian của thao tác ứng dụng, có thể gồm chờ pool và nhiều truy vấn. Log lấy mẫu 2%, giữ request từ 500 ms và callback đã thử đổi token. Không ghi query string, cookie, payload hay giá trị token.

## Tệp sửa

- server/src/main.ts, performance.ts, jobs/jobs.module.ts, dataset/local-dataset.service.ts
- server/src/topics/topics.controller.ts, topics.service.ts
- server/src/auth/auth.controller.ts, auth.service.ts, google.ts
- src/lib/api.ts, auth.tsx
- src/routes/auth.tsx, dashboard.tsx, index.tsx, topics.tsx, write.tsx
- src/components/DashboardCharts.tsx
- server/src/test/auth-sessions.test.ts, public-topics.test.ts và src/test/session-performance.test.ts

Không sửa render.yaml đã thay đổi từ trước, migration, DNS, database hay secrets. Bài kiểm thử nhiều thao tác bcrypt mất 5,52 giây khi chạy riêng nên chỉ bài này tăng timeout từ 5 lên 15 giây.

## Kết quả local, đơn vị ms

| Tài nguyên | Trước p50 | Trước p95 | Sau p50 | Sau p95 |
|---|---:|---:|---:|---:|
| HTML / | 6,59 | 9,61 | 6,03 | 7,65 |
| HTML /topics | 4,83 | 6,26 | 5,29 | 6,32 |
| /api/auth/me khách | 1,82 | 3,92 | 1,77 | 2,29 |
| Metadata | 4,61 | 20,39 | 4,72 | 5,41 |
| 12 đề, trước dùng danh sách đầy đủ, sau dùng cards | 3,75 | 7,53 | 3,90 | 4,95 |
| Đề đầu tiên, sau dùng view=editor | 195,16 | 222,73 | 1,65 | 2,38 |

Danh sách giảm từ 13.650 xuống 5.246 byte, khoảng 61,6%. p50 danh sách không cải thiện. Tiến trình đo từ lúc khởi chạy đến log sẵn sàng là 8,72 giây trước và 4,95 giây sau, mỗi bản một lượt so sánh. Lượt sau đo nội bộ Node 4.815 ms gồm 4.239 ms tới bootstrap, 198 ms tạo module, 206 ms init, trong đó dataset 149 ms. Không đo được thời gian Render cấp container.

npm run typecheck, npm run build và npm test thành công với 57 kiểm thử trong 15 tệp. Smoke test bằng Node xác nhận preview trả 200, progress khách trả 401, cards có ETag và trả 304 khi revalidate, /me có private, no-store. Docker CLI không có. Bundle chính 595.755 byte vẫn vượt cảnh báo Vite. DashboardCharts và TaskFigure có chunk riêng. Chưa kiểm thử giao diện thực tế, OAuth thật, lưu bài, SSE và quota với dịch vụ production.
