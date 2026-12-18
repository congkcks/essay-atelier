import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Feather, FileEdit, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBand } from "@/lib/scoring";

export const Route = createFileRoute("/history")({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: typeof search["tab"] === "string" ? search["tab"] : undefined,
  }),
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

interface DraftItem {
  id: string;
  promptId: string;
  wordCount: number;
  durationSeconds: number;
  updatedAt: string;
  task: number;
  topic: string;
  questionType: string;
  promptText: string;
}

function HistoryPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { tab: searchTab } = Route.useSearch();
  const [activeTab, setActiveTab] = useState(searchTab === "drafts" ? "drafts" : "submissions");
  const [page, setPage] = useState(1);

  useEffect(() => {
    setActiveTab(searchTab === "drafts" ? "drafts" : "submissions");
  }, [searchTab]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["submissions", "history", user?.id, page],
    queryFn: () =>
      apiFetch<{
        items: HistoryItem[];
        pagination: { page: number; total: number; totalPages: number };
      }>(`/api/submissions?page=${page}&limit=12`),
    enabled: Boolean(user),
  });

  const { data: draftsData, isLoading: draftsLoading } = useQuery({
    queryKey: ["drafts", "list", user?.id],
    queryFn: () => apiFetch<{ items: DraftItem[] }>("/api/drafts"),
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

  const handleDeleteDraft = async (promptId: string) => {
    try {
      await apiFetch(`/api/drafts/${promptId}`, { method: "DELETE" });
      toast.success("Đã xóa bản nháp.");
      await queryClient.invalidateQueries({ queryKey: ["drafts"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể xóa bản nháp.");
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="font-serif text-3xl font-semibold">Lịch sử luyện viết &amp; Bài đã lưu</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Đăng nhập để xem lại các bài viết đã nộp, bản nháp đồng bộ và điểm số ước lượng.
        </p>
        <Button className="mt-5" asChild>
          <Link to="/auth">Đăng nhập ngay</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b hairline pb-5">
        <div>
          <p className="eyebrow">Quản lý bài viết</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold">
            Lịch sử chấm bài &amp; Bản nháp đã lưu
          </h1>
        </div>
        <Button asChild size="sm">
          <Link to="/write">
            <Feather className="mr-1.5 h-4 w-4" /> Viết bài mới
          </Link>
        </Button>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="submissions">Lịch sử chấm bài</TabsTrigger>
          <TabsTrigger value="drafts">
            Bài viết đã lưu ({draftsData?.items.length ?? 0})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="submissions" className="mt-4">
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
                          {item.task === 0 ? "General" : `Task ${item.task}`}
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
                        <span className="block text-[10px] uppercase text-muted-foreground">
                          Band
                        </span>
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
        </TabsContent>

        <TabsContent value="drafts" className="mt-4">
          {draftsLoading ? (
            <Skeleton className="h-32 w-full rounded-lg" />
          ) : !draftsData?.items.length ? (
            <Card className="bg-paper">
              <CardContent className="p-10 text-center space-y-2 text-sm text-muted-foreground">
                <p>Chưa có bản nháp nào được đồng bộ lên tài khoản.</p>
                <Button asChild size="sm" variant="outline">
                  <Link to="/write">Bắt đầu viết bài mới</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {draftsData.items.map((d) => (
                <Card key={d.id} className="bg-paper">
                  <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className="font-mono text-[11px]">
                          <FileEdit className="mr-1 h-3 w-3" /> Nháp ·{" "}
                          {d.task === 0 ? "General" : `Task ${d.task}`}
                        </Badge>
                        <span className="text-xs font-mono text-muted-foreground">
                          {d.wordCount} từ · Cập nhật{" "}
                          {new Date(d.updatedAt).toLocaleString("vi-VN")}
                        </span>
                      </div>
                      <h2 className="font-serif text-base font-semibold">{d.topic}</h2>
                      <p className="text-xs text-muted-foreground line-clamp-2">{d.promptText}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button size="sm" asChild>
                        <Link to="/write" search={{ promptId: d.promptId }}>
                          Viết tiếp <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                        </Link>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleDeleteDraft(d.promptId)}
                        aria-label="Xóa bản nháp"
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
