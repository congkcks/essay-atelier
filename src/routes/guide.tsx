import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen, CheckCircle2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/guide")({
  component: GuidePage,
});

function GuidePage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
      <div className="border-b hairline pb-5">
        <h1 className="mt-1 font-serif text-3xl font-semibold flex items-center gap-2">
          Hướng dẫn luyện viết với EasyWrite
        </h1>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="bg-paper">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-primary" /> 1. Chọn đề &amp; Soạn thảo
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground space-y-2">
            <p>
              Vào <strong>Thư viện đề bài</strong> để lọc theo Task 1 Academic (biểu đồ), Task 1
              General (thư), Task 2 hoặc đề luyện viết tiếng Anh tổng quát.
            </p>
            <p>
              Trong <strong>Phòng luyện viết</strong>, bạn có thể bật chế độ mô phỏng thi (20/40
              phút) hoặc luyện tập tự do. Bản nháp luôn được lưu vào trình duyệt trước khi đồng bộ
              lên tài khoản.
            </p>
          </CardContent>
        </Card>

        <Card className="bg-paper">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-primary" /> 2. Nhận phản hồi và sửa bài
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground space-y-2">
            <p>
              Hệ thống không bao giờ gọi AI khi bạn đang gõ bài, xem đề, dùng Word Counter hoặc Score
              Calculator.
            </p>
            <p>
              Khi nộp bài, chế độ <strong>Chấm nhanh</strong> ước lượng điểm theo bốn tiêu chí IELTS và đánh dấu các lỗi cần ưu tiên sửa.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="bg-paper">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" /> Minh bạch điểm số &amp; Quyền riêng tư
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs leading-relaxed text-muted-foreground space-y-2">
          <p>
            Mọi điểm Band do AI đánh giá đều là ước lượng học thuật phục vụ luyện tập, không thay
            thế kết quả thi IELTS chính thức.
          </p>
          <div className="pt-2">
            <Button size="sm" asChild>
              <Link to="/write">Bắt đầu luyện viết ngay</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
