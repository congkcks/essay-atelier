import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  FileText,
  FlaskConical,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { AnnotatedEssay } from "@/components/AnnotatedEssay";
import { TaskFigure } from "@/components/TaskFigure";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  apiFetch,
  ERROR_CODE_META,
  type LocalAnalysisResult,
  type TaskFigureData,
  type VerifiedErrorItem,
} from "@/lib/api";
import { countWords, formatBand } from "@/lib/scoring";

export const Route = createFileRoute("/ai-test")({
  component: AiTestPage,
});

interface AiModelItem {
  id: string;
  rawName: string;
  displayName: string;
  version: string | null;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
  supportedGenerationMethods: string[];
  supportsGenerateContent: boolean;
  eligibleForAuto: boolean;
  autoPolicyReason: string;
}

interface LabStatusResponse {
  environment: string;
  aiTestPageEnabled: boolean;
  gradingMaxOutputTokens: number;
  essayMinWords: number;
  essayMaxWords: number;
  rubricVersion: string;
  promptTemplateVersion: string;
  provider: {
    configured: boolean;
    apiKeyConfigured: boolean;
    maskedApiKey: string;
    baseUrl: string;
    configuredModel: string;
    timeoutMs: number;
    maxConcurrency: number;
    activeRequests: number;
    modelsCacheValid: boolean;
    cachedModelsCount: number;
    cachedSelectedModel: string | null;
    circuitOpen?: boolean;
  };
  cacheStats: {
    backend: string;
    size: number;
    maxItems: number;
    ttlMs: number;
    hits: number;
    misses: number;
  };
  telemetry?: {
    totalAiCalls: number;
    successfulAiCalls: number;
    cacheHits: number;
    deduplicatedRequests: number;
    invalidJsonErrors: number;
    timeoutErrors: number;
    successRate: number;
    cacheHitRate: number;
    avgLatencyMs: number;
    tokensConsumed: {
      promptTokenCount: number;
      candidatesTokenCount: number;
      totalTokenCount: number;
      thoughtsTokenCount: number;
    };
  };
  dataset: {
    datasetAvailable: boolean;
    datasetDirName: string | null;
    counts: { total: number; task1Count: number; task2Count: number };
  };
}

interface NormalizedTopic {
  id: string;
  title: string;
  prompt: string;
  level: string | null;
  levelLabel: string;
  category: string;
  writingType: string;
  task: number;
  examModule: string;
  questionType: string;
  minWords: number;
  maxWords: number | null;
  timeLimitMinutes: number;
  source: string;
  figure: TaskFigureData | null;
  bulletPoints: string[] | null;
  hintVi: string | null;
}

interface SampleEssayItem {
  id: string;
  essay: string;
  wordCount: number;
  scores: { mean: number | null };
}

interface TokenUsagePayload {
  promptTokenCount: number;
  candidatesTokenCount: number;
  totalTokenCount: number;
  thoughtsTokenCount: number;
  cachedContentTokenCount: number;
}

interface GradeResponse {
  topic: NormalizedTopic;
  gradingMode: "local" | "quick" | "deep";
  isPracticeEstimate: boolean;
  disclaimer: string;
  cacheHit: boolean;
  deduplicated: boolean;
  model: string;
  latencyMs: number;
  timings?: {
    promptPrepMs: number;
    providerCallMs: number;
    responseParseMs: number;
    totalLatencyMs: number;
  };
  finishReason: string;
  compatibilityFallbackUsed: boolean;
  languageUncertain?: boolean;
  usage: TokenUsagePayload;
  historicalUsage?: TokenUsagePayload;
  overallBand: number | null;
  scores: { tr: number; cc: number; lr: number; gra: number } | null;
  comments: { tr: string; cc: string; lr: string; gra: string } | null;
  summary: string;
  errors: VerifiedErrorItem[];
  tips: string[];
  localAnalysis: LocalAnalysisResult;
  cacheStats: LabStatusResponse["cacheStats"];
}

function AiTestPage() {
  const [selectedModel, setSelectedModel] = useState<string>("auto");
  const [models, setModels] = useState<AiModelItem[]>([]);
  const [selectionReason, setSelectionReason] = useState<string | null>(null);
  const [recommendedModelId, setRecommendedModelId] = useState<string | null>(null);
  const [connectionInfo, setConnectionInfo] = useState<{
    ok: boolean;
    message: string;
    httpStatus?: number;
    latencyMs?: number;
  } | null>(null);
  const [checkingConn, setCheckingConn] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);

  const [taskFilter, setTaskFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedTopicId, setSelectedTopicId] = useState<string>("");

  const [essay, setEssay] = useState("");
  const [isGrading, setIsGrading] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [gradeResult, setGradeResult] = useState<GradeResponse | null>(null);
  const [selectedErrorId, setSelectedErrorId] = useState<string | null>(null);

  // Read-only status query (NEVER calls AI API)
  const {
    data: statusData,
    error: statusError,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ["ai-lab", "status"],
    queryFn: () => apiFetch<LabStatusResponse>("/api/ai-lab/status"),
    retry: false,
  });

  const topicParams = new URLSearchParams();
  if (taskFilter) topicParams.set("task", taskFilter);
  if (search.trim()) topicParams.set("search", search.trim());
  topicParams.set("page", String(page));
  topicParams.set("limit", "10");

  // Read-only dataset topics query (NEVER calls AI API)
  const { data: topicsData, isLoading: topicsLoading } = useQuery({
    queryKey: ["ai-lab", "topics", topicParams.toString()],
    queryFn: () =>
      apiFetch<{
        items: NormalizedTopic[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/api/ai-lab/topics?${topicParams.toString()}`),
    enabled: !statusError,
    staleTime: 60_000,
  });

  const activeTopicId = selectedTopicId || topicsData?.items?.[0]?.id || "";

  // Read-only topic detail query (NEVER calls AI API)
  const { data: topicDetail } = useQuery({
    queryKey: ["ai-lab", "topic-detail", activeTopicId],
    queryFn: () =>
      apiFetch<{ topic: NormalizedTopic; sampleEssays: SampleEssayItem[] }>(
        `/api/ai-lab/topics/${activeTopicId}`,
      ),
    enabled: Boolean(activeTopicId && !statusError),
    staleTime: 60_000,
  });

  const localStats = useMemo(() => {
    const trimmed = essay.trim();
    const words = countWords(trimmed);
    const sentences = trimmed
      ? trimmed
          .split(/(?<=[.!?])\s+|\n+/)
          .map((s) => s.trim())
          .filter((s) => /[A-Za-z0-9]/.test(s)).length
      : 0;
    const paragraphs = trimmed
      ? trimmed
          .split(/\n\s*\n/)
          .map((p) => p.trim())
          .filter(Boolean).length
      : 0;
    return { words, sentences, paragraphs };
  }, [essay]);

  if (statusError instanceof ApiError && (statusError.status === 401 || statusError.status === 403)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-3">
        <ShieldAlert className="mx-auto h-10 w-10 text-destructive" />
        <h1 className="font-serif text-2xl font-semibold">Truy cập kiểm thử AI bị giới hạn</h1>
        <p className="text-sm text-muted-foreground">{statusError.message}</p>
        <Button variant="outline" asChild>
          <Link to="/">Về trang chủ</Link>
        </Button>
      </div>
    );
  }

  const handleTestConnection = async () => {
    setCheckingConn(true);
    setConnectionInfo(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        httpStatus: number;
        latencyMs: number;
        totalModels: number;
        selectionReason: string;
        selectedModel: AiModelItem | null;
        models: AiModelItem[];
      }>("/api/ai-lab/test-connection", {
        method: "POST",
        body: JSON.stringify({ model: selectedModel }),
      });
      setModels(res.models);
      setSelectionReason(res.selectionReason);
      setRecommendedModelId(res.selectedModel?.id ?? null);
      setConnectionInfo({
        ok: true,
        httpStatus: res.httpStatus,
        latencyMs: res.latencyMs,
        message: `Kết nối thành công (${res.totalModels} models). ${res.selectionReason}`,
      });
      toast.success(`ShopAIKey OK (HTTP ${res.httpStatus}, ${res.latencyMs}ms)`);
      await refetchStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Kiểm tra kết nối thất bại.";
      setConnectionInfo({
        ok: false,
        httpStatus: err instanceof ApiError ? err.status : undefined,
        message: msg,
      });
      toast.error(msg);
    } finally {
      setCheckingConn(false);
    }
  };

  const handleFetchModels = async () => {
    setLoadingModels(true);
    try {
      const res = await apiFetch<{
        models: AiModelItem[];
        selectedModel: AiModelItem | null;
        selectionReason: string;
        httpStatus?: number;
        latencyMs?: number;
      }>(`/api/ai-lab/models?refresh=true&model=${encodeURIComponent(selectedModel)}`);
      setModels(res.models);
      setSelectionReason(res.selectionReason);
      setRecommendedModelId(res.selectedModel?.id ?? null);
      toast.success(`Đã tải ${res.models.length} models từ ShopAIKey.`);
      await refetchStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể lấy danh sách model.");
    } finally {
      setLoadingModels(false);
    }
  };

  const handleGrade = async () => {
    if (!activeTopicId || isGrading) return;
    setIsGrading(true);
    setGradeError(null);
    const idempotencyKey =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      const res = await apiFetch<GradeResponse>("/api/ai-lab/grade", {
        method: "POST",
        body: JSON.stringify({
          topicId: activeTopicId,
          essay,
          gradingMode: "quick",
          idempotencyKey,
          model: selectedModel,
        }),
      });
      setGradeResult(res);
      setSelectedErrorId(res.errors[0]?.id ?? null);
      toast.success(
        res.cacheHit
          ? `Trả về từ Cache (0 token, ${res.model})`
          : `Chấm xong (${res.model}, ${res.latencyMs}ms, ${res.usage.totalTokenCount} tokens)`,
      );
      await refetchStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Chấm bài thất bại.";
      setGradeError(msg);
      toast.error(msg);
    } finally {
      setIsGrading(false);
    }
  };

  const activeTopic = topicDetail?.topic;
  const activeSelectedError =
    gradeResult?.errors.find((e) => e.id === selectedErrorId) ?? gradeResult?.errors[0] ?? null;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b hairline pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="font-mono text-[11px] gap-1">
              <FlaskConical className="h-3 w-3" /> Giai đoạn 1 · AI Lab
            </Badge>
            {statusData && (
              <Badge variant="outline" className="font-mono text-[11px]">
                ENV: {statusData.environment}
              </Badge>
            )}
          </div>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight">
            Kiểm thử ShopAIKey Gemini &amp; Chấm bài Dataset
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Chỉ gọi AI khi bạn chủ động nhấn nút kiểm tra kết nối, lấy model hoặc chấm thử.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => void handleFetchModels()}
            disabled={loadingModels || checkingConn}
            className="gap-2 bg-paper"
          >
            {loadingModels ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Lấy danh sách model
          </Button>
          <Button
            onClick={() => void handleTestConnection()}
            disabled={checkingConn || loadingModels}
            className="gap-2"
          >
            {checkingConn ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Cpu className="h-4 w-4" />
            )}
            Kiểm tra kết nối
          </Button>
        </div>
      </div>

      {/* Config & Provider Status */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="bg-paper lg:col-span-7">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center justify-between">
              <span>Trạng thái cấu hình ShopAIKey (Backend-only)</span>
              {statusData && (
                <Badge variant={statusData.provider.apiKeyConfigured ? "default" : "destructive"}>
                  {statusData.provider.apiKeyConfigured ? "Đã cấu hình Key" : "Chưa cấu hình Key"}
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {statusData ? (
              <div className="grid gap-2 sm:grid-cols-2 font-mono">
                <div className="rounded border bg-background p-2.5">
                  <span className="text-muted-foreground block">API Key (masked)</span>
                  <span className="font-semibold">{statusData.provider.maskedApiKey}</span>
                </div>
                <div className="rounded border bg-background p-2.5">
                  <span className="text-muted-foreground block">Base URL</span>
                  <span className="font-semibold">{statusData.provider.baseUrl}</span>
                </div>
                <div className="rounded border bg-background p-2.5">
                  <span className="text-muted-foreground block">Model mặc định / Đang chọn</span>
                  <span className="font-semibold">
                    {statusData.provider.configuredModel}
                    {statusData.provider.cachedSelectedModel
                      ? ` -> ${statusData.provider.cachedSelectedModel}`
                      : ""}
                  </span>
                </div>
                <div className="rounded border bg-background p-2.5">
                  <span className="text-muted-foreground block">Concurrency / Timeout / MaxOut</span>
                  <span className="font-semibold">
                    {statusData.provider.maxConcurrency} slot ·{" "}
                    {Math.round(statusData.provider.timeoutMs / 1000)}s ·{" "}
                    {statusData.gradingMaxOutputTokens} tok
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground">Đang tải trạng thái backend...</p>
            )}

            {connectionInfo && (
              <div
                className={`rounded-md border p-3 text-xs flex items-start gap-2 ${
                  connectionInfo.ok
                    ? "border-success/40 bg-success/10 text-foreground"
                    : "border-destructive/40 bg-destructive/10 text-destructive"
                }`}
              >
                {connectionInfo.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-medium">
                    {connectionInfo.httpStatus ? `HTTP ${connectionInfo.httpStatus} · ` : ""}
                    {connectionInfo.latencyMs !== undefined ? `${connectionInfo.latencyMs}ms · ` : ""}
                    {connectionInfo.message}
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-paper lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center justify-between">
              <span>Chọn Model &amp; Bộ nhớ Cache</span>
              <Database className="h-4 w-4 text-primary" />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="ai-model-select" className="text-xs">
                Model sử dụng cho lần chấm thử
              </Label>
              <select
                id="ai-model-select"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-xs font-mono"
              >
                <option value="auto">
                  auto (Ưu tiên Flash-Lite / Flash ổn định
                  {recommendedModelId ? ` -> ${recommendedModelId}` : ""})
                </option>
                {models
                  .filter((m) => m.supportsGenerateContent)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id} ({m.displayName}) {m.eligibleForAuto ? "[Tiết kiệm]" : "[Thủ công]"}
                    </option>
                  ))}
              </select>
              {selectionReason && (
                <p className="text-[11px] text-muted-foreground">{selectionReason}</p>
              )}
            </div>

            {statusData && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2 font-mono text-center">
                  <div className="rounded border bg-background p-2">
                    <span className="text-[10px] text-muted-foreground block">LRU Size</span>
                    <span className="font-semibold">
                      {statusData.cacheStats.size}/{statusData.cacheStats.maxItems}
                    </span>
                  </div>
                  <div className="rounded border bg-background p-2">
                    <span className="text-[10px] text-muted-foreground block">Cache Hits</span>
                    <span className="font-semibold text-success">{statusData.cacheStats.hits}</span>
                  </div>
                  <div className="rounded border bg-background p-2">
                    <span className="text-[10px] text-muted-foreground block">Dataset</span>
                    <span className="font-semibold">{statusData.dataset.counts.total} đề</span>
                  </div>
                </div>
                {statusData.telemetry && (
                  <div className="grid grid-cols-3 gap-2 font-mono text-center">
                    <div className="rounded border bg-background p-2">
                      <span className="text-[10px] text-muted-foreground block">AI Calls</span>
                      <span className="font-semibold">
                        {statusData.telemetry.totalAiCalls} ({statusData.telemetry.successRate}% ok)
                      </span>
                    </div>
                    <div className="rounded border bg-background p-2">
                      <span className="text-[10px] text-muted-foreground block">Tokens (Live)</span>
                      <span className="font-semibold">
                        {statusData.telemetry.tokensConsumed.totalTokenCount}
                      </span>
                    </div>
                    <div className="rounded border bg-background p-2">
                      <span className="text-[10px] text-muted-foreground block">Circuit</span>
                      <span className="font-semibold">
                        {statusData.provider.circuitOpen ? "OPEN" : "CLOSED"}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Main Workspace: Left = Dataset Topic Picker, Right = Essay Editor + Result */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Dataset Topic List */}
        <Card className="bg-paper lg:col-span-5 flex flex-col">
          <CardHeader className="pb-3 border-b hairline">
            <CardTitle className="text-base">
              Đề bài từ Dataset ({topicsData?.pagination.total ?? statusData?.dataset.counts.total ?? 0})
            </CardTitle>
            <div className="mt-2 flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Tìm đề theo từ khóa, chủ đề..."
                  className="pl-8 h-8 text-xs bg-background"
                />
              </div>
              <select
                aria-label="Lọc Task"
                value={taskFilter}
                onChange={(e) => {
                  setTaskFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="">Tất cả Task</option>
                <option value="1">Task 1</option>
                <option value="2">Task 2</option>
              </select>
            </div>
          </CardHeader>

          <CardContent className="p-3 space-y-2 flex-1">
            {topicsLoading ? (
              <p className="text-xs text-muted-foreground p-3">Đang tải đề từ dataset local...</p>
            ) : topicsData?.items.length ? (
              <>
                <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                  {topicsData.items.map((item) => {
                    const isSelected = item.id === activeTopicId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedTopicId(item.id);
                          setGradeResult(null);
                          setGradeError(null);
                        }}
                        className={`w-full text-left rounded-md border p-3 transition-colors ${
                          isSelected
                            ? "border-primary bg-primary/5"
                            : "bg-background hover:border-primary/40"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <Badge variant="secondary" className="font-mono text-[10px]">
                            Task {item.task}
                          </Badge>
                          <Badge variant="outline" className="text-[10px]">
                            {item.questionType}
                          </Badge>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {item.levelLabel}
                          </Badge>
                          <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                            ≥{item.minWords}w
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-foreground">{item.category}</p>
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {item.prompt}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-2 border-t hairline text-xs">
                  <span className="text-muted-foreground font-mono">
                    Trang {topicsData.pagination.page}/{topicsData.pagination.totalPages}
                  </span>
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Trước
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page >= topicsData.pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Sau
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground p-3">
                Không tìm thấy đề phù hợp trong dataset.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Right: Active Prompt + Essay Editor + Grading Output */}
        <div className="lg:col-span-7 space-y-5">
          {activeTopic && (
            <Card className="bg-paper">
              <CardHeader className="pb-3 border-b hairline">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="eyebrow">{activeTopic.writingType}</p>
                    <CardTitle className="mt-0.5 font-serif text-lg">{activeTopic.title}</CardTitle>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                    <Badge variant="outline">Level: {activeTopic.levelLabel}</Badge>
                    <Badge variant="outline">Min: {activeTopic.minWords} từ</Badge>
                    <Badge variant="outline">{activeTopic.source}</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-4 space-y-3 text-sm">
                <p className="leading-relaxed text-foreground">{activeTopic.prompt}</p>
                {activeTopic.bulletPoints && activeTopic.bulletPoints.length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-1">
                    {activeTopic.bulletPoints.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}
                {activeTopic.figure && (
                  <TaskFigure figure={activeTopic.figure} topic={activeTopic.category} />
                )}

                {topicDetail?.sampleEssays && topicDetail.sampleEssays.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {topicDetail.sampleEssays.map((s, idx) => (
                      <Button
                        key={s.id}
                        type="button"
                        size="sm"
                        variant="outline"
                        className="text-xs gap-1.5 bg-background"
                        onClick={() => {
                          setEssay(s.essay);
                          setGradeResult(null);
                          setGradeError(null);
                        }}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Nạp bài mẫu #{idx + 1} ({s.wordCount} từ
                        {s.scores.mean ? `, mean ${s.scores.mean}` : ""})
                      </Button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Essay Editor */}
          <Card className="bg-paper">
            <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Bài viết tiếng Anh kiểm thử</CardTitle>
              <div className="flex items-center gap-3 text-xs font-mono text-muted-foreground">
                <span>{localStats.words} từ</span>
                <span>{localStats.sentences} câu</span>
                <span>{localStats.paragraphs} đoạn</span>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                value={essay}
                onChange={(e) => setEssay(e.target.value)}
                rows={9}
                placeholder="Nhập bài viết tiếng Anh vào đây hoặc bấm nạp bài mẫu từ dataset (nếu có)..."
                className="font-serif text-[15px] leading-7 bg-background"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">
                  Gửi cùng đề bài qua backend NestJS · Không tiêu tốn token khi đang nhập bài.
                </span>
                <Button
                  type="button"
                  onClick={() => void handleGrade()}
                  disabled={isGrading || !activeTopicId}
                  className="gap-2"
                >
                  {isGrading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang chấm bài...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Chấm thử AI
                    </>
                  )}
                </Button>
              </div>

              {gradeError && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{gradeError}</span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Grading Result */}
          {gradeResult && (
            <Card className="bg-paper border-primary/30">
              <CardHeader className="pb-3 border-b hairline">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="eyebrow">{gradeResult.disclaimer}</p>
                    <CardTitle className="mt-1 font-serif text-xl">
                      Kết quả chấm thử · Overall ước lượng{" "}
                      <span className="font-mono text-primary">
                        {formatBand(gradeResult.overallBand)}
                      </span>
                    </CardTitle>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                    <Badge variant={gradeResult.cacheHit ? "default" : "secondary"}>
                      {gradeResult.cacheHit ? "CACHE HIT" : "CACHE MISS"}
                    </Badge>
                    {gradeResult.deduplicated && <Badge variant="outline">DEDUP</Badge>}
                    <Badge variant="outline">{gradeResult.model}</Badge>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="pt-4 space-y-5 text-sm">
                {/* Telemetry strip */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 font-mono text-xs">
                    <div className="rounded border bg-background p-2">
                      <span className="text-[10px] text-muted-foreground block">Latency</span>
                      <span className="font-semibold">{gradeResult.latencyMs}ms</span>
                    </div>
                    <div className="rounded border bg-background p-2">
                      <span className="text-[10px] text-muted-foreground block">Input Tok</span>
                      <span className="font-semibold">{gradeResult.usage.promptTokenCount}</span>
                    </div>
                    <div className="rounded border bg-background p-2">
                      <span className="text-[10px] text-muted-foreground block">Output Tok</span>
                      <span className="font-semibold">{gradeResult.usage.candidatesTokenCount}</span>
                    </div>
                    <div className="rounded border bg-background p-2">
                      <span className="text-[10px] text-muted-foreground block">Total Tok</span>
                      <span className="font-semibold">{gradeResult.usage.totalTokenCount}</span>
                    </div>
                    <div className="rounded border bg-background p-2">
                      <span className="text-[10px] text-muted-foreground block">Thoughts</span>
                      <span className="font-semibold">{gradeResult.usage.thoughtsTokenCount}</span>
                    </div>
                    <div className="rounded border bg-background p-2">
                      <span className="text-[10px] text-muted-foreground block">Finish</span>
                      <span className="font-semibold">{gradeResult.finishReason}</span>
                    </div>
                  </div>
                  {(gradeResult.timings || gradeResult.historicalUsage) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted-foreground px-1">
                      {gradeResult.timings && (
                        <span>
                          Timing: prep={gradeResult.timings.promptPrepMs}ms · provider=
                          {gradeResult.timings.providerCallMs}ms · parse=
                          {gradeResult.timings.responseParseMs}ms
                        </span>
                      )}
                      {gradeResult.cacheHit && gradeResult.historicalUsage && (
                        <span>
                          Token lịch sử (đã tiết kiệm):{" "}
                          {gradeResult.historicalUsage.totalTokenCount} (in=
                          {gradeResult.historicalUsage.promptTokenCount}, out=
                          {gradeResult.historicalUsage.candidatesTokenCount})
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 4 Criteria Scores */}
                {gradeResult.scores && gradeResult.comments && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      { key: "tr" as const, label: "Task Response (TR)", score: gradeResult.scores.tr },
                      { key: "cc" as const, label: "Coherence & Cohesion (CC)", score: gradeResult.scores.cc },
                      { key: "lr" as const, label: "Lexical Resource (LR)", score: gradeResult.scores.lr },
                      { key: "gra" as const, label: "Grammar (GRA)", score: gradeResult.scores.gra },
                    ].map((c) => (
                      <div key={c.key} className="rounded-md border bg-background p-3 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold">{c.label}</span>
                          <span className="font-mono font-bold text-primary">
                            {formatBand(c.score)}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          {gradeResult.comments![c.key]}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Summary */}
                <div className="rounded-md border bg-secondary/30 p-3 text-xs leading-relaxed">
                  <span className="font-semibold block mb-1">Nhận xét tổng quan:</span>
                  {gradeResult.summary}
                </div>

                {/* Highlighted Essay */}
                {gradeResult.errors.length > 0 && (
                  <div className="space-y-3">
                    <p className="eyebrow">Bài viết &amp; Vị trí lỗi đã xác thực</p>
                    <div className="rounded-md border bg-background p-4">
                      <AnnotatedEssay
                        content={essay.replace(/\r\n?/g, "\n").trim()}
                        spans={gradeResult.errors}
                        selectedId={activeSelectedError?.id ?? null}
                        onSelect={setSelectedErrorId}
                      />
                    </div>

                    <div className="space-y-2">
                      {gradeResult.errors.map((errItem) => (
                        <div
                          key={errItem.id}
                          onClick={() => setSelectedErrorId(errItem.id)}
                          className={`cursor-pointer rounded-md border p-3 text-xs transition-colors ${
                            activeSelectedError?.id === errItem.id
                              ? "border-primary bg-primary/5"
                              : "bg-background"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Badge
                              variant="outline"
                              className={ERROR_CODE_META[errItem.code].badgeClass}
                            >
                              {ERROR_CODE_META[errItem.code].label}
                            </Badge>
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {errItem.verifiedInText
                                ? `Vị trí [${errItem.start}..${errItem.end}]`
                                : "Không tìm thấy chuỗi khớp chính xác trong bài"}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono">
                            <span className="line-through text-destructive">{errItem.original}</span>
                            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="font-semibold text-success">{errItem.correction}</span>
                          </div>
                          <p className="mt-1 text-muted-foreground">{errItem.note}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Tips */}
                {gradeResult.tips.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="eyebrow">Góp ý cải thiện trọng tâm</p>
                    <ul className="list-disc pl-5 text-xs space-y-1 text-muted-foreground">
                      {gradeResult.tips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
