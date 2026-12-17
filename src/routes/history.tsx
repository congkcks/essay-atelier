import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Feather, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBand } from "@/lib/scoring";

export const Route = createFileRoute("/history")({
  component: HistoryPage,
});

interface HistoryItem {
  id: string;
  promptId: string;
  versionNumber: number;
  wordCount: number;
  gradingMode: string;
  status: string;
  overallBand: number | null;
  cacheHit: boolean;
  createdAt: string;
  task: number;
  topic: string;
  questionType: string;
}

function HistoryPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["submissions", "history", user?.id, page],
    queryFn: () =>
      apiFetch<{
        items: HistoryItem[];
        pagination: { page: number; total: number; totalPages: number };
      }>(`/api/submissions?page=${page}&limit=12`),
    enabled: Boolean(user),
  });

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/submissions/${id}`, { method: "DELETE" });
      toast.success("Đã xóa bài viết khỏi lịch sử.");
      await queryClient.invalidateQueries({ queryKey: ["submissions"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể xóa bài viết.");
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="font-serif text-3xl font-semibold">Lịch sử luyện viết</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Đăng nhập để xem lại các bài viết, điểm số ước lượng và các phiên bản đã chỉnh sửa.
        </p>
        <Button className="mt-5" asChild>
          <Link to="/auth">Đăng nhập ngay</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b hairline pb-5">
        <div>
          <p className="eyebrow">Lịch sử nộp bài</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold">Các bài viết đã thực hành</h1>
        </div>
        <Button asChild size="sm">
          <Link to="/write">
            <Feather className="mr-1.5 h-4 w-4" /> Viết bài mới
          </Link>
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-lg" />
          ))}
        </div>
      ) : isError ? (
        <Card className="bg-paper">
          <CardContent className="p-8 text-center">
            <p className="text-sm text-destructive">Không thể tải lịch sử bài viết.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
              Thử lại
            </Button>
          </CardContent>
        </Card>
      ) : data?.items.length === 0 ? (
        <Card className="bg-paper">
          <CardContent className="p-10 text-center space-y-3">
            <p className="font-serif text-lg font-medium">Bạn chưa có bài nộp nào</p>
            <p className="text-sm text-muted-foreground">
              Hãy chọn một đề bài trong thư viện và bắt đầu bài viết đầu tiên của bạn.
            </p>
            <Button asChild size="sm">
              <Link to="/topics">Chọn đề bài</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {data?.items.map((item) => (
            <Card key={item.id} className="bg-paper hover:border-primary/40 transition-colors">
              <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="font-mono text-[11px]">
                      Task {item.task}
                    </Badge>
                    <Badge variant="outline" className="text-[11px]">
                      v{item.versionNumber} · {item.gradingMode}
                    </Badge>
                    {item.cacheHit && (
                      <Badge className="bg-success/15 text-success border-success/30 text-[10px]">
                        Cache
                      </Badge>
                    )}
                    <Badge
                      variant={item.status === "completed" ? "outline" : "destructive"}
                      className="text-[10px]"
                    >
                      {item.status}
                    </Badge>
                  </div>
                  <h2 className="font-serif text-lg font-semibold">{item.topic}</h2>
                  <p className="text-xs text-muted-foreground font-mono">
                    {item.wordCount} từ · {new Date(item.createdAt).toLocaleString("vi-VN")}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <span className="block text-[10px] uppercase text-muted-foreground">Band</span>
                    <span className="font-mono text-2xl font-semibold text-primary">
                      {formatBand(item.overallBand)}
                    </span>
                  </div>
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/results/$submissionId" params={{ submissionId: item.id }}>
                      Xem kết quả <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Xóa bài viết"
                    onClick={() => void handleDelete(item.id)}
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}

          {data && data.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-3">
              <span className="text-xs font-mono text-muted-foreground">
                Trang {data.pagination.page} / {data.pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Trước
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= data.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
