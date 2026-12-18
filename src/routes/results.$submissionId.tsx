import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from "recharts";
import { promptHeading } from "@/lib/prompt-display";
import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpen,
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
  const [sampleEssay, setSampleEssay] = useState<{
    essay: string;
    source: string;
    criterionMean: number | null;
  } | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);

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
    refetchInterval: (query) => {
      const st = query.state.data?.submission?.status;
      return st === "pending" || st === "processing" ? 1000 : false;
    },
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
    const words = contentToGrade.trim().split(/\s+/).filter(Boolean).length;
    if (words < 30) {
      toast.error(`Bài viết hiện có ${words} từ, cần tối thiểu 30 từ để chấm lại.`);
      return;
    }
    setRegradeLoading(true);
    try {
      const res = await apiFetch<{
        cacheHit: boolean;
        jobId?: string;
        submissionId?: string;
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
      } else if (res.submissionId) {
        toast.info("Đang chấm lại toàn bài...");
        void navigate({
          to: "/results/$submissionId",
          params: { submissionId: res.submissionId },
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

  const handleLoadSample = async () => {
    setSampleLoading(true);
    try {
      if (!sub.promptId.startsWith("custom-free-")) {
        try {
          const ds = await apiFetch<{
            items: Array<{ essay: string; scores: { mean: number | null } }>;
          }>(`/api/topics/${sub.promptId}/samples`);
          if (ds.items.length > 0) {
            setSampleEssay({
              essay: ds.items[0]!.essay,
              source: "dataset",
              criterionMean: ds.items[0]!.scores.mean,
            });
            return;
          }
        } catch {
          // Proceed to backend /api/grading/sample-essay lookup/generation
        }
      }
      const res = await apiFetch<{
        source: string;
        sample: { essay: string; criterionMean: number | null };
      }>("/api/grading/sample-essay", {
        method: "POST",
        body: JSON.stringify({
          promptId: sub.promptId,
          targetBand: user.targetBand || 7.5,
          ...(prompt
            ? {
                customPrompt: {
                  prompt: prompt.prompt,
                  task: prompt.task,
                  examModule: prompt.examModule,
                  questionType: prompt.questionType,
                  topic: prompt.topic,
                  minWords: prompt.minWords,
                },
              }
            : {}),
        }),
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
                ? "Cục bộ"
                : sub.gradingMode === "deep"
                  ? "Chuyên sâu AI"
                  : "Nhanh AI"}
            </Badge>
          </div>
          <h1 className="mt-2 font-serif text-2xl sm:text-3xl font-semibold">
            {prompt ? promptHeading(prompt) : "Kết quả chấm bài"}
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

      {/* Progressive State when AI grading is still in flight */}
      {(sub.status === "pending" || sub.status === "processing") && !ai && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium text-primary">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>
                {sub.status === "processing"
                  ? "Giám khảo AI đang chấm điểm và tổng hợp nhận xét chi tiết..."
                  : "Bài viết đang chờ xử lý..."}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-24 w-full rounded-lg" />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {sub.status === "failed" && !ai && (
        <Card className="border-destructive/40 bg-destructive/10">
          <CardContent className="p-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-destructive">
              Quá trình chấm AI cho phiên bản này gặp sự cố. Bạn có thể bấm thử chấm lại mà không
              cần viết lại bài.
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={regradeLoading}
              onClick={() => void handleFullRegrade()}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Chấm lại
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Score Strip (if AI graded) */}
      {ai && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Card className="col-span-2 bg-primary text-primary-foreground md:col-span-1">
            <CardContent className="p-4 flex flex-col justify-between h-full">
              <span className="text-[11px] uppercase tracking-wider opacity-80">
                Band ước lượng
              </span>
              <p className="mt-2 font-mono text-4xl font-semibold">{formatBand(sub.overallBand)}</p>
            </CardContent>
          </Card>

          {[
            { label: firstCriterionName(taskType), score: sub.taskScore, comment: ai.comments.tr },
            { label: "Coherence & Cohesion", score: sub.coherenceScore, comment: ai.comments.cc },
            { label: "Lexical Resource", score: sub.lexicalScore, comment: ai.comments.lr },
            { label: "Grammatical Range", score: sub.grammarScore, comment: ai.comments.gra },
          ].map((c) => {
            const pct = Math.min(100, Math.max(0, Math.round(((c.score ?? 0) / 9) * 100)));
            return (
              <Card key={c.label} className="bg-paper">
                <CardContent className="p-4 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-1">
                    <span className="text-xs font-medium text-muted-foreground">{c.label}</span>
                    <span className="font-mono text-lg font-semibold text-primary">
                      {formatBand(c.score)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                    <div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{c.comment}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {ai && (
        <Card className="bg-paper">
          <CardContent className="grid items-center gap-4 p-4 md:grid-cols-12">
            <div className="h-52 min-w-0 md:col-span-5">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart
                  data={[
                    { subject: taskType === "task1" ? "TA" : "TR", score: sub.taskScore ?? 0 },
                    { subject: "CC", score: sub.coherenceScore ?? 0 },
                    { subject: "LR", score: sub.lexicalScore ?? 0 },
                    { subject: "GRA", score: sub.grammarScore ?? 0 },
                  ]}
                >
                  <PolarGrid />
                  <PolarAngleAxis
                    dataKey="subject"
                    tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                  />
                  <PolarRadiusAxis
                    domain={[0, 9]}
                    tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                  />
                  <Radar
                    dataKey="score"
                    stroke="var(--chart-1)"
                    fill="var(--chart-1)"
                    fillOpacity={0.25}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2 text-xs md:col-span-7">
              <p className="eyebrow">Bài mẫu và chấm lại</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={sampleLoading}
                  onClick={() => void handleLoadSample()}
                  className="gap-1.5"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  {sampleLoading ? "Đang tải bài mẫu..." : "Xem bài mẫu tham khảo"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={regradeLoading}
                  onClick={() => void handleFullRegrade()}
                  className="gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Chấm lại toàn bài
                </Button>
              </div>
              {sampleEssay && (
                <div className="mt-2 rounded-md border bg-background p-3 space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
                    <span>
                      Bài mẫu {sampleEssay.source === "dataset" ? "từ thư viện" : "do AI tạo"}
                    </span>
                    {sampleEssay.criterionMean && <span>Mean: {sampleEssay.criterionMean}</span>}
                  </div>
                  <p className="max-h-40 overflow-y-auto whitespace-pre-wrap font-serif text-xs leading-relaxed text-foreground">
                    {sampleEssay.essay}
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Split: Annotated Essay + Inspection / Revision */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7 space-y-4">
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
                      Kiểm tra đoạn đã sửa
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
        <div className="min-w-0 lg:col-span-5 space-y-4">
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
              <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm">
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
