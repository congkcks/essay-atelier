import { createFileRoute, Link } from "@tanstack/react-router";
export const Route = createFileRoute("/privacy")({ component: Page });
function Page() {
  return (
    <article className="mx-auto max-w-3xl px-4 sm:px-6 space-y-8 py-14 leading-relaxed text-muted-foreground">
      <header>
        <p className="mb-3 text-sm font-medium text-primary">EasyWrite</p>
        <h1 className="font-serif text-4xl font-semibold text-foreground">Chính sách bảo mật</h1>
      </header>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">
          Tài khoản và đăng nhập
        </h2>
        <p>
          EasyWrite lưu email, tên hiển thị, trình độ và mục tiêu luyện viết trong PostgreSQL. Với
          tài khoản dùng mật khẩu, hệ thống lưu bản băm mật khẩu. Khi bạn chọn Google, máy chủ
          NestJS dùng Google OAuth để nhận email đã xác minh, tên và mã định danh. EasyWrite lưu bản
          băm mã định danh để nhận diện tài khoản và không lưu mật khẩu Google hay token Google vào
          hồ sơ.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">
          Cookie và phiên đăng nhập
        </h2>
        <p>
          NestJS tạo phiên riêng cho EasyWrite. Cookie HttpOnly giữ mã truy cập và mã làm mới phiên.
          Một cookie tạm thời trong tối đa 10 phút giúp kiểm tra lượt đăng nhập Google. PostgreSQL
          lưu bản băm mã làm mới, thông tin trình duyệt, thời điểm hoạt động và hạn phiên để bạn có
          thể xem và thu hồi phiên trong mục tài khoản.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Bài viết và tiến độ</h2>
        <p>
          Trình duyệt có thể lưu bản nháp và tùy chọn trên thiết bị. Khi dùng tài khoản, bản nháp
          đồng bộ, bài nộp, điểm số, nhận xét, mục đã đánh dấu và lượt dùng AI có thể được lưu trong
          PostgreSQL để khôi phục bài viết, hiển thị tiến độ và quản lý hạn mức.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Khi bạn dùng AI</h2>
        <p>
          Để chấm bài hoặc giải thích lỗi, máy chủ có thể gửi đề bài, nội dung bạn nhập và ngữ cảnh
          liên quan tới Gemini qua ShopAIKey Gemini API. EasyWrite có thể lưu kết quả vào bộ nhớ đệm
          để dùng lại và ghi nhật ký sử dụng. Hãy bỏ tên thật, thông tin liên hệ và dữ liệu nhạy cảm
          khỏi bài trước khi gửi.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Quản lý dữ liệu</h2>
        <p>
          Bạn có thể xóa dữ liệu trang web trong trình duyệt để bỏ bản nháp cục bộ. Thao tác này và
          việc đăng xuất vẫn giữ dữ liệu đã lưu trên máy chủ. Nếu muốn xem, sửa hoặc yêu cầu xóa dữ
          liệu tài khoản, hãy liên hệ qua mục hỗ trợ.
        </p>
      </section>
      <nav className="flex flex-wrap gap-6 border-t pt-6 text-primary underline">
        <Link to="/support">Liên hệ hỗ trợ</Link>
        <Link to="/terms">Điều khoản sử dụng</Link>
      </nav>
    </article>
  );
}
