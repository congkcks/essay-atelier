import { createFileRoute, Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

export const Route = createFileRoute("/support")({ component: SupportPage });

function SupportPage() {
  const configuredUrl = import.meta.env.VITE_SUPPORT_URL?.trim();
  const supportUrl =
    configuredUrl && /^(?:https:\/\/|mailto:)/i.test(configuredUrl) ? configuredUrl : undefined;
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <h1 className="font-serif text-3xl font-semibold">Liên hệ và hỗ trợ</h1>
      <div className="grid gap-5 md:grid-cols-2">
        <Card className="bg-paper">
          <CardHeader>
            <h2 className="text-lg font-semibold">Câu hỏi thường gặp</h2>
          </CardHeader>
          <CardContent className="space-y-4 text-sm leading-relaxed text-muted-foreground">
            <div>
              <h3 className="font-semibold text-foreground">Bài viết ngắn có chấm được không?</h3>
              <p>
                Bạn có thể nộp bài từ 30 từ. Bài ngắn hơn độ dài khuyến nghị vẫn nhận được nhận xét
                nhưng điểm hoàn thành yêu cầu đề có thể bị ảnh hưởng.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-foreground">Tính năng nào dùng được ngay?</h3>
              <p>
                Bạn có thể đọc đề, viết nháp, kiểm tra ngữ pháp cục bộ và tính điểm IELTS trước khi
                tạo tài khoản.
              </p>
            </div>
            <Link to="/guide" className="inline-block font-semibold text-primary underline">
              Xem hướng dẫn luyện viết
            </Link>
          </CardContent>
        </Card>
        <Card className="bg-paper">
          <CardHeader>
            <h2 className="text-lg font-semibold">Góp ý hoặc báo lỗi</h2>
          </CardHeader>
          <CardContent className="space-y-4 text-sm leading-relaxed text-muted-foreground">
            {supportUrl ? (
              <>
                <p>Với lỗi hiển thị, hãy ghi tên trang, thiết bị và các bước dẫn đến lỗi.</p>
                <Button variant="outline" asChild>
                  <a href={supportUrl}>
                    Mở kênh liên hệ <ExternalLink />
                  </a>
                </Button>
              </>
            ) : (
              <p>
                EasyWrite chưa công bố kênh tiếp nhận góp ý. Bạn có thể xem các câu hỏi thường gặp và
                hướng dẫn luyện viết trên trang này.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
