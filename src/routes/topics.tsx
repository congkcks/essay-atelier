import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BookOpenCheck, CheckCircle2, Clock, FileEdit, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TaskFigure } from "@/components/TaskFigure";
import { apiFetch, type WritingPromptItem } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBand } from "@/lib/scoring";

export const Route = createFileRoute("/topics")({
  component: TopicsPage,
});

function TopicsPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [task, setTask] = useState<string>("");
  const [examModule, setExamModule] = useState<string>("");
  const [cefrLevel, setCefrLevel] = useState<string>("");
  const [questionType, setQuestionType] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [page, setPage] = useState(1);
  const [previewPrompt, setPreviewPrompt] = useState<WritingPromptItem | null>(null);

  const queryParams = new URLSearchParams();
  if (search.trim()) queryParams.set("search", search.trim());
  if (task) queryParams.set("task", task);
  if (examModule) queryParams.set("examModule", examModule);
  if (cefrLevel) queryParams.set("cefrLevel", cefrLevel);
  if (questionType) queryParams.set("questionType", questionType);
  if (status && user) queryParams.set("status", status);
  queryParams.set("page", String(page));
  queryParams.set("limit", "12");

  const { data: metaData } = useQuery({
    queryKey: ["topics", "meta"],
    queryFn: () =>
      apiFetch<{
        counts: { total: number; task1Count: number; task2Count: number };
        topics: string[];
        questionTypes: Array<{ questionType: string; task: number }>;
        cefrLevels: string[];
      }>("/api/topics/meta"),
    staleTime: 300_000,
  });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["topics", "list", queryParams.toString(), user?.id ?? "anon"],
    queryFn: () =>
      apiFetch<{
        items: WritingPromptItem[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/api/topics?${queryParams.toString()}`),
    staleTime: 30_000,
  });

  const { data: samplesData, isLoading: samplesLoading } = useQuery({
    queryKey: ["topics", "samples", previewPrompt?.id],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          essay: string;
          wordCount: number;
          scores: {
            tr: number | null;
            cc: number | null;
            lr: number | null;
            gra: number | null;
            mean: number | null;
          };
          referenceCandidate: boolean;
          scoreOrigin: string;
          humanVerified: boolean;
          license: string;
        }>;
      }>(`/api/topics/${previewPrompt!.id}/samples`),
    enabled: Boolean(previewPrompt),
  });

  const resetFilters = () => {
    setSearch("");
    setTask("");
    setExamModule("");
    setCefrLevel("");
    setQuestionType("");
    setStatus("");
    setPage(1);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b hairline pb-6">
        <div>
          <p className="eyebrow">Thư viện đề bài</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold tracking-tight">
            Kho đề luyện viết Task 1 &amp; Task 2
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Toàn bộ đề bài được lưu trữ trong PostgreSQL — tải tức thì, không tiêu tốn token AI.
          </p>
        </div>
        {metaData && (
          <div className="flex items-center gap-2 text-xs font-mono">
            <Badge variant="secondary">Tổng: {metaData.counts.total}</Badge>
            <Badge variant="outline">Task 1: {metaData.counts.task1Count}</Badge>
            <Badge variant="outline">Task 2: {metaData.counts.task2Count}</Badge>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="mt-6 grid gap-3 rounded-lg border bg-paper p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm theo chủ đề hoặc nội dung đề..."
            className="pl-9 bg-background"
          />
        </div>

        <select
          aria-label="Lọc theo Task"
          value={task}
          onChange={(e) => {
            setTask(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border bg-background px-3 text-sm"
        >
          <option value="">Tất cả Task</option>
          <option value="1">Task 1</option>
          <option value="2">Task 2</option>
        </select>

        <select
          aria-label="Lọc theo phân hệ"
          value={examModule}
          onChange={(e) => {
            setExamModule(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border bg-background px-3 text-sm"
        >
          <option value="">Tất cả phân hệ</option>
          <option value="academic">Academic</option>
          <option value="general">General Training</option>
          <option value="academic_or_general">Academic / General</option>
        </select>

        <select
          aria-label="Lọc theo trình độ"
          value={cefrLevel}
          onChange={(e) => {
            setCefrLevel(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border bg-background px-3 text-sm"
        >
          <option value="">Mọi trình độ</option>
          {(metaData?.cefrLevels ?? ["B1", "B2", "C1"]).map((lvl) => (
            <option key={lvl} value={lvl}>
              CEFR {lvl}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc theo dạng bài"
          value={questionType}
          onChange={(e) => {
            setQuestionType(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border bg-background px-3 text-sm"
        >
          <option value="">Mọi dạng bài</option>
          {(metaData?.questionTypes ?? []).map((qt) => (
            <option key={`${qt.task}-${qt.questionType}`} value={qt.questionType}>
              Task {qt.task}: {qt.questionType}
            </option>
          ))}
        </select>
      </div>

      {user && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Trạng thái:</span>
          {[
            { val: "", label: "Tất cả" },
            { val: "unattempted", label: "Chưa viết" },
            { val: "in_progress", label: "Đang viết dở" },
            { val: "completed", label: "Đã hoàn thành" },
          ].map((opt) => (
            <Button
              key={opt.val || "all"}
              variant={status === opt.val ? "default" : "outline"}
              size="sm"
              className="h-7 text-xs"
              onClick={() => {
                setStatus(opt.val);
                setPage(1);
              }}
            >
              {opt.label}
            </Button>
          ))}
          {(search || task || examModule || cefrLevel || questionType || status) && (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={resetFilters}>
              Xóa bộ lọc
            </Button>
          )}
        </div>
      )}

      {/* Results */}
      {isLoading ? (
        <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-52 w-full rounded-lg" />
          ))}
        </div>
      ) : isError ? (
        <Card className="mt-8 bg-paper">
          <CardContent className="p-8 text-center">
            <p className="text-sm text-destructive">Không thể tải thư viện đề bài.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
              Thử lại
            </Button>
          </CardContent>
        </Card>
      ) : data?.items.length === 0 ? (
        <Card className="mt-8 bg-paper">
          <CardContent className="p-10 text-center">
            <p className="font-serif text-lg font-medium">Không có đề bài phù hợp</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Hãy thử thay đổi từ khóa tìm kiếm hoặc xóa bớt bộ lọc.
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={resetFilters}>
              Đặt lại bộ lọc
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data?.items.map((item) => (
              <Card
                key={item.id}
                className="flex flex-col justify-between bg-paper transition-colors hover:border-primary/40"
              >
                <CardContent className="flex h-full flex-col justify-between p-5 gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        Task {item.task}
                      </Badge>
                      <Badge variant="outline" className="text-[11px]">
                        {item.questionType}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {item.cefrLevel}
                      </Badge>
                      {item.userProgress?.completedCount ? (
                        <Badge className="ml-auto bg-success/15 text-success border-success/30 text-[11px]">
                          <CheckCircle2 className="mr-1 h-3 w-3" />
                          Band {formatBand(item.userProgress.bestBand)}
                        </Badge>
                      ) : item.userProgress?.hasDraft ? (
                        <Badge variant="secondary" className="ml-auto text-[11px]">
                          <FileEdit className="mr-1 h-3 w-3" />
                          Nháp {item.userProgress.draftWords} từ
                        </Badge>
                      ) : null}
                    </div>

                    <h2 className="mt-3 font-serif text-lg font-semibold leading-snug">
                      {item.topic}
                    </h2>
                    <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                      {item.prompt}
                    </p>
                  </div>

                  <div className="space-y-3 border-t hairline pt-3">
                    <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {item.timeLimitMinutes} phút · ≥{item.minWords} từ
                      </span>
                      {(item.sampleCount ?? 0) > 0 && (
                        <span className="flex items-center gap-1 text-primary">
                          <BookOpenCheck className="h-3.5 w-3.5" />
                          {item.sampleCount} bài mẫu
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <Button size="sm" className="flex-1 gap-1.5" asChild>
                        <Link to="/write" search={{ promptId: item.id }}>
                          Viết bài <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setPreviewPrompt(item)}>
                        Chi tiết
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {data && data.pagination.totalPages > 1 && (
            <div className="mt-8 flex items-center justify-between">
              <p className="text-xs text-muted-foreground font-mono">
                Trang {data.pagination.page} / {data.pagination.totalPages} ({data.pagination.total}{" "}
                đề)
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Trang trước
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= data.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Trang sau
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Prompt Preview & Dataset Sample Dialog */}
      <Dialog open={Boolean(previewPrompt)} onOpenChange={(o) => !o && setPreviewPrompt(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto bg-paper">
          {previewPrompt && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">Task {previewPrompt.task}</Badge>
                  <Badge variant="outline">{previewPrompt.questionType}</Badge>
                  <Badge variant="outline">{previewPrompt.cefrLevel}</Badge>
                </div>
                <DialogTitle className="mt-2 font-serif text-2xl">
                  {previewPrompt.topic}
                </DialogTitle>
                <DialogDescription className="text-xs font-mono">
                  Thời gian gợi ý: {previewPrompt.timeLimitMinutes} phút · Tối thiểu{" "}
                  {previewPrompt.minWords} từ · Nguồn: {previewPrompt.sourceId}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-sm">
                <div className="rounded-lg border bg-background p-4 leading-relaxed">
                  {previewPrompt.prompt}
                </div>

                {previewPrompt.bulletPoints && previewPrompt.bulletPoints.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                    {previewPrompt.bulletPoints.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}

                {previewPrompt.figure && (
                  <TaskFigure figure={previewPrompt.figure} topic={previewPrompt.topic} />
                )}

                {previewPrompt.hintVi && (
                  <div className="rounded-md border border-primary/20 bg-primary/5 p-3 text-xs">
                    <span className="font-semibold text-primary">Gợi ý viết bài: </span>
                    {previewPrompt.hintVi}
                  </div>
                )}

                <div className="border-t hairline pt-4">
                  <p className="eyebrow mb-2">Bài viết tham khảo từ Dataset (0 token AI)</p>
                  {samplesLoading ? (
                    <Skeleton className="h-24 w-full" />
                  ) : samplesData?.items && samplesData.items.length > 0 ? (
                    <div className="space-y-3">
                      {samplesData.items.slice(0, 2).map((s) => (
                        <div
                          key={s.id}
                          className="rounded-lg border bg-background p-4 text-xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                            <span className="font-semibold">
                              Mean: {s.scores.mean ?? "—"} · {s.wordCount} từ
                            </span>
                            <span className="text-muted-foreground">
                              {s.referenceCandidate ? "Bài mẫu tham khảo" : "Bài minh họa"} ·{" "}
                              {s.scoreOrigin} (chưa kiểm duyệt thủ công)
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-foreground">
                            {s.essay}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Đề bài này chưa có bài mẫu sẵn trong dataset. Bạn có thể yêu cầu AI tạo bài
                      mẫu trong phòng viết bài.
                    </p>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setPreviewPrompt(null)}>
                    Đóng
                  </Button>
                  <Button asChild>
                    <Link to="/write" search={{ promptId: previewPrompt.id }}>
                      Bắt đầu viết bài này
                    </Link>
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
