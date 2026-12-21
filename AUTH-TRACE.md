# EasyWrite · Điều tra đăng nhập ngày 21/12/2026

## Tải đồng thời của 10 tài khoản

Mô phỏng 10 Dashboard riêng biệt cùng gọi overview và recommendations. Ngay sau đó đưa thêm 10 cặp truy vấn nối tiếp vào cùng pool để mô phỏng tìm user và tạo session khi đăng nhập lại. Chạy service thống kê, quota và gợi ý thật với dữ liệu rỗng, mỗi lượt đọc tương ứng một truy vấn đơn giản qua Postgres.js đến server giả lập trên loopback. Pool có 5 kết nối, mỗi truy vấn mất 325 ms theo giả định từ log Render. Không gồm thời gian Google, mạng người dùng, khởi động pool lạnh hoặc render. Mỗi cấu hình đo một lần.

| Cấu hình | Lượt đọc Dashboard | Cặp truy vấn login chậm nhất | Tổng thời gian |
|---|---:|---:|---:|
| Ban đầu | 150 | 9.170 ms | 11.136 ms |
| Dùng chung thống kê đang chạy theo user | 90 | 5.896 ms | 7.202 ms |
| Giới hạn lượt thống kê, tải CEFR song song | 90 | 2.949 ms | 7.842 ms |
| Giới hạn lượt thống kê, tải CEFR sau thống kê | 90 | 2.292 ms | 7.850 ms |

Bản cuối ưu tiên thời gian đăng nhập. Với DB_POOL_MAX=5, mỗi tiến trình xử lý tối đa hai lượt tổng hợp thống kê song song, các lượt còn lại chờ theo thứ tự đến. Sau 10 giây chờ, service trả 503. Xem overview_wait trong trace. Đây là giới hạn số lượt tổng hợp, không dành riêng kết nối DB. Thống kê đang chạy chỉ chia sẻ trong cùng userId và được xóa khi thành công hoặc thất bại. Kiểm thử AuthService riêng dùng DB trong RAM, xác minh 10 tài khoản không dùng chung phiên và chỉ kiểm tra bảng sessions một lần.

Chạy lại mô phỏng trong PowerShell

```powershell
$env:TEST_PG_LATENCY_MS = "325"
node_modules\.bin\vitest.cmd run server/src/test/pool.test.ts -t "ten concurrent" --disableConsoleIntercept
Remove-Item Env:TEST_PG_LATENCY_MS
```

## Log production do người dùng cung cấp, trước bản sửa pool

Các mốc giờ là UTC. Cùng một boot suốt đoạn log, server ready sau 11.112 ms, trong đó 8.414 ms tới bootstrap. Khi nhận yêu cầu Google đầu tiên, uptime đã là 84,5 giây. Các lần sau trên 22 phút. Không có dấu hiệu khởi động lại trong các lần đăng nhập này. Toàn bộ flowId là null nên ghép các request theo thời gian chỉ là ước lượng. Không suy ra thời gian click hoặc render từ log server.

| Bắt đầu OAuth | NestJS trả 302 (ms) | Đổi code (ms) | UserInfo (ms) | Kết quả callback |
|---|---:|---:|---:|---|
| 10:48:31 | 6,60 | 431,49 | 246,81 | 302 sau 1.354,63 ms |
| 11:09:23 | 1,77 | 73,20 | 41,64 | Ngắt sau 9.372,09 ms |
| 11:09:43 | 1,71 | 109,98 | 68,53 | Ngắt sau 71.496,32 ms |

Lần thành công mất 0,49 ms kiểm tra state, 324,01 ms tìm user, 0,08 ms kiểm tra subject, 346,22 ms tạo session (gồm 341,32 ms insert và 0,63 ms ký JWT), 2,01 ms ghi cookie. Sau callback khoảng 2.075 ms mới thấy me tiếp theo, mất 326,88 ms. Trước OAuth, me mất 2.254,97 ms, gồm 2.155,87 ms refresh với 990,99 ms mở kết nối. Config và Google start vẫn trả lời khi me đang chạy.

Hai callback lỗi dừng sau identity_verify, trước khi db_user_lookup kết thúc. Các request statistics và recommendations trước đó bị ngắt sau khoảng 45 giây. Một me và một topics/:id bị ngắt sau khoảng 1.196 giây. Không có log truy vấn hoàn tất tương ứng trong khoảng chờ. Các route không cần DB vẫn trả lời. Status 200 mặc định kèm ok=false ở các request này không chứng minh đã gửi được response. Chưa đủ dữ liệu phân biệt chờ pool, lỗi đường truyền, pooler ngừng phản hồi hoặc khóa SQL.

### Bản sửa cần xác nhận trên Render

Postgres.js 4.3.0 cảnh báo trong README về pipelining với Supavisor transaction mode trước 2.10. Chưa xác nhận phiên bản production. Mô phỏng pooler im lặng khi nhận truy vấn chồng trên cùng socket, 5 kết nối, 12 truy vấn. Mặc định hoàn tất 0/12 sau 1.503 ms. Giới hạn một truy vấn mỗi socket hoàn tất 12/12 trong 115 ms. Đây là thử nghiệm điều kiện lỗi giả lập.

DatabaseService áp dụng cho toàn bộ pool runtime. Chờ hàng đợi tối đa 5 giây, thời hạn truy vấn gồm cả chờ 10 giây, thời gian chờ hủy 2 giây. Đây là giới hạn từng truy vấn, không phải tổng thời gian HTTP. Có thể giảm thông lượng hoặc ngắt truy vấn dài. Không tự thử lại lệnh ghi khi chưa biết đã commit chưa. AuthController trả 503 khi refresh ngầm gặp lỗi hệ thống và chỉ xóa cookie khi xác thực bị từ chối. Kiểm thử trong server/src/test/pool.test.ts và auth-sessions.test.ts.

Sau deploy, kiểm tra dòng pool initialized có pipeline=1. Theo dõi pg_pool_wait, pg_pending_before_send, pg_pending_response, pg_QUEUE_TIMEOUT, pg_QUERY_TIMEOUT và http.aborted. Kiểm tra callback trả 302 thành công và cả hai API Dashboard có http.complete. Một cảnh báo pending sau 2 giây chỉ là mốc đo. Xem cùng requestId và các bộ đếm pool để phân biệt chờ gửi và chờ trả lời.

Máy kiểm thử không kết nối được easywrite.io.vn và thiếu Docker CLI. Không deploy, không truy cập Supabase thật. Các số local dưới đây dùng đơn vị ms. Từng lần chạy là một mẫu, không đại diện p50 hay p95.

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
