import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  Feather,
  HelpCircle,
  Loader2,
  RefreshCw,
  Sparkles,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AnnotatedEssay, type HighlightSpan } from "@/components/AnnotatedEssay";
import {
  apiFetch,
  ERROR_CODE_META,
  type SubmissionRecord,
  type WritingPromptItem,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { firstCriterionName, formatBand, type TaskType } from "@/lib/scoring";

export const Route = createFileRoute("/results/$submissionId")({
  component: ResultsPage,
});

function ResultsPage() {
  const { submissionId } = Route.useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [selectedSpanId, setSelectedSpanId] = useState<string | null>(null);
  const [explainText, setExplainText] = useState<string | null>(null);
  const [explainSource, setExplainSource] = useState<string | null>(null);
  const [explainLoading, setExplainLoading] = useState(false);

  const [editingMode, setEditingMode] = useState(false);
  const [revisedText, setRevisedText] = useState("");
  const [regradeLoading, setRegradeLoading] = useState(false);
  const [revisionCheckMsg, setRevisionCheckMsg] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["submission", submissionId],
    queryFn: () =>
      apiFetch<{
        submission: SubmissionRecord;
        prompt: WritingPromptItem | null;
        revisions: Array<{
          id: string;
          versionNumber: number;
          overallBand: number | null;
          gradingMode: string;
          createdAt: string;
        }>;
      }>(`/api/submissions/${submissionId}`),
    enabled: Boolean(user),
  });

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p className="text-muted-foreground">Vui lòng đăng nhập để xem kết quả bài viết.</p>
        <Button className="mt-4" asChild>
          <Link to="/auth">Đăng nhập</Link>
        </Button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-6">
        <Skeleton className="h-28 w-full rounded-xl" />
        <div className="grid gap-6 lg:grid-cols-12">
          <Skeleton className="h-96 lg:col-span-7 rounded-xl" />
          <Skeleton className="h-96 lg:col-span-5 rounded-xl" />
        </div>
      </div>
    );
  }

  if (isError || !data?.submission) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p className="text-destructive">Không thể tải kết quả bài nộp.</p>
        <Button variant="outline" className="mt-4" onClick={() => void refetch()}>
          Thử lại
        </Button>
      </div>
    );
  }

  const sub = data.submission;
  const prompt = data.prompt;
  const ai = sub.aiFeedback;
  const localIssues = sub.localAnalysis?.issues ?? [];

  // Combine verified AI errors first, then non-overlapping local issues
  const allHighlights: Array<
    HighlightSpan & { explanation: string; origin: "ai" | "local"; categoryLabel: string }
  > = [
    ...(ai?.errors ?? []).map((e) => ({
      id: e.id,
      code: e.code,
      original: e.original,
      correction: e.correction,
      start: e.start,
      end: e.end,
      explanation: e.note,
      origin: "ai" as const,
      categoryLabel: ERROR_CODE_META[e.code].label,
    })),
    ...localIssues.map((l) => ({
      id: l.id,
      code: l.code,
      original: l.original,
      correction: l.correction,
      start: l.start,
      end: l.end,
      explanation: l.explanationVi,
      origin: "local" as const,
      categoryLabel: `${ERROR_CODE_META[l.code].label} · ${l.source}`,
    })),
  ];

  const activeError =
    allHighlights.find((h) => h.id === selectedSpanId) ?? allHighlights[0] ?? null;

  const extractSentenceContext = (text: string, quote: string) => {
    const idx = text.toLowerCase().indexOf(quote.toLowerCase());
    if (idx === -1) return text.slice(0, 300);
    const start = Math.max(0, text.lastIndexOf(".", idx) + 1);
    const nextDot = text.indexOf(".", idx + quote.length);
    const end = nextDot === -1 ? Math.min(text.length, idx + 220) : nextDot + 1;
    return text.slice(start, end).trim();
  };

  const handleSelectSpan = (id: string) => {
    setSelectedSpanId(id);
    setExplainText(null);
    setExplainSource(null);
  };

  const handleExplainMore = async () => {
    if (!activeError) return;
    setExplainLoading(true);
    try {
      const sentenceContext = extractSentenceContext(sub.content, activeError.original);
      const res = await apiFetch<{
        source: string;
        explanationVi: string;
      }>("/api/grading/explain-error", {
        method: "POST",
        body: JSON.stringify({
          code: activeError.code,
          original: activeError.original,
          correction: activeError.correction,
          sentenceContext,
          existingNote: activeError.explanation,
        }),
      });
      setExplainText(res.explanationVi);
      setExplainSource(res.source);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tải giải thích.");
    } finally {
      setExplainLoading(false);
    }
  };

  const handleApplyFix = () => {
    if (!activeError) return;
    const baseText = editingMode ? revisedText : sub.content;
    let updated = baseText;
    if (
      activeError.start !== null &&
      activeError.end !== null &&
      !editingMode &&
      baseText.slice(activeError.start, activeError.end) === activeError.original
    ) {
      updated =
        baseText.slice(0, activeError.start) +
        activeError.correction +
        baseText.slice(activeError.end);
    } else {
      updated = baseText.replace(activeError.original, activeError.correction);
    }
    setRevisedText(updated);
    setEditingMode(true);
    toast.success("Đã áp dụng gợi ý sửa vào bản nháp chỉnh sửa.");
  };

  const handleCheckRevision = async () => {
    if (!revisedText.trim()) return;
    try {
      const res = await apiFetch<{ message: string; unchanged: boolean }>(
        "/api/grading/verify-revision",
        {
          method: "POST",
          body: JSON.stringify({
            parentSubmissionId: sub.id,
            newContent: revisedText,
            errorOriginal: activeError?.original,
            suggestedCorrection: activeError?.correction,
          }),
        },
      );
      setRevisionCheckMsg(res.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể kiểm tra bản sửa.");
    }
  };

  const handleFullRegrade = async () => {
    const contentToGrade = editingMode ? revisedText : sub.content;
    setRegradeLoading(true);
    try {
      const res = await apiFetch<{
        cacheHit: boolean;
        jobId?: string;
        submission?: { id: string };
      }>("/api/grading/submit", {
        method: "POST",
        body: JSON.stringify({
          promptId: sub.promptId,
          content: contentToGrade,
          mode: "fast",
          parentSubmissionId: sub.id,
        }),
      });
      if (res.submission) {
        toast.success(
          res.cacheHit
            ? "Nội dung trùng với bài đã chấm — trả kết quả từ cache!"
            : "Đã tạo bản chấm mới!",
        );
        void navigate({
          to: "/results/$submissionId",
          params: { submissionId: res.submission.id },
        });
      } else if (res.jobId) {
        toast.info("Đang chấm lại toàn bài...");
        void navigate({
          to: "/write",
          search: { promptId: sub.promptId, fromSubmission: sub.id },
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể chấm lại.");
    } finally {
      setRegradeLoading(false);
    }
  };

  const taskType: TaskType = prompt?.task === 1 ? "task1" : "task2";

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      {/* Header Summary */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b hairline pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="font-mono">
              Phiên bản #{sub.versionNumber}
            </Badge>
            <Badge variant="outline" className="font-mono">
              Chế độ:{" "}
              {sub.gradingMode === "local"
                ? "Cục bộ (0 token)"
                : sub.gradingMode === "deep"
                  ? "Chuyên sâu AI"
                  : "Nhanh AI"}
            </Badge>
            {sub.cacheHit && (
              <Badge className="bg-success/15 text-success border-success/30">
                Cache Hit · 0 AI token
              </Badge>
            )}
          </div>
          <h1 className="mt-2 font-serif text-2xl sm:text-3xl font-semibold">
            {prompt?.topic ?? "Kết quả chấm bài"}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {sub.wordCount} từ · Lưu ý: Điểm AI là ước lượng học thuật phục vụ luyện tập, không phải
            điểm thi IELTS chính thức.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data.revisions.length > 1 && (
            <select
              aria-label="Chọn phiên bản bài viết"
              value={sub.id}
              onChange={(e) =>
                void navigate({
                  to: "/results/$submissionId",
                  params: { submissionId: e.target.value },
                })
              }
              className="h-9 rounded-md border bg-paper px-3 text-xs font-mono"
            >
              {data.revisions.map((rv) => (
                <option key={rv.id} value={rv.id}>
                  v{rv.versionNumber} · Band {formatBand(rv.overallBand)} ({rv.gradingMode})
                </option>
              ))}
            </select>
          )}
          <Button variant="outline" size="sm" asChild>
            <Link to="/write" search={{ promptId: sub.promptId, fromSubmission: sub.id }}>
              <Feather className="mr-1.5 h-3.5 w-3.5" /> Mở lại trong phòng viết
            </Link>
          </Button>
        </div>
      </div>

      {/* Score Strip (if AI graded) */}
      {ai && (
        <div className="grid gap-3 sm:grid-cols-5">
          <Card className="bg-primary text-primary-foreground">
            <CardContent className="p-4 flex flex-col justify-between h-full">
              <span className="text-[11px] uppercase tracking-wider opacity-80">
                Band ước lượng
              </span>
              <p className="mt-2 font-mono text-4xl font-semibold">{formatBand(sub.overallBand)}</p>
              <span className="mt-1 text-[11px] opacity-80">
                {sub.modelUsed ? `Model: ${sub.modelUsed}` : ""}
              </span>
            </CardContent>
          </Card>

          {[
            { label: firstCriterionName(taskType), score: sub.taskScore, comment: ai.comments.tr },
            { label: "Coherence & Cohesion", score: sub.coherenceScore, comment: ai.comments.cc },
            { label: "Lexical Resource", score: sub.lexicalScore, comment: ai.comments.lr },
            { label: "Grammatical Range", score: sub.grammarScore, comment: ai.comments.gra },
          ].map((c) => (
            <Card key={c.label} className="bg-paper">
              <CardContent className="p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">{c.label}</span>
                  <span className="font-mono text-lg font-semibold text-primary">
                    {formatBand(c.score)}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{c.comment}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Main Split: Annotated Essay + Inspection / Revision */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-4">
          <Card className="bg-paper paper-shadow">
            <CardHeader className="flex flex-row items-center justify-between pb-3 border-b hairline">
              <div>
                <CardTitle className="font-serif text-lg">
                  {editingMode
                    ? "Chỉnh sửa & kiểm tra lại bài viết"
                    : "Bài viết đã gắn đánh dấu lỗi"}
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {editingMode
                    ? "Chỉnh sửa trực tiếp rồi bấm Kiểm tra sửa lỗi hoặc Chấm lại toàn bài."
                    : "Nhấn vào các cụm được gạch chân để xem lỗi và gợi ý sửa."}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (!editingMode) setRevisedText(sub.content);
                  setEditingMode((v) => !v);
                }}
              >
                {editingMode ? "Xem bản highlight" : "Chỉnh sửa bài"}
              </Button>
            </CardHeader>
            <CardContent className="pt-5">
              {editingMode ? (
                <div className="space-y-3">
                  <textarea
                    value={revisedText}
                    onChange={(e) => setRevisedText(e.target.value)}
                    className="min-h-[340px] w-full rounded-md border bg-background p-4 font-serif text-[17px] leading-[2.05rem] focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  {revisionCheckMsg && (
                    <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-xs text-foreground">
                      {revisionCheckMsg}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button variant="outline" size="sm" onClick={() => void handleCheckRevision()}>
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                      Kiểm tra đã sửa (0 token)
                    </Button>
                    <Button
                      size="sm"
                      disabled={regradeLoading}
                      onClick={() => void handleFullRegrade()}
                    >
                      {regradeLoading ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Chấm lại toàn bài
                    </Button>
                  </div>
                </div>
              ) : (
                <AnnotatedEssay
                  content={sub.content}
                  spans={allHighlights}
                  selectedId={activeError?.id ?? null}
                  onSelect={handleSelectSpan}
                />
              )}
            </CardContent>
          </Card>

          {ai && (
            <Card className="bg-paper">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold">
                  Nhận xét tổng quan &amp; Góp ý
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="leading-relaxed text-foreground">{ai.summary}</p>
                {ai.tips.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="eyebrow">Gợi ý cải thiện trọng tâm</p>
                    <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">
                      {ai.tips.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {ai.mode === "deep" && (
                  <div className="space-y-3 border-t hairline pt-3">
                    {ai.strengths && ai.strengths.length > 0 && (
                      <div>
                        <p className="eyebrow mb-1">Điểm mạnh nổi bật</p>
                        <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">
                          {ai.strengths.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {ai.vocabulary_upgrades && ai.vocabulary_upgrades.length > 0 && (
                      <div>
                        <p className="eyebrow mb-1">Nâng cấp từ vựng</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {ai.vocabulary_upgrades.map((u, i) => (
                            <div key={i} className="rounded border bg-background p-2.5 text-xs">
                              <span className="line-through text-muted-foreground">
                                {u.original}
                              </span>{" "}
                              → <span className="font-semibold text-primary">{u.suggestion}</span>
                              <p className="mt-1 text-muted-foreground">{u.note}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: Error Inspector & Error List */}
        <div className="lg:col-span-5 space-y-4">
          {activeError ? (
            <Card className="bg-paper border-primary/30">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="outline" className={ERROR_CODE_META[activeError.code].badgeClass}>
                    {activeError.categoryLabel}
                  </Badge>
                  <Badge variant="secondary" className="text-[10px] font-mono">
                    {activeError.origin === "ai" ? "AI phát hiện" : "Phân tích cục bộ"}
                  </Badge>
                </div>
                <CardTitle className="mt-2 text-base font-semibold">
                  Chi tiết lỗi đang chọn
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="rounded-md border bg-background p-3 font-mono text-xs space-y-1.5">
                  <div className="text-destructive">
                    <span className="text-[10px] uppercase text-muted-foreground mr-2">Gốc:</span>
                    <span className="line-through">{activeError.original}</span>
                  </div>
                  <div className="text-success font-semibold flex items-center gap-1.5">
                    <ArrowRight className="h-3.5 w-3.5" />
                    <span>{activeError.correction}</span>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-muted-foreground">
                  {activeError.explanation}
                </p>

                {explainText && (
                  <div className="rounded-md border border-primary/20 bg-primary/5 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between font-semibold text-primary">
                      <span>Giải thích mở rộng</span>
                      <span className="font-mono text-[10px] uppercase">
                        Nguồn: {explainSource}
                      </span>
                    </div>
                    <p className="leading-relaxed text-foreground">{explainText}</p>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button size="sm" variant="default" className="gap-1.5" onClick={handleApplyFix}>
                    <Wrench className="h-3.5 w-3.5" />
                    Áp dụng sửa lỗi
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={explainLoading}
                    onClick={() => void handleExplainMore()}
                    className="gap-1.5"
                  >
                    {explainLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <HelpCircle className="h-3.5 w-3.5" />
                    )}
                    Giải thích chi tiết
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="bg-paper">
              <CardContent className="p-6 text-center text-sm text-muted-foreground">
                Không có lỗi nào được đánh dấu trong bài viết này.
              </CardContent>
            </Card>
          )}

          {/* Error List */}
          <Card className="bg-paper">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">
                Danh sách lỗi &amp; gợi ý ({allHighlights.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 max-h-[420px] overflow-y-auto">
              {allHighlights.map((err) => (
                <button
                  key={err.id}
                  type="button"
                  onClick={() => handleSelectSpan(err.id)}
                  className={`w-full rounded-md border p-3 text-left text-xs transition-colors ${
                    activeError?.id === err.id
                      ? "border-primary bg-primary/5"
                      : "bg-background hover:bg-secondary/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{err.categoryLabel}</span>
                    {err.start === null && (
                      <span className="text-[10px] text-muted-foreground">Tham chiếu</span>
                    )}
                  </div>
                  <p className="mt-1 font-mono truncate">
                    <span className="text-destructive">{err.original}</span> →{" "}
                    <span className="text-success font-medium">{err.correction}</span>
                  </p>
                </button>
              ))}
            </CardContent>
          </Card>

          {sub.gradingMode === "fast" && (
            <Card className="bg-paper">
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="text-xs">
                  <p className="font-semibold">Muốn phân tích sâu từng đoạn &amp; từ vựng?</p>
                  <p className="text-muted-foreground">Chỉ kích hoạt khi bạn chủ động yêu cầu.</p>
                </div>
                <Button size="sm" variant="outline" asChild>
                  <Link to="/write" search={{ promptId: sub.promptId, fromSubmission: sub.id }}>
                    <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Mở phân tích sâu
                  </Link>
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
