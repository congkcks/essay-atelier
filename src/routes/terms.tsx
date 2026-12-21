import { createFileRoute, Link } from "@tanstack/react-router";
export const Route = createFileRoute("/terms")({ component: Page });
function Page() {
  return (
    <article className="mx-auto max-w-3xl px-4 sm:px-6 space-y-8 py-14 leading-relaxed text-muted-foreground">
      <header>
        <p className="mb-3 text-sm font-medium text-primary">EasyWrite</p>
        <h1 className="font-serif text-4xl font-semibold text-foreground">Điều khoản sử dụng</h1>
      </header>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Phạm vi sử dụng</h2>
        <p>
          Khi sử dụng EasyWrite, bạn đồng ý với các điều khoản này. EasyWrite cung cấp đề luyện
          viết, công cụ soạn bài và phản hồi phục vụ tự học IELTS Writing.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Tài khoản của bạn</h2>
        <p>
          Bạn có thể dùng email và mật khẩu hoặc đăng nhập qua Google OAuth do NestJS xử lý. Hãy bảo
          vệ tài khoản, đăng xuất trên thiết bị dùng chung và thu hồi phiên lạ. EasyWrite không tự
          ghép tài khoản Google với tài khoản mật khẩu trùng email.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">
          Quyền đối với nội dung
        </h2>
        <p>
          Bạn giữ quyền đối với bài viết của mình. Chỉ gửi nội dung bạn có quyền sử dụng. Khi nộp
          bài, bạn cho phép EasyWrite lưu và xử lý bài để cung cấp tính năng đã chọn, bao gồm gửi
          nội dung liên quan qua ShopAIKey Gemini API khi cần phản hồi AI. Tôn trọng giấy phép của
          đề và bài mẫu khi sử dụng lại.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Điểm số và hạn mức</h2>
        <p>
          Điểm band ước tính và gợi ý của Gemini có thể sai. Hãy kiểm tra lại trước khi áp dụng. Chỉ
          đơn vị tổ chức kỳ thi mới cấp kết quả IELTS chính thức. Tính năng AI phụ thuộc vào hạn mức
          tài khoản và tình trạng dịch vụ của nhà cung cấp.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-serif text-2xl font-semibold text-foreground">
          Sử dụng có trách nhiệm
        </h2>
        <p>
          Không truy cập tài khoản của người khác, vượt hạn mức, phát tán nội dung trái phép hoặc
          gây gián đoạn hệ thống. EasyWrite có thể tạm khóa tài khoản vi phạm để bảo vệ người dùng.
          Bạn có thể liên hệ hỗ trợ để yêu cầu xem xét.
        </p>
      </section>
      <nav className="flex flex-wrap gap-6 border-t pt-6 text-primary underline">
        <Link to="/support">Liên hệ hỗ trợ</Link>
        <Link to="/privacy">Chính sách bảo mật</Link>
      </nav>
    </article>
  );
}
