import { createFileRoute, Link } from "@tanstack/react-router";
import datasetCredits from "../../ielts-writing-dataset/licenses/ATTRIBUTION.md?url&no-inline";

export const Route = createFileRoute("/policies")({ component: Policies });

function Policies() {
  return (
    <article className="mx-auto max-w-3xl px-4 sm:px-6 space-y-10 py-14 text-sm leading-relaxed text-muted-foreground">
      <h1 className="font-serif text-4xl font-semibold text-foreground">
        Thông tin sử dụng EasyWrite
      </h1>
      <section id="bao-mat" className="space-y-3">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Chính sách bảo mật</h2>
        <p>
          EasyWrite dùng email, tên hiển thị và thông tin phiên để quản lý tài khoản. Bản nháp có thể
          được lưu trên trình duyệt. Nếu đăng nhập, bạn có thể đồng bộ bản nháp và xem lại các bài
          đã chấm trong lịch sử.
        </p>
        <p>
          Khi bạn yêu cầu chấm bài hoặc sử dụng công cụ AI, nội dung liên quan được gửi tới dịch vụ
          xử lý AI để tạo phản hồi. Hãy tránh đưa thông tin riêng tư vào bài luyện tập.
        </p>
        <p>
          Bạn có thể xem và thu hồi các phiên đăng nhập trong{" "}
          <Link to="/auth" className="text-primary underline">
            tài khoản EasyWrite
          </Link>
          .
        </p>
      </section>
      <section id="dieu-khoan" className="space-y-3">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Điều khoản sử dụng</h2>
        <p>
          EasyWrite cung cấp các công cụ luyện viết miễn phí. Một số tính năng AI cần tài khoản và có
          giới hạn lượt sử dụng. Điểm band và nhận xét AI dùng để tham khảo trong quá trình luyện
          tập. Kỳ thi IELTS cấp kết quả chính thức.
        </p>
        <p>
          Chỉ nộp nội dung bạn có quyền sử dụng và tuân theo giấy phép của nguồn khi dùng lại đề
          hoặc bài mẫu.
        </p>
      </section>
      <section id="nguon-de" className="space-y-3">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Nguồn đề bài</h2>
        <p>
          Thư viện kết hợp đề tự biên soạn và đề luyện tập từ các bộ dữ liệu có ghi nguồn. Chi tiết
          nguồn và loại đề xuất hiện khi mở từng đề trong{" "}
          <Link to="/topics" className="text-primary underline">
            thư viện
          </Link>
          .
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <a
              className="text-primary underline"
              href={datasetCredits}
              download="easywrite-dataset-attribution.md"
            >
              Ghi công bộ dữ liệu IELTS Writing
            </a>
          </li>
          <li>
            <a className="text-primary underline" href="/dataset-assets/ATTRIBUTION.md">
              Ghi công hình ảnh Task 1
            </a>
          </li>
        </ul>
      </section>
    </article>
  );
}
