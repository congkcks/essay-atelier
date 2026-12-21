# EasyWrite · Điều tra đăng nhập ngày 21/12/2026

Chưa xác định nguyên nhân trên Render. Máy kiểm thử không kết nối được easywrite.io.vn và thiếu Docker CLI. Không deploy, không truy cập Supabase thật. Các số dưới đây dùng đơn vị ms. Từng lần chạy là một mẫu, không đại diện p50 hay p95.

## Thu một trace production

1. Triển khai bản có tracing, bật `AUTH_PERFORMANCE_DEBUG=1` trên Render. Việc đổi biến có thể làm server khởi động lại. Giữ log từ lúc boot.
2. Mở cửa sổ ẩn danh tại https://easywrite.io.vn/. Trong DevTools bật Preserve log cho cả Console và Network. Chạy trong Console

   ```js
   sessionStorage.removeItem("ew.flow")
   sessionStorage.setItem("AUTH_PERFORMANCE_DEBUG", "1")
   location.reload()
   ```

3. Nhấn Đăng nhập, chọn Google một lần, tới Dashboard rồi mở Writing Library. Không reload giữa các bước.
4. Chỉ gửi các dòng JSON Console có `ew_perf` và JSON Render có cùng `flowId`. Lấy thêm các dòng cùng `requestId` của callback vì server chỉ tin flow sau khi kiểm tra state và chữ ký. Kèm các dòng startup cùng `bootId`. Nếu có thể, ghi số Duration, Waiting và HTTP status của hai Document Google start và callback trong Network. Không gửi HAR, URL đầy đủ, ảnh Headers, cookie, token, log Google hay nội dung request/response.
5. Đóng cửa sổ ẩn danh và tắt biến trên Render. Nếu dùng tab thường, xóa hai khóa sessionStorage trên rồi tải lại.

Mỗi Document có mốc `atMs` riêng. Dùng chênh lệch `atMs` trong cùng Document. Dùng Network để đo qua redirect. Không trừ timestamp của hai máy chưa đồng bộ. `status` và `requestId` có thể null ở các bước chưa có HTTP. `http.complete` có status cuối và có thể báo thất bại kể cả khi trả 302. Server-Timing kết thúc lúc ghi header. Các khoảng lồng nhau không cộng dồn. `afterFrame` qua hai requestAnimationFrame chỉ ước lượng cơ hội vẽ.

## Chrome headless local, bản production

Chrome DevTools Protocol với profile mới, server Node trên loopback, Google bên ngoài bị chặn. Dùng cấu hình Google giả và cổng PostgreSQL không phục vụ. Click bằng DOM sau khi Landing đã ổn định. Dashboard mở bằng Document riêng với me, statistics và recommendations giả lập. API progress và refresh dùng server thật ở local, không có cookie phiên. Đây là kịch bản phiên hết hạn có chủ đích.

| Phép đo | Trước sửa retry | Sau sửa retry |
|---|---:|---:|
| Click → DOM form | 34,1 | 38,5 |
| Click → Google khả dụng | 52,3 | 58,4 |
| Click Google → redirect 302, xấp xỉ | 14,50 | 17,78 |
| Request Google → 302 theo Chrome | 7,98 | 9,86 |
| NestJS tới header 302 | 4,35 | 5,54 |
| Refresh trong 9 giây khi progress bị 401 | 4 lần | 1 lần |

Trước sửa, lần refresh cuối kết thúc sau 7.114,2 ms tính từ lần gọi progress đầu. Sau sửa là 83,4 ms. React Query đã thử lại sau khoảng 1, 2 và 4 giây dù interceptor đã thử refresh. Chỉ dừng retry cho 401 cuối của progress. Các chênh lệch trước bước này không cho thấy cải thiện đăng nhập.

### Chi tiết lần sau sửa

- Node ready lúc 3.491,05, trong đó tới đầu bootstrap 3.020,53, tạo module 165,02, app.init gồm đăng ký route và lifecycle 175,33, tạo pool 9,38, dataset 93,52. Pool khởi tạo lười. Jobs chạy phục hồi lease nền. Không thấy migration, gọi AI hoặc tải danh sách model chặn startup. Không suy ra cold start Render từ mẫu local.
- Landing tải JS chính 458,33 kB (gzip 146,24), mất 55,7. CSS tới header 19,38. Có ảnh tải song song, không ghi nhận request font riêng. AuthProvider commit lúc 276,2. Meta và me bắt đầu lúc 281,2 và 284,6. Me mất 291,2 tới khi JS nhận header, server hoàn tất trong 3,58. Chênh lệch này cần kiểm tra main thread và Network khi click sớm. Trong mẫu này me đã xong trước click.
- PublicLayout dùng TanStack Link. Không Document mới, không remount provider khi tới auth, một me, một config, không refresh. Router bắt đầu sau 2,4. Không có loader auth. Chunk auth 12,92 kB (gzip 4,05), tải 12,6. Render sau 28,4, commit 38,5, afterFrame 55. Config bắt đầu sau 40,3, nhận header sau 14. Form không chờ config, nút Google chờ config.
- Google dùng anchor Document trực tiếp, không có fetch trung gian. Click tới request khoảng 7,92. Middleware 0,41, cấu hình 0,03, state/PKCE/cookie 1,37, URL 0,21, hoàn tất 302 sau 5,99 phía Node. Không có OAuth Guard riêng, không query DB ở bước này.
- Từ đầu Document dashboard, chunk mất 32,7, Dashboard commit lúc 369,5 và Layout 370. Me bắt đầu lúc 375,4. Statistics và recommendations bắt đầu lúc 426,4 và 427,9, chạy song song. Library commit sau 42,4. Meta và cards mất 19,4 và 17,8, trước progress. Không đo được callback thật tới Dashboard.

### Callback trong NestJS test riêng

Google mock và DB trong RAM, tổng 10,62. State 0,57, đổi code 1,46, UserInfo một lần 0,23, xác thực danh tính 0,01, tìm email 1,56, insert user 0,54, kiểm tra subject 0,03, session 4,08 (kiểm tra bảng 0,12, insert 0,19, ký JWT 3,12), cookie 0,36. State sai bị từ chối trước khi gọi Google. Các số này không đo mạng Google hoặc PostgreSQL.

Schema khai báo users_email_uidx, sessions_refresh_hash_uidx và sessions_user_revoked_idx. Subject được đối chiếu qua hash sau tìm email, không có truy vấn subject hay update user riêng. Lần tạo session đầu có thể kiểm tra và tạo bảng nếu thiếu theo code sẵn có. Không thay schema. Pool dùng chung, mặc định 5, idle 20 giây, connect timeout 10 giây. pg_queue_to_send gồm chờ pool, kết nối và chuẩn bị gửi. pg_query sau khi gửi gồm cả mạng, khóa và thực thi. Khi không gửi được thì ghi toàn thời gian thất bại. pg_connect và pg_transaction chỉ có khi driver phát sự kiện tương ứng. Chưa xác minh index thực tế, lock hoặc mức sử dụng pool production.

## Tệp thay đổi

- Frontend gồm src/main.tsx, src/lib/auth-trace.ts, src/lib/api.ts, src/lib/auth.tsx, src/components/PublicLayout.tsx, src/components/Layout.tsx và src/routes/{auth,dashboard,topics}.tsx.
- Backend gồm Dockerfile, server/src/{main,performance}.ts, server/src/auth/{auth.controller,auth.guard,auth.service,google}.ts, server/src/db/database.service.ts, server/src/dataset/local-dataset.service.ts và server/src/test/auth-sessions.test.ts.
