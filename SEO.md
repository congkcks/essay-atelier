# EasyWrite · SEO

## Baseline 21/12/2026 trước khi sửa mã
main 4b4326d. React 19.3.1, Vite 8.1.7, TanStack Router 1.171.0 (SPA), Nest 12.7.2 theo node_modules local. index.html có lang vi, viewport, title, description, OG, Twitter và logo chờ. Không có H1, nội dung, liên kết điều hướng, canonical hay schema. createRoot gắn trang sau khi tải JS. Nest trả shell 200 cả cho URL lạ. robots cho phép crawl nhưng thiếu sitemap, public không có sitemap. Đã có WebP responsive, ưu tiên hero, tách route và cache asset hash.

curl lỗi 7, công cụ web không truy cập được apex, www, robots và sitemap. Đây là baseline mã nguồn, chưa xác nhận HTML, status, redirect, trang đã index hay số đo production. Máy thiếu Lighthouse và Docker. Chưa có báo cáo PSI, Rich Results hoặc Search Console.

## Quy trình phát hành

1. Dùng Node 22 như Dockerfile, npm ci theo lockfile. Chạy npm run typecheck, npm run build, npm test theo thứ tự. Test hydration đọc dist/pages nên cần build trước. Không dùng vite preview làm bằng chứng về HTTP production. Vite dev chỉ xử lý route SPA, các trang đọc tĩnh mới cần Nest.
2. Tại gốc repo chạy node dist/server/main.js. Ở terminal thứ hai chạy npm run test:seo -- http://127.0.0.1:3000 (đổi cổng theo PORT). Script kiểm HTML không chạy JS, sitemap, anchor, metadata, liên kết, noindex, 401 và 404. Chỉ chạy trên instance local biệt lập.
3. Kiểm tra container bằng docker build -t easywrite-seo . rồi docker run --rm -p 127.0.0.1:10000:10000 easywrite-seo và lặp test với cổng 10000. Kiểm tra /api/health. Không nhúng bí mật vào image. Thử OAuth bằng tài khoản kiểm thử và callback đã đăng ký ở môi trường staging, xác nhận phiên, logout và quyền sở hữu bài giữa hai tài khoản. Chỉ phát hành sau khi chủ dự án xác nhận.
4. Trên Chrome, chạy Lighthouse ba lần mỗi cấu hình mobile và desktop với cache sạch, ghi trung vị Performance, Accessibility, Best Practices, SEO, LCP và CLS cùng phiên bản Chrome. Kiểm tra 360, 768, 1440 px, chế độ tối, phím Tab, Enter, Escape, tương phản, giảm chuyển động, menu, cuộn, demo sửa lỗi và console. Đối chiếu INP với dữ liệu thực trong Search Console. Tách lần đầu sau Render sleep và lần tải ấm, đo TTFB bằng curl -sS -o NUL -w "%{time_starttransfer}" https://easywrite.io.vn/ trên Windows. Không chạy ping duy trì dịch vụ.
5. Sau phát hành được duyệt, dùng curl -i xem HTML và curl -I kiểm tra apex, www, HTTP, HTTPS, /PRIVACY/, ?utm_source=check, OAuth và Render. Nest chỉ chuẩn hóa host cho trang tĩnh, tin một proxy. Kiểm tra X-Forwarded-Proto tại Render để tránh vòng chuyển hướng. Chưa ép host Render vì chưa xác minh cấu hình. Kiểm tra DNS/TLS www riêng. Dùng [PageSpeed](https://pagespeed.web.dev/), [Schema Validator](https://validator.schema.org/) và [Rich Results Test](https://search.google.com/test/rich-results) trên URL thật. Schema hợp lệ không bảo đảm rich result.

## Bảo trì

- src/seo.tsx quản lý metadata và schema. src/prerender.tsx render React với history riêng cho trang chủ, privacy, terms, policies. Nội dung đọc trong src/reading.tsx được tạo thành HTML độc lập, không tải JS ứng dụng. Dùng đường dẫn chữ thường, số, gạch ngang và dấu / giữa cấp. Dùng thẻ a để chuyển tới trang tĩnh. Bổ sung nội dung độc đáo, CTA, liên kết từ danh mục và kiểm tra lại sitemap. Giữ giới thiệu và FAQ trong landing để tránh lặp. Không tự đặt lastmod theo ngày build.
- dist/pages nằm ngoài static root. Nest ánh xạ tên file, hai dấu gạch dưới biểu thị cấp con. Khi thêm route ứng dụng, cập nhật danh sách known trong server/src/main.ts và test deep link. Shell dist/client/index.html có noindex. Bộ lọc, URL cá nhân và API nằm ngoài sitemap. Không chặn JS/CSS trong robots. Giữ JwtAuthGuard và kiểm tra chủ sở hữu của submissions. Không nhúng hồ sơ, token hoặc bài cá nhân vào HTML. Giữ cache immutable cho asset có hash, không cache chung API.
- DatasetService dùng local ở build, 777 đề sau khi bỏ 124 trùng, 0 không hợp lệ. Academic 50, General Training 68, Task 2 có 158, General English 501. Kiểm tra giấy phép và nguồn tại /policies#nguon-de trước khi trích dẫn đề, bài mẫu hoặc biểu đồ. Chỉ mở trang từng đề khi có quyền và có hướng dẫn riêng. Không gắn nhãn đề thi thật. Không gọi AI hoặc database để tạo bài. Ảnh chia sẻ có sẵn 1200 × 630, favicon, Apple Touch và manifest được giữ cùng nhận diện.
- Nghiên cứu định tính ngày 21/12/2026 từ kết quả tìm kiếm tiếng Việt, đối chiếu [Vietdemy](https://www.vietdemy.vn/cham-thu-ielts-writing/) và [7 Writing](https://7writing.com/tools/ielts-writing-checker/). Không có dữ liệu lượng tìm kiếm hoặc độ khó.

| Ý định chính | Cụm phụ | Truy vấn dài | URL |
|---|---|---|---|
| Chấm IELTS Writing bằng AI | điểm ước lượng | web chấm Writing miễn phí có giới hạn gì | /cham-ielts-writing |
| Đề IELTS Writing | luyện viết online | luyện viết thư Task 1 General Training | /thu-vien-de, /task-1-general |
| Task 1 Academic | so sánh dữ liệu | cách viết Overview khi hai xu hướng ngược nhau | /task-1-academic |
| Writing Task 2 | lập dàn ý | cách phát triển luận điểm bằng ví dụ | /task-2, /hoc-writing/phat-trien-luan-diem |
| Kiểm tra ngữ pháp tiếng Anh | sửa câu | lỗi hòa hợp chủ ngữ và động từ | /kiem-tra-ngu-phap |
| Tự luyện viết | nhật ký | cách luyện viết tại nhà trong ba buổi | /general-english, /hoc-writing/tu-luyen |

## Google Search Console

Theo [hướng dẫn xác minh của Google](https://support.google.com/webmasters/answer/9008080?hl=vi), thêm thuộc tính Miền easywrite.io.vn, sao chép TXT do Google cấp vào DNS gốc (thường là @). Giữ TXT hiện có, chờ DNS cập nhật, chọn Xác minh và giữ bản ghi. Sau khi phát hành và xác nhận sitemap trả 200, gửi https://easywrite.io.vn/sitemap.xml trong Sơ đồ trang web. Dùng Kiểm tra URL với /, /thu-vien-de, /cham-ielts-writing và một bài hướng dẫn. So sánh canonical Google chọn và canonical khai báo, xem HTML kết xuất và trạng thái crawl. Không yêu cầu lập chỉ mục hàng loạt.

Hằng tuần xem Lập chỉ mục trang, lý do loại trừ và Core Web Vitals theo thiết bị. Trong Hiệu suất tìm kiếm, so sánh 28 ngày gần nhất với 28 ngày trước, lọc Việt Nam và thiết bị, xem lượt hiển thị, nhấp chuột, CTR và vị trí theo truy vấn và trang. Ưu tiên cải thiện tiêu đề trang có nhiều hiển thị nhưng CTR thấp và kiểm tra nội dung có đúng ý định tìm kiếm. Ghi ngày thay đổi để đối chiếu. Gửi sitemap không bảo đảm thời gian hay số URL được index.

## Kết quả local ngày 21/12/2026

Bản sao Git seo-work từ 4b4326d do sandbox chặn tạo ref trong .git gốc. Dùng node_modules có sẵn của workspace cha, Node 24.21.0. Chưa xác minh npm ci mới trong Node 22. Không merge, push hay deploy. Để lấy đúng nhánh từ thư mục gốc khi chưa có nhánh cùng tên, dùng git fetch ./seo-work feature/seo-optimization:refs/heads/feature/seo-optimization rồi git switch feature/seo-optimization. Thư mục seo-work là repo độc lập chưa được theo dõi ở repo cha, không thêm thư mục này vào commit của repo cha.

| Hạng mục | Trước theo mã nguồn | Sau build và kiểm tra local |
|---|---|---|
| HTML trang chủ trước JS | Logo chờ, không có H1 | 42.794 byte, 10.570 byte khi gzip bằng Node, 1 H1, 19 section, 36 liên kết, 11 ảnh |
| Discovery | Không sitemap | 16 URL có đường dẫn từ trang chủ, 16 title và description riêng, canonical đúng, JSON-LD phân tích được |
| HTTP | Fallback 200 kể cả URL lạ | 16 GET 200, 76 liên kết và tài nguyên HEAD 200, URL lạ 404, redirect 308 với host/proto mô phỏng |
| Quyền riêng tư | Có guard backend | GET /api/submissions 401 khi chưa đăng nhập, shell cá nhân noindex và no-store |
| Lighthouse SEO, Performance, Accessibility, Best Practices | Chưa đo desktop và mobile | Chưa đo desktop và mobile |

npm run typecheck và npm run build thành công. npm test qua 74/74 test trong 18 file, gồm OAuth mô phỏng. Lần đầu test đăng nhập đồng thời quá 5 giây khi chạy cùng build, chạy lại toàn bộ sau build đã qua. Test jsdom kiểm tra hydration trang chủ với dark mode, giữ H1 và canonical khi chuyển sang privacy. Smoke test chạy Nest với NODE_ENV=production trên loopback, không cấp khóa AI hay database. Đã kiểm tra ảnh OG 1200 × 630 và cache immutable của JS có hash. Chưa đo LCP, CLS, INP, cold/warm Render hoặc kiểm tra trình duyệt thật. Chrome headless bị chặn, Lighthouse thiếu cả trong npm cache, máy thiếu Docker. Chưa xác minh OAuth thật, Rich Results, Schema Validator, PageSpeed, DNS, Google Search Console hay index. Không có kết luận về điểm 100.

### Tệp thay đổi

- Dockerfile, package.json, vite.config.ts, index.html và public/robots.txt điều phối build và crawl.
- src/prerender.tsx, src/seo.tsx, src/reading.tsx cung cấp HTML tĩnh, metadata, danh mục, bài hướng dẫn và sitemap.
- src/main.tsx, src/lib/theme.tsx, src/routes/index.tsx, src/components/PublicLayout.tsx xử lý hydration, theme, heading và liên kết.
- server/src/main.ts phân phối HTML, kiểm soát status và cache.
- src/test/seo.test.ts, seo-smoke.mjs và SEO.md lưu kiểm thử và quy trình vận hành.

## So sánh trước khi push

Build lại client từ 4b4326d và bản SEO bằng Vite 8.1.7 trong cùng workspace. Cộng số byte gzipSync mặc định của HTML, script và stylesheet local cùng modulepreload được khai báo trực tiếp trong HTML ban đầu. Không tính ảnh, font, request API hay module tải động. Đây là kích thước truyền mô phỏng, không phải tốc độ chạy.

| Byte gzip | 4b4326d | SEO sau tách Layout |
|---|---:|---:|
| HTML | 1.386 | 10.570 |
| JS | 165.315 | 156.041 |
| CSS | 18.248 | 18.274 |
| Tổng | 184.949 | 184.885 |

src/routes/__root.tsx tải Layout bằng React.lazy khi mở workspace. Giảm 9.274 byte JS ban đầu, bù phần HTML tăng trên trang chủ. Cần đo thêm lần đầu mở workspace vì có thêm request cho Layout. Không suy ra Core Web Vitals từ dung lượng.
