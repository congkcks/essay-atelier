import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  Loader2,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Undo2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { TaskFigure } from "@/components/TaskFigure";
import {
  ApiError,
  apiFetch,
  ERROR_CODE_META,
  type LocalAnalysisResult,
  type WritingPromptItem,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { countWords, formatClock } from "@/lib/scoring";

export const Route = createFileRoute("/write")({
  validateSearch: (search: Record<string, unknown>) => ({
    promptId: typeof search["promptId"] === "string" ? search["promptId"] : undefined,
    fromSubmission:
      typeof search["fromSubmission"] === "string" ? search["fromSubmission"] : undefined,
  }),
  component: WritePage,
});

const STORAGE_PREFIX = "margin_draft_v1_";

function WritePage() {
  const { promptId: searchPromptId, fromSubmission } = Route.useSearch();
  const navigate = useNavigate();
  const { user } = useAuth();

  // Fetch default prompt list if promptId is not provided in URL
  const { data: fallbackList } = useQuery({
    queryKey: ["topics", "first"],
    queryFn: () => apiFetch<{ items: WritingPromptItem[] }>("/api/topics?limit=6"),
    enabled: !searchPromptId,
    staleTime: 120_000,
  });

  const activePromptId = searchPromptId || fallbackList?.items?.[0]?.id || "";

  const { data: promptData, isLoading: promptLoading } = useQuery({
    queryKey: ["topics", "detail", activePromptId, user?.id ?? "anon"],
    queryFn: () =>
      apiFetch<
        WritingPromptItem & {
          draft?: {
            content: string;
            wordCount: number;
            durationSeconds: number;
            updatedAt: string;
          } | null;
        }
      >(`/api/topics/${activePromptId}`),
    enabled: Boolean(activePromptId),
  });

  // If revising from an existing submission
  const { data: parentSubData } = useQuery({
    queryKey: ["submissions", "parent", fromSubmission],
    queryFn: () =>
      apiFetch<{ submission: { id: string; content: string; durationSeconds: number } }>(
        `/api/submissions/${fromSubmission}`,
      ),
    enabled: Boolean(fromSubmission && user),
  });

  const [content, setContent] = useState("");
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(null);
  const [mode, setMode] = useState<"fast" | "deep">("fast");

  const [localResult, setLocalResult] = useState<LocalAnalysisResult | null>(null);
  const [localLoading, setLocalLoading] = useState(false);

  const [sampleEssay, setSampleEssay] = useState<{
    essay: string;
    source: string;
    criterionMean: number | null;
  } | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobStatusText, setJobStatusText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const initializedPromptRef = useRef<string | null>(null);
  const dbSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore draft (fromSubmission > DB draft > localStorage)
  useEffect(() => {
    if (!activePromptId || !promptData) return;
    const key = `${activePromptId}|${fromSubmission ?? ""}`;
    if (initializedPromptRef.current === key) return;
    initializedPromptRef.current = key;

    if (parentSubData?.submission) {
      setContent(parentSubData.submission.content);
      setElapsedSeconds(parentSubData.submission.durationSeconds);
      setLastSavedLabel("Khôi phục từ bài nộp trước");
      return;
    }

    const localRaw = localStorage.getItem(`${STORAGE_PREFIX}${activePromptId}`);
    let localDraft: { content: string; elapsedSeconds: number; savedAt: number } | null = null;
    if (localRaw) {
      try {
        localDraft = JSON.parse(localRaw);
      } catch {
        localDraft = null;
      }
    }

    const dbDraft = promptData.draft;
    if (dbDraft && dbDraft.content.trim()) {
      const dbTime = new Date(dbDraft.updatedAt).getTime();
      if (localDraft && localDraft.savedAt > dbTime && localDraft.content.trim()) {
        setContent(localDraft.content);
        setElapsedSeconds(localDraft.elapsedSeconds);
        setLastSavedLabel("Đã khôi phục bản nháp local mới nhất");
      } else {
        setContent(dbDraft.content);
        setElapsedSeconds(dbDraft.durationSeconds);
        setLastSavedLabel("Đã khôi phục bản nháp từ tài khoản");
      }
    } else if (localDraft?.content) {
      setContent(localDraft.content);
      setElapsedSeconds(localDraft.elapsedSeconds || 0);
      setLastSavedLabel("Đã khôi phục bản nháp local");
    }
  }, [activePromptId, promptData, parentSubData, fromSubmission]);

  // Restore active grading job on page reload (Branch 3 requirement)
  useEffect(() => {
    if (!user || !activePromptId) return;
    apiFetch<{ items: Array<{ id: string; status: string }> }>(
      `/api/jobs/active?promptId=${encodeURIComponent(activePromptId)}`,
    )
      .then((res) => {
        const job = res.items?.[0];
        if (job) {
          setActiveJobId(job.id);
          setJobStatusText("Đang khôi phục tiến trình chấm bài...");
        }
      })
      .catch(() => {});
  }, [user, activePromptId]);

  // Progressive polling when activeJobId is set
  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    let delay = 1200;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      try {
        const res = await apiFetch<{
          job: { id: string; status: string; submissionId: string; errorMessage?: string | null };
        }>(`/api/jobs/${activeJobId}`);
        if (cancelled) return;

        const st = res.job.status;
        if (st === "completed") {
          setActiveJobId(null);
          setJobStatusText(null);
          toast.success("Chấm bài hoàn tất!");
          void navigate({
            to: "/results/$submissionId",
            params: { submissionId: res.job.submissionId },
          });
          return;
        }
        if (st === "failed" || st === "uncertain" || st === "cancelled") {
          setActiveJobId(null);
          setJobStatusText(null);
          setSubmitError(
            res.job.errorMessage || "Quá trình chấm bài gặp sự cố. Bạn có thể thử lại.",
          );
          return;
        }

        setJobStatusText(
          st === "processing" ? "AI đang phân tích bài viết..." : "Đang xếp hàng xử lý...",
        );
        delay = Math.min(4000, Math.round(delay * 1.35));
        timer = setTimeout(poll, delay);
      } catch {
        if (!cancelled) {
          timer = setTimeout(poll, 3000);
        }
      }
    };

    timer = setTimeout(poll, 900);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeJobId, navigate]);

  // Timer tick
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  // Warn user before leaving with unsaved changes
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // Local immediate save + debounced DB sync
  const persistDraft = useCallback(
    (nextText: string, nextSecs: number) => {
      if (!activePromptId) return;
      localStorage.setItem(
        `${STORAGE_PREFIX}${activePromptId}`,
        JSON.stringify({ content: nextText, elapsedSeconds: nextSecs, savedAt: Date.now() }),
      );
      setLastSavedLabel("Đã lưu local");

      if (user) {
        if (dbSyncTimerRef.current) clearTimeout(dbSyncTimerRef.current);
        dbSyncTimerRef.current = setTimeout(() => {
          apiFetch(`/api/drafts/${activePromptId}`, {
            method: "PUT",
            body: JSON.stringify({
              content: nextText,
              wordCount: countWords(nextText),
              durationSeconds: nextSecs,
            }),
          })
            .then(() => {
              setIsDirty(false);
              setLastSavedLabel("Đã đồng bộ tài khoản");
            })
            .catch(() => {});
        }, 2000);
      } else {
        setIsDirty(false);
      }
    },
    [activePromptId, user],
  );

  const handleTextChange = (next: string) => {
    setUndoStack((prev) => [...prev.slice(-30), content]);
    setRedoStack([]);
    setContent(next);
    setIsDirty(true);
    setSubmitError(null);
    if (!timerRunning && next.length > content.length) {
      setTimerRunning(true);
    }
    persistDraft(next, elapsedSeconds);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1]!;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, content]);
    setContent(prev);
    persistDraft(prev, elapsedSeconds);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1]!;
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, content]);
    setContent(next);
    persistDraft(next, elapsedSeconds);
  };

  const handleLocalCheck = async () => {
    if (!content.trim()) {
      toast.error("Hãy viết nội dung trước khi kiểm tra.");
      return;
    }
    setLocalLoading(true);
    try {
      const res = await apiFetch<LocalAnalysisResult>("/api/writing/analyze-local", {
        method: "POST",
        body: JSON.stringify({ content }),
      });
      setLocalResult(res);
      toast.success(`Kiểm tra cục bộ xong: ${res.issues.length} gợi ý (0 token AI)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể phân tích cục bộ.");
    } finally {
      setLocalLoading(false);
    }
  };

  const handleLoadSample = async () => {
    if (!activePromptId) return;
    setSampleLoading(true);
    try {
      // First check dataset samples (0 AI calls, works even without login)
      const ds = await apiFetch<{
        items: Array<{ essay: string; scores: { mean: number | null } }>;
      }>(`/api/topics/${activePromptId}/samples`);
      if (ds.items.length > 0) {
        setSampleEssay({
          essay: ds.items[0]!.essay,
          source: "dataset",
          criterionMean: ds.items[0]!.scores.mean,
        });
        return;
      }
      if (!user) {
        toast.info("Đăng nhập để yêu cầu AI tạo bài mẫu cho đề chưa có sẵn trong dataset.");
        return;
      }
      const res = await apiFetch<{
        source: string;
        sample: { essay: string; criterionMean: number | null };
      }>("/api/grading/sample-essay", {
        method: "POST",
        body: JSON.stringify({ promptId: activePromptId, targetBand: user.targetBand || 7.5 }),
      });
      setSampleEssay({
        essay: res.sample.essay,
        source: res.source,
        criterionMean: res.sample.criterionMean,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tải bài mẫu.");
    } finally {
      setSampleLoading(false);
    }
  };

  const handleSubmit = async (submitMode: "local" | "fast" | "deep") => {
    if (!user) {
      toast.info("Vui lòng đăng nhập để lưu bài và nhận chấm điểm AI.");
      void navigate({ to: "/auth" });
      return;
    }
    if (!activePromptId || isSubmitting || activeJobId) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const res = await apiFetch<{
        mode: string;
        cacheHit: boolean;
        deduplicated: boolean;
        jobId?: string;
        submissionId?: string;
        submission?: { id: string };
        localAnalysis: LocalAnalysisResult;
      }>("/api/grading/submit", {
        method: "POST",
        body: JSON.stringify({
          promptId: activePromptId,
          content,
          mode: submitMode,
          durationSeconds: elapsedSeconds,
          parentSubmissionId: fromSubmission,
        }),
      });

      setLocalResult(res.localAnalysis);
      setIsDirty(false);

      if (res.submission && (res.cacheHit || submitMode === "local")) {
        toast.success(
          res.cacheHit
            ? "Trùng bài đã chấm — trả kết quả từ cache (0 token AI)!"
            : "Đã lưu kết quả phân tích cục bộ!",
        );
        void navigate({
          to: "/results/$submissionId",
          params: { submissionId: res.submission.id },
        });
        return;
      }

      if (res.jobId) {
        setActiveJobId(res.jobId);
        setJobStatusText(
          res.deduplicated
            ? "Bài viết này đang được xử lý (đã chống trùng lặp)..."
            : "Đã gửi bài vào hàng đợi chấm AI...",
        );
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Không thể nộp bài. Vui lòng thử lại.";
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const words = countWords(content);
  const minWords = promptData?.minWords ?? 250;
  const targetSecs = (promptData?.timeLimitMinutes ?? 40) * 60;
  const remainingSecs = targetSecs - elapsedSeconds;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {/* Top Workspace Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-4">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" asChild>
            <Link to="/topics">Đổi đề bài</Link>
          </Button>
          {promptData && (
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="font-mono">
                Task {promptData.task}
              </Badge>
              <span className="font-serif text-base font-semibold hidden sm:inline">
                {promptData.topic}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-md border bg-paper px-3 py-1 font-mono text-xs">
            <Clock className="h-3.5 w-3.5 text-muted-foreground" />
            <span className={remainingSecs < 0 ? "text-destructive font-semibold" : ""}>
              {formatClock(remainingSecs)}
            </span>
            <button
              type="button"
              onClick={() => setTimerRunning((v) => !v)}
              className="ml-1 text-primary hover:opacity-80"
              title={timerRunning ? "Tạm dừng đồng hồ" : "Chạy đồng hồ"}
            >
              {timerRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setElapsedSeconds(0);
              }}
              className="text-muted-foreground hover:text-foreground"
              title="Đặt lại đồng hồ"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="rounded-md border bg-paper px-3 py-1 font-mono text-xs">
            <span className={words >= minWords ? "text-success font-semibold" : "text-foreground"}>
              {words}
            </span>
            <span className="text-muted-foreground"> / {minWords}+ từ</span>
          </div>

          {lastSavedLabel && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Save className="h-3 w-3" /> {lastSavedLabel}
            </span>
          )}
        </div>
      </div>

      {/* Main Split Atelier */}
      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        {/* Left: Prompt + Chart + Local Check + Sample */}
        <div className="lg:col-span-5 space-y-4">
          {promptLoading ? (
            <Skeleton className="h-64 w-full rounded-lg" />
          ) : promptData ? (
            <Card className="bg-paper">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="eyebrow">
                    {promptData.examModule} · {promptData.questionType}
                  </span>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {promptData.cefrLevel}
                  </Badge>
                </div>
                <CardTitle className="font-serif text-xl">{promptData.topic}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <p className="leading-relaxed text-foreground">{promptData.prompt}</p>

                {promptData.bulletPoints && promptData.bulletPoints.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                    {promptData.bulletPoints.map((bp, i) => (
                      <li key={i}>{bp}</li>
                    ))}
                  </ul>
                )}

                {promptData.figure && (
                  <TaskFigure figure={promptData.figure} topic={promptData.topic} />
                )}

                {promptData.hintVi && (
                  <div className="rounded-md border border-primary/20 bg-primary/5 p-3 text-xs leading-relaxed">
                    <span className="font-semibold text-primary">Gợi ý: </span>
                    {promptData.hintVi}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-2 border-t hairline">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-xs"
                    disabled={sampleLoading}
                    onClick={() => void handleLoadSample()}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    {sampleLoading ? "Đang tải..." : "Xem bài mẫu tham khảo"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="bg-paper">
              <CardContent className="p-6 text-sm text-muted-foreground">
                Chưa có đề bài khả dụng. Hãy chọn đề bài từ thư viện hoặc kiểm tra kết nối dữ liệu.
              </CardContent>
            </Card>
          )}

          {sampleEssay && (
            <Card className="bg-paper">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-semibold">
                    Bài mẫu ({sampleEssay.source === "dataset" ? "Từ dataset" : "AI / Cache"})
                  </CardTitle>
                  {sampleEssay.criterionMean && (
                    <Badge variant="secondary" className="font-mono text-xs">
                      Mean: {sampleEssay.criterionMean}
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <p className="max-h-60 overflow-y-auto whitespace-pre-wrap font-serif text-sm leading-relaxed text-muted-foreground">
                  {sampleEssay.essay}
                </p>
              </CardContent>
            </Card>
          )}

          {/* Local Analysis Panel */}
          {localResult && (
            <Card className="bg-paper">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-semibold">
                    Phân tích cục bộ (0 token AI)
                  </CardTitle>
                  <Badge variant="outline" className="font-mono text-xs">
                    {localResult.issues.length} gợi ý
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2 text-center font-mono">
                  <div className="rounded border bg-background p-2">
                    <span className="block text-[10px] text-muted-foreground">Số câu</span>
                    <span className="font-semibold">{localResult.sentenceCount}</span>
                  </div>
                  <div className="rounded border bg-background p-2">
                    <span className="block text-[10px] text-muted-foreground">TB từ/câu</span>
                    <span className="font-semibold">{localResult.avgSentenceLength}</span>
                  </div>
                  <div className="rounded border bg-background p-2">
                    <span className="block text-[10px] text-muted-foreground">Đa dạng từ</span>
                    <span className="font-semibold">{localResult.lexicalDiversity}</span>
                  </div>
                </div>

                {localResult.repeatedWords.length > 0 && (
                  <div>
                    <span className="font-semibold text-foreground">Từ lặp nhiều: </span>
                    <span className="text-muted-foreground">
                      {localResult.repeatedWords.map((r) => `${r.word} (${r.count})`).join(", ")}
                    </span>
                  </div>
                )}

                {localResult.issues.length > 0 ? (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {localResult.issues.map((iss) => (
                      <div key={iss.id} className="rounded border bg-background p-2.5 space-y-1">
                        <div className="flex items-center justify-between">
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${ERROR_CODE_META[iss.code].badgeClass}`}
                          >
                            {ERROR_CODE_META[iss.code].label}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground">{iss.source}</span>
                        </div>
                        <p className="font-mono">
                          <span className="line-through text-destructive">{iss.original}</span> →{" "}
                          <span className="font-semibold text-success">{iss.correction}</span>
                        </p>
                        <p className="text-muted-foreground">{iss.explanationVi}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="flex items-center gap-1.5 text-success">
                    <CheckCircle2 className="h-4 w-4" /> Không phát hiện lỗi quy tắc cơ bản.
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: Lined Paper Editor & Actions */}
        <div className="lg:col-span-7 flex flex-col">
          <div className="flex-1 rounded-xl border bg-paper p-4 sm:p-6 paper-shadow flex flex-col">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b hairline pb-3">
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  title="Hoàn tác"
                >
                  <Undo2 className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  title="Làm lại"
                >
                  <Redo2 className="h-4 w-4" />
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-xs text-muted-foreground" htmlFor="grading-mode-select">
                  Chế độ AI:
                </label>
                <select
                  id="grading-mode-select"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as "fast" | "deep")}
                  disabled={Boolean(activeJobId || isSubmitting)}
                  className="h-8 rounded-md border bg-background px-2.5 text-xs font-medium"
                >
                  <option value="fast">Chấm nhanh (Mặc định · Tiết kiệm token)</option>
                  <option value="deep">Phân tích chuyên sâu (Theo yêu cầu)</option>
                </select>
              </div>
            </div>

            <textarea
              aria-label="Khung soạn thảo bài viết tiếng Anh"
              value={content}
              onChange={(e) => handleTextChange(e.target.value)}
              placeholder="Bắt đầu viết bài luận tiếng Anh của bạn tại đây... (Hệ thống tự động lưu bản nháp và không gọi AI khi bạn đang gõ)"
              spellCheck={false}
              className="min-h-[420px] flex-1 w-full resize-y bg-transparent font-serif text-[17px] editor-lines text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
            />

            {submitError && (
              <div className="mt-3 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {activeJobId && jobStatusText && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-primary/30 bg-primary/5 p-3 text-xs">
                <div className="flex items-center gap-2 text-primary font-medium">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{jobStatusText}</span>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  Nút chấm đang khóa để chống gửi trùng
                </span>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t hairline pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={localLoading || !content.trim()}
                  onClick={() => void handleLocalCheck()}
                  className="gap-1.5"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  {localLoading ? "Đang kiểm tra..." : "Kiểm tra nhanh (Miễn phí)"}
                </Button>

                {user && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isSubmitting || Boolean(activeJobId) || !content.trim()}
                    onClick={() => void handleSubmit("local")}
                  >
                    Lưu không dùng AI
                  </Button>
                )}
              </div>

              <Button
                type="button"
                size="lg"
                disabled={isSubmitting || Boolean(activeJobId) || !activePromptId}
                onClick={() => void handleSubmit(mode)}
                className="gap-2"
              >
                {isSubmitting || activeJobId ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang chấm bài...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    {mode === "deep" ? "Chấm chuyên sâu AI" : "Chấm bài AI"}
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
