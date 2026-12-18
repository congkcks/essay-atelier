import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  BookOpen,
  Bot,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eraser,
  FileText,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import { toast } from "sonner";
import { TaskFigure } from "@/components/TaskFigure";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiFetch, type WritingPromptItem } from "@/lib/api";

export const Route = createFileRoute("/ai-playground")({
  component: AiPlaygroundPage,
});

interface AiStatusResponse {
  environment: string;
  aiPlaygroundEnabled: boolean;
  configured: boolean;
  apiKeyConfigured: boolean;
  maskedApiKey: string;
  baseUrl: string;
  configuredModel: string;
  cachedSelectedModel: string | null;
  modelsCacheValid: boolean;
  cachedModelsCount: number;
  cacheFetchedAt: string | null;
  timeoutMs: number;
  maxOutputTokens: number;
  temperature: number;
  maxConcurrency: number;
  maxRetries: number;
  activeRequests: number;
  circuitOpen: boolean;
  limits: {
    maxMessageChars: number;
    maxHistoryTurns: number;
    maxHistoryChars: number;
  };
  configGuide: {
    envFile: string;
    apiKeyVariable: string;
  };
}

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

interface TokenUsage {
  promptTokenCount: number;
  candidatesTokenCount: number;
  totalTokenCount: number;
  thoughtsTokenCount: number;
  cachedContentTokenCount: number;
}

interface AiDebugPayload {
  endpoint: string;
  requestBody: unknown;
  responseBody: unknown;
}

interface AiChatResponse {
  ok: true;
  reply: string;
  model: string;
  mode: "single" | "conversation";
  httpStatus: number;
  latencyMs: number;
  providerCallMs: number;
  finishReason: string;
  generateContentCalls: number;
  historyTurnsSent: number;
  usage: TokenUsage;
  debug?: AiDebugPayload;
}

interface ChatMetrics {
  ok: boolean;
  model: string;
  latencyMs: number;
  httpStatus: number | null;
  finishReason: string;
  generateContentCalls: number;
  mode: "single" | "conversation";
  historyTurnsSent: number;
  usage: TokenUsage | null;
  errorCode?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  metrics?: ChatMetrics;
  debug?: AiDebugPayload;
}

interface SampleEssayResponse {
  promptId: string;
  items: Array<{
    id: string;
    essay: string;
    wordCount: number;
    scores: { mean: number | null };
  }>;
}

type PromptTemplateId =
  | "grammar"
  | "grade"
  | "vocabulary"
  | "rewrite"
  | "feedback";

const STATIC_PROMPT_TEMPLATES: Array<{
  id: PromptTemplateId;
  label: string;
  build: (topic: WritingPromptItem | null, draftText: string) => string;
}> = [
  {
    id: "grammar",
    label: "Kiểm tra ngữ pháp",
    build: (topic, draftText) => {
      const essayBlock =
        draftText.trim() ||
        "Many peoples believes that technology make life more easier, however it also bring several problem.";
      const topicLine = topic
        ? `Topic (Task ${topic.task} · ${topic.questionType}): ${topic.prompt}\n\n`
        : "";
      return `${topicLine}Please check the grammar of the following English text. List each error, explain briefly why it is wrong, and provide the corrected version:\n\n"""\n${essayBlock}\n"""`;
    },
  },
  {
    id: "grade",
    label: "Chấm bài viết",
    build: (topic, draftText) => {
      const essayBlock =
        draftText.trim() || "[Dán bài viết tiếng Anh của bạn vào đây để chấm thử]";
      const topicBlock = topic
        ? `Writing Task (Task ${topic.task} · ${topic.questionType}, min ${topic.minWords} words):\n${topic.prompt}\n\n`
        : "Writing Task: [Chưa chọn đề bài]\n\n";
      return `${topicBlock}Evaluate this essay using IELTS Writing criteria (TR, CC, LR, GRA). Give an estimated band score for each criterion, overall band, and 3 concrete improvements:\n\n"""\n${essayBlock}\n"""`;
    },
  },
  {
    id: "vocabulary",
    label: "Đánh giá từ vựng",
    build: (topic, draftText) => {
      const essayBlock =
        draftText.trim() ||
        "It is very important for students to learn good skills for their future job.";
      const topicLine = topic ? `Topic: ${topic.prompt}\n\n` : "";
      return `${topicLine}Evaluate the lexical resource of this text. Suggest 5 stronger academic collocations or Band 7.5+ vocabulary upgrades in context:\n\n"""\n${essayBlock}\n"""`;
    },
  },
  {
    id: "rewrite",
    label: "Sửa câu",
    build: (_topic, draftText) => {
      const textBlock =
        draftText.trim() ||
        "Nowadays, many young people spend too much time on social media and this makes their study worse.";
      return `Rewrite and polish the following sentences to sound more natural and academic while keeping the original meaning. Briefly note the key changes:\n\n"""\n${textBlock}\n"""`;
    },
  },
  {
    id: "feedback",
    label: "Nhận xét bài viết",
    build: (topic, draftText) => {
      const essayBlock =
        draftText.trim() || "[Dán đoạn văn hoặc bài viết tiếng Anh của bạn vào đây]";
      const topicBlock = topic
        ? `Selected Topic (Task ${topic.task} · ${topic.questionType}):\n${topic.prompt}\n\n`
        : "";
      return `${topicBlock}Give concise, actionable feedback on task relevance, paragraph structure, coherence, and clarity for the text below:\n\n"""\n${essayBlock}\n"""`;
    },
  },
];

function createMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function AiPlaygroundPage() {
  const [selectedModel, setSelectedModel] = useState<string>("auto");
  const [models, setModels] = useState<AiModelItem[]>([]);
  const [selectionReason, setSelectionReason] = useState<string | null>(null);
  const [recommendedModelId, setRecommendedModelId] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<{
    status: "idle" | "ok" | "error";
    message: string;
    httpStatus?: number;
    latencyMs?: number;
  }>({ status: "idle", message: "Chưa kiểm tra kết nối." });

  const [checkingConn, setCheckingConn] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);

  const [chatMode, setChatMode] = useState<"single" | "conversation">("single");
  const [includeDebug, setIncludeDebug] = useState<boolean>(true);
  const [showDebugPanel, setShowDebugPanel] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState<string>("");
  const [isSending, setIsSending] = useState(false);
  const [attachTopicContext, setAttachTopicContext] = useState(false);

  const [topicTaskFilter, setTopicTaskFilter] = useState<string>("");
  const [topicSearch, setTopicSearch] = useState<string>("");
  const [topicPage, setTopicPage] = useState<number>(1);
  const [selectedTopicId, setSelectedTopicId] = useState<string>("");
  const [draftExcerpt, setDraftExcerpt] = useState<string>("");

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Read-only backend status (NEVER calls ShopAIKey)
  const {
    data: statusData,
    error: statusError,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ["ai-playground", "status"],
    queryFn: () => apiFetch<AiStatusResponse>("/api/ai/status"),
    retry: false,
  });

  // Read-only dataset topics query (NEVER calls AI)
  const topicParams = useMemo(() => {
    const p = new URLSearchParams();
    if (topicTaskFilter) p.set("task", topicTaskFilter);
    if (topicSearch.trim()) p.set("search", topicSearch.trim());
    p.set("page", String(topicPage));
    p.set("limit", "8");
    return p.toString();
  }, [topicTaskFilter, topicSearch, topicPage]);

  const { data: topicsData, isLoading: topicsLoading } = useQuery({
    queryKey: ["ai-playground", "topics", topicParams],
    queryFn: () =>
      apiFetch<{
        items: WritingPromptItem[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/api/topics?${topicParams}`),
    enabled: !statusError,
    staleTime: 60_000,
  });

  const activeTopicId = selectedTopicId || topicsData?.items?.[0]?.id || "";

  const { data: activeTopic } = useQuery({
    queryKey: ["ai-playground", "topic-detail", activeTopicId],
    queryFn: () => apiFetch<WritingPromptItem>(`/api/topics/${activeTopicId}`),
    enabled: Boolean(activeTopicId && !statusError),
    staleTime: 60_000,
  });

  const { data: sampleEssaysData } = useQuery({
    queryKey: ["ai-playground", "topic-samples", activeTopicId],
    queryFn: () => apiFetch<SampleEssayResponse>(`/api/topics/${activeTopicId}/samples`),
    enabled: Boolean(activeTopicId && !statusError),
    staleTime: 60_000,
  });

  // Auto-scroll chat to newest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, isSending]);

  if (statusError instanceof ApiError && (statusError.status === 401 || statusError.status === 403)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-3">
        <ShieldAlert className="mx-auto h-10 w-10 text-destructive" />
        <h1 className="font-serif text-2xl font-semibold">Truy cập AI Playground bị giới hạn</h1>
        <p className="text-sm text-muted-foreground">{statusError.message}</p>
        <Button variant="outline" asChild>
          <Link to="/">Về trang chủ</Link>
        </Button>
      </div>
    );
  }

  const maxMessageChars = statusData?.limits.maxMessageChars ?? 12_000;
  const maxHistoryTurns = statusData?.limits.maxHistoryTurns ?? 6;
  const latestDebugMessage = [...messages].reverse().find((m) => m.debug);

  const handleTestConnection = async () => {
    if (checkingConn || loadingModels) return;
    setCheckingConn(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        httpStatus: number;
        latencyMs: number;
        totalModels: number;
        eligibleModelsCount: number;
        selectionReason: string;
        selectedModel: AiModelItem | null;
        models: AiModelItem[];
      }>("/api/ai/test", {
        method: "POST",
        body: JSON.stringify({ model: selectedModel }),
      });

      setModels(res.models);
      setSelectionReason(res.selectionReason);
      setRecommendedModelId(res.selectedModel?.id ?? null);
      setConnectionState({
        status: "ok",
        httpStatus: res.httpStatus,
        latencyMs: res.latencyMs,
        message: `Kết nối thành công (${res.eligibleModelsCount}/${res.totalModels} model hỗ trợ generateContent). ${res.selectionReason}`,
      });
      toast.success(`ShopAIKey OK (HTTP ${res.httpStatus}, ${res.latencyMs}ms)`);
      await refetchStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Kiểm tra kết nối thất bại.";
      setConnectionState({
        status: "error",
        httpStatus: err instanceof ApiError ? err.status : undefined,
        message: msg,
      });
      toast.error(msg);
    } finally {
      setCheckingConn(false);
    }
  };

  const handleRefreshModels = async () => {
    if (loadingModels || checkingConn) return;
    setLoadingModels(true);
    try {
      const res = await apiFetch<{
        models: AiModelItem[];
        selectedModel: AiModelItem | null;
        selectionReason: string;
        httpStatus?: number;
        latencyMs?: number;
      }>(`/api/ai/models?refresh=true&model=${encodeURIComponent(selectedModel)}`);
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

  const handleSend = async () => {
    if (isSending) return;
    const trimmed = chatInput.trim();
    if (!trimmed) {
      toast.error("Vui lòng nhập nội dung tin nhắn.");
      return;
    }
    if (trimmed.length > maxMessageChars) {
      toast.error(`Tin nhắn vượt quá giới hạn ${maxMessageChars} ký tự.`);
      return;
    }

    const userMsg: ChatMessage = {
      id: createMessageId(),
      role: "user",
      text: trimmed,
      createdAt: new Date().toISOString(),
    };

    const historyPayload =
      chatMode === "conversation"
        ? messages
            .filter((m) => !m.metrics || m.metrics.ok)
            .slice(-maxHistoryTurns)
            .map((m) => ({
              role: (m.role === "assistant" ? "model" : "user") as "user" | "model",
              text: m.text,
            }))
        : undefined;

    setMessages((prev) => [...prev, userMsg]);
    setChatInput("");
    setIsSending(true);

    try {
      const res = await apiFetch<AiChatResponse>("/api/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          message: trimmed,
          model: selectedModel,
          mode: chatMode,
          ...(historyPayload ? { history: historyPayload } : {}),
          ...(attachTopicContext && activeTopicId ? { topicId: activeTopicId } : {}),
          includeDebug,
        }),
      });

      const assistantMsg: ChatMessage = {
        id: createMessageId(),
        role: "assistant",
        text: res.reply,
        createdAt: new Date().toISOString(),
        metrics: {
          ok: true,
          model: res.model,
          latencyMs: res.latencyMs,
          httpStatus: res.httpStatus,
          finishReason: res.finishReason,
          generateContentCalls: res.generateContentCalls,
          mode: res.mode,
          historyTurnsSent: res.historyTurnsSent,
          usage: res.usage,
        },
        debug: res.debug,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      await refetchStatus();
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      const errData = (apiErr?.data && typeof apiErr.data === "object"
        ? apiErr.data
        : {}) as Record<string, unknown>;
      const message =
        err instanceof Error ? err.message : "Không thể gửi tin nhắn tới AI provider.";
      const modelUsed =
        typeof errData["model"] === "string"
          ? errData["model"]
          : selectedModel === "auto"
            ? statusData?.cachedSelectedModel || "auto"
            : selectedModel;
      const latencyMs = typeof errData["latencyMs"] === "number" ? errData["latencyMs"] : 0;
      const httpStatus =
        typeof errData["httpStatus"] === "number"
          ? errData["httpStatus"]
          : (apiErr?.status ?? null);
      const finishReason =
        typeof errData["finishReason"] === "string" ? errData["finishReason"] : "ERROR";
      const generateContentCalls =
        typeof errData["generateContentCalls"] === "number"
          ? errData["generateContentCalls"]
          : 0;

      const errorMsg: ChatMessage = {
        id: createMessageId(),
        role: "assistant",
        text: message,
        createdAt: new Date().toISOString(),
        metrics: {
          ok: false,
          model: modelUsed,
          latencyMs,
          httpStatus,
          finishReason,
          generateContentCalls,
          mode: chatMode,
          historyTurnsSent: historyPayload?.length ?? 0,
          usage: null,
          errorCode: apiErr?.code ?? (typeof errData["code"] === "string" ? errData["code"] : undefined),
        },
      };
      setMessages((prev) => [...prev, errorMsg]);
      toast.error(message);
    } finally {
      setIsSending(false);
    }
  };

  const handleChatKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleInsertTopicIntoChat = () => {
    if (!activeTopic) return;
    const snippet = `[Writing Topic · Task ${activeTopic.task} · ${activeTopic.questionType}]\n${activeTopic.prompt}\n\n`;
    setChatInput((prev) => (prev.trim() ? `${snippet}${prev}` : snippet));
  };

  const handleApplyTemplate = (templateId: PromptTemplateId) => {
    const tpl = STATIC_PROMPT_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const generated = tpl.build(activeTopic ?? null, draftExcerpt);
    setChatInput(generated);
  };

  const eligibleModels = models.filter((m) => m.supportsGenerateContent);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b hairline pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="font-mono text-[11px] gap-1">
              <MessageSquare className="h-3 w-3" /> Giai đoạn 1 · AI Playground
            </Badge>
            {statusData && (
              <Badge variant="outline" className="font-mono text-[11px]">
                ENV: {statusData.environment}
              </Badge>
            )}
            <Badge variant="outline" className="font-mono text-[11px]">
              {chatMode === "single"
                ? "Single Turn (tối ưu token)"
                : `Conversation (tối đa ${maxHistoryTurns} lượt)`}
            </Badge>
          </div>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight">
            Chat AI Playground · ShopAIKey Gemini
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Kiểm tra kết nối ShopAIKey API, lựa chọn model và thử nghiệm phản hồi + token usage thực
            tế qua NestJS Backend.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleRefreshModels()}
            disabled={loadingModels || checkingConn}
            className="gap-2 bg-paper"
          >
            {loadingModels ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Tải danh sách model
          </Button>
          <Button
            type="button"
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

      {/* Missing API Key Warning Banner */}
      {statusData && !statusData.apiKeyConfigured && (
        <div
          role="alert"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm space-y-2"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-foreground">
                Chưa cấu hình API key ShopAIKey ({statusData.configGuide.apiKeyVariable})
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Ứng dụng vẫn chạy bình thường, nhưng các thao tác kiểm tra kết nối và gửi chat AI
                sẽ chưa gọi được provider. Để kích hoạt:
              </p>
              <ol className="list-decimal pl-5 text-xs text-muted-foreground space-y-0.5 font-mono">
                <li>
                  Mở file <span className="font-semibold text-foreground">{statusData.configGuide.envFile}</span> ở thư mục gốc dự án.
                </li>
                <li>
                  Điền API key vào dòng{" "}
                  <span className="font-semibold text-foreground">
                    {statusData.configGuide.apiKeyVariable}=YOUR_SECRET_TOKEN
                  </span>
                </li>
                <li>Khởi động lại backend và bấm &ldquo;Kiểm tra kết nối&rdquo;.</li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* Connection Status & Model Configuration */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="bg-paper lg:col-span-7">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex flex-wrap items-center justify-between gap-2">
              <span>Trạng thái kết nối ShopAIKey (Backend-only)</span>
              <div className="flex items-center gap-1.5">
                {statusData && (
                  <Badge variant={statusData.apiKeyConfigured ? "default" : "destructive"}>
                    {statusData.apiKeyConfigured ? "API Key: Đã cấu hình" : "API Key: Chưa cấu hình"}
                  </Badge>
                )}
                <Badge
                  variant={
                    connectionState.status === "ok"
                      ? "default"
                      : connectionState.status === "error"
                        ? "destructive"
                        : "outline"
                  }
                >
                  {connectionState.status === "ok"
                    ? "Kết nối: OK"
                    : connectionState.status === "error"
                      ? "Kết nối: Lỗi"
                      : "Kết nối: Chưa test"}
                </Badge>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {statusData ? (
              <div className="grid gap-2 sm:grid-cols-2 font-mono">
                <div className="rounded border bg-background p-2.5">
                  <span className="text-muted-foreground block">API Key (masked)</span>
                  <span className="font-semibold">{statusData.maskedApiKey}</span>
                </div>
                <div className="rounded border bg-background p-2.5">
                  <span className="text-muted-foreground block">Base URL</span>
                  <span className="font-semibold">{statusData.baseUrl}</span>
                </div>
                <div className="rounded border bg-background p-2.5">
                  <span className="text-muted-foreground block">Model đang dùng</span>
                  <span className="font-semibold">
                    {selectedModel === "auto"
                      ? `auto${recommendedModelId || statusData.cachedSelectedModel ? ` -> ${recommendedModelId || statusData.cachedSelectedModel}` : ""}`
                      : selectedModel}
                  </span>
                </div>
                <div className="rounded border bg-background p-2.5">
                  <span className="text-muted-foreground block">
                    Timeout · MaxOut · Temp · Retries
                  </span>
                  <span className="font-semibold">
                    {Math.round(statusData.timeoutMs / 1000)}s · {statusData.maxOutputTokens} tok ·{" "}
                    {statusData.temperature} · retry={statusData.maxRetries}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground">Đang tải trạng thái backend...</p>
            )}

            {connectionState.status !== "idle" && (
              <div
                className={`rounded-md border p-3 text-xs flex items-start gap-2 ${
                  connectionState.status === "ok"
                    ? "border-success/40 bg-success/10 text-foreground"
                    : "border-destructive/40 bg-destructive/10 text-destructive"
                }`}
              >
                {connectionState.status === "ok" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <p className="font-medium leading-relaxed">
                  {connectionState.httpStatus ? `HTTP ${connectionState.httpStatus} · ` : ""}
                  {connectionState.latencyMs !== undefined ? `${connectionState.latencyMs}ms · ` : ""}
                  {connectionState.message}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-paper lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Cấu hình Model &amp; Chế độ Chat</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="playground-model-select" className="text-xs">
                Chọn Model (không gọi AI khi đổi model)
              </Label>
              <select
                id="playground-model-select"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-xs font-mono"
              >
                <option value="auto">
                  auto (Ưu tiên Flash-Lite / Flash ổn định
                  {recommendedModelId ? ` -> ${recommendedModelId}` : ""})
                </option>
                {eligibleModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} ({m.displayName}) {m.eligibleForAuto ? "[Tiết kiệm]" : "[Thủ công]"}
                  </option>
                ))}
              </select>
              {selectionReason && (
                <p className="text-[11px] text-muted-foreground leading-relaxed">{selectionReason}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Chế độ gửi hội thoại</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setChatMode("single")}
                  className={`rounded-md border px-3 py-2 text-left transition-colors ${
                    chatMode === "single"
                      ? "border-primary bg-primary/10 text-primary font-semibold"
                      : "bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span className="block">Single Turn</span>
                  <span className="text-[10px] font-normal">Chỉ gửi câu hiện tại</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChatMode("conversation")}
                  className={`rounded-md border px-3 py-2 text-left transition-colors ${
                    chatMode === "conversation"
                      ? "border-primary bg-primary/10 text-primary font-semibold"
                      : "bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span className="block">Conversation</span>
                  <span className="text-[10px] font-normal">
                    Giới hạn {maxHistoryTurns} lượt gần nhất
                  </span>
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={includeDebug}
                onChange={(e) => setIncludeDebug(e.target.checked)}
                className="rounded border"
              />
              Ghi nhận Debug request/response đã ẩn API key
            </label>
          </CardContent>
        </Card>
      </div>

      {/* Main Workspace: Dataset Topic Picker (Left) + Chat AI Area (Right) */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Dataset Topic & Static Prompt Templates */}
        <Card className="bg-paper lg:col-span-5 flex flex-col">
          <CardHeader className="pb-3 border-b hairline">
            <CardTitle className="text-base flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-primary" />
              Đề luyện viết từ Dataset ({topicsData?.pagination.total ?? 0})
            </CardTitle>
            <div className="mt-2 flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[150px]">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={topicSearch}
                  onChange={(e) => {
                    setTopicSearch(e.target.value);
                    setTopicPage(1);
                  }}
                  placeholder="Tìm đề viết tiếng Anh..."
                  className="pl-8 h-8 text-xs bg-background"
                />
              </div>
              <select
                aria-label="Lọc Task"
                value={topicTaskFilter}
                onChange={(e) => {
                  setTopicTaskFilter(e.target.value);
                  setTopicPage(1);
                }}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="">Tất cả Task</option>
                <option value="1">Task 1</option>
                <option value="2">Task 2</option>
              </select>
            </div>
          </CardHeader>

          <CardContent className="p-3 space-y-3 flex-1">
            {topicsLoading ? (
              <p className="text-xs text-muted-foreground p-2">Đang tải đề từ dataset...</p>
            ) : topicsData?.items.length ? (
              <>
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {topicsData.items.map((item) => {
                    const isSelected = item.id === activeTopicId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedTopicId(item.id)}
                        className={`w-full text-left rounded-md border p-2.5 transition-colors ${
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
                          <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                            ≥{item.minWords}w
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-foreground">{item.topic}</p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                          {item.prompt}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-1 border-t hairline text-xs">
                  <span className="text-muted-foreground font-mono">
                    Trang {topicsData.pagination.page}/{topicsData.pagination.totalPages}
                  </span>
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={topicPage <= 1}
                      onClick={() => setTopicPage((p) => Math.max(1, p - 1))}
                    >
                      Trước
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={topicPage >= topicsData.pagination.totalPages}
                      onClick={() => setTopicPage((p) => p + 1)}
                    >
                      Sau
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground p-2">
                Không tìm thấy đề phù hợp trong dataset.
              </p>
            )}

            {/* Selected Topic Detail & Static Prompt Templates */}
            {activeTopic && (
              <div className="rounded-md border bg-background p-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="eyebrow">
                    Task {activeTopic.task} · {activeTopic.questionType}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleInsertTopicIntoChat}
                    className="h-7 text-xs gap-1"
                  >
                    <Sparkles className="h-3 w-3" />
                    Chèn đề vào ô chat
                  </Button>
                </div>
                <p className="leading-relaxed text-foreground">{activeTopic.prompt}</p>
                {activeTopic.bulletPoints && activeTopic.bulletPoints.length > 0 && (
                  <ul className="list-disc pl-4 text-[11px] text-muted-foreground space-y-0.5">
                    {activeTopic.bulletPoints.map((bp, idx) => (
                      <li key={idx}>{bp}</li>
                    ))}
                  </ul>
                )}
                {activeTopic.figure && (
                  <TaskFigure figure={activeTopic.figure} topic={activeTopic.topic} />
                )}

                {sampleEssaysData?.items && sampleEssaysData.items.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {sampleEssaysData.items.slice(0, 2).map((sample, idx) => (
                      <Button
                        key={sample.id}
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDraftExcerpt(sample.essay)}
                        className="h-7 text-[11px] gap-1"
                      >
                        <FileText className="h-3 w-3" />
                        Nạp bài mẫu #{idx + 1} ({sample.wordCount} từ)
                      </Button>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5 pt-1 border-t hairline">
                  <Label htmlFor="playground-draft-excerpt" className="text-[11px]">
                    Bài viết / đoạn văn mẫu dùng cho prompt tĩnh (tùy chọn)
                  </Label>
                  <Textarea
                    id="playground-draft-excerpt"
                    rows={3}
                    value={draftExcerpt}
                    onChange={(e) => setDraftExcerpt(e.target.value)}
                    placeholder="Dán đoạn văn hoặc nạp bài mẫu từ dataset để ghép vào prompt kiểm thử..."
                    className="text-xs bg-paper"
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {STATIC_PROMPT_TEMPLATES.map((tpl) => (
                      <Button
                        key={tpl.id}
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleApplyTemplate(tpl.id)}
                        className="h-7 text-[11px]"
                      >
                        {tpl.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={attachTopicContext}
                    onChange={(e) => setAttachTopicContext(e.target.checked)}
                    className="rounded border"
                  />
                  Tự động đính kèm đề bài đang chọn khi gửi chat (nếu chưa có trong tin nhắn)
                </label>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right: Chat Area + Technical Telemetry + Debug */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <Card className="bg-paper flex flex-col">
            <CardHeader className="pb-3 border-b hairline flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <Bot className="h-4 w-4 text-primary" />
                  Hội thoại kiểm thử AI
                </CardTitle>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Enter để gửi · Shift + Enter để xuống dòng · Không tự gọi AI khi gõ hoặc đổi
                  model.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setMessages([]);
                  setShowDebugPanel(false);
                }}
                disabled={messages.length === 0 || isSending}
                className="gap-1.5 text-xs"
              >
                <Eraser className="h-3.5 w-3.5" />
                Xóa cuộc trò chuyện
              </Button>
            </CardHeader>

            {/* Message Thread */}
            <CardContent className="p-4 space-y-4">
              <div className="min-h-[340px] max-h-[520px] overflow-y-auto space-y-4 pr-1">
                {messages.length === 0 ? (
                  <div className="h-[320px] flex flex-col items-center justify-center text-center px-4 text-muted-foreground space-y-2">
                    <MessageSquare className="h-8 w-8 opacity-40" />
                    <p className="text-sm font-medium text-foreground">
                      Sẵn sàng kiểm thử ShopAIKey Gemini API
                    </p>
                    <p className="text-xs max-w-md leading-relaxed">
                      Hãy bấm &ldquo;Kiểm tra kết nối&rdquo; để lấy danh sách model, hoặc nhập câu
                      hỏi / chọn đề viết ở cột bên trái để bắt đầu chat. Chưa có token nào bị tiêu
                      tốn cho tới khi bạn bấm Gửi.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === "user" ? "items-end" : "items-start"
                      }`}
                    >
                      <div
                        className={`max-w-[92%] rounded-lg border px-3.5 py-2.5 text-sm leading-relaxed ${
                          msg.role === "user"
                            ? "bg-primary text-primary-foreground border-primary"
                            : msg.metrics && !msg.metrics.ok
                              ? "bg-destructive/10 text-destructive border-destructive/40"
                              : "bg-background text-foreground"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-[11px] opacity-80 mb-1 font-mono">
                          {msg.role === "user" ? (
                            <>
                              <UserIcon className="h-3 w-3" />
                              <span>Bạn</span>
                            </>
                          ) : (
                            <>
                              <Bot className="h-3 w-3" />
                              <span>
                                {msg.metrics?.ok ? msg.metrics.model : "Lỗi phản hồi AI"}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                      </div>

                      {/* Technical Telemetry Strip for every AI response / error */}
                      {msg.role === "assistant" && msg.metrics && (
                        <div className="mt-1.5 w-full max-w-[92%] rounded-md border bg-muted/40 p-2 font-mono text-[11px] space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={msg.metrics.ok ? "default" : "destructive"}
                              className="text-[10px] h-5"
                            >
                              {msg.metrics.ok ? "Thành công" : "Thất bại"}
                            </Badge>
                            <Badge variant="outline" className="text-[10px] h-5">
                              Model: {msg.metrics.model}
                            </Badge>
                            <Badge variant="outline" className="text-[10px] h-5">
                              HTTP: {msg.metrics.httpStatus ?? "N/A"}
                            </Badge>
                            <Badge variant="outline" className="text-[10px] h-5">
                              Finish: {msg.metrics.finishReason}
                            </Badge>
                            <Badge variant="outline" className="text-[10px] h-5">
                              Calls: {msg.metrics.generateContentCalls}
                            </Badge>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[10px]">
                            <div className="rounded border bg-background px-2 py-1">
                              <span className="text-muted-foreground block">Latency</span>
                              <span className="font-semibold">
                                {msg.metrics.latencyMs}ms ({(msg.metrics.latencyMs / 1000).toFixed(2)}s)
                              </span>
                            </div>
                            <div className="rounded border bg-background px-2 py-1">
                              <span className="text-muted-foreground block">Input Tok</span>
                              <span className="font-semibold">
                                {msg.metrics.usage ? msg.metrics.usage.promptTokenCount : "—"}
                              </span>
                            </div>
                            <div className="rounded border bg-background px-2 py-1">
                              <span className="text-muted-foreground block">Output Tok</span>
                              <span className="font-semibold">
                                {msg.metrics.usage ? msg.metrics.usage.candidatesTokenCount : "—"}
                              </span>
                            </div>
                            <div className="rounded border bg-background px-2 py-1">
                              <span className="text-muted-foreground block">Total Tok</span>
                              <span className="font-semibold">
                                {msg.metrics.usage ? msg.metrics.usage.totalTokenCount : "—"}
                              </span>
                            </div>
                            <div className="rounded border bg-background px-2 py-1">
                              <span className="text-muted-foreground block">Thinking Tok</span>
                              <span className="font-semibold">
                                {msg.metrics.usage ? msg.metrics.usage.thoughtsTokenCount : "—"}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}

                {isSending && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono px-2">
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    Đang gửi request tới NestJS → ShopAIKey...
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Input Box */}
              <div className="border-t hairline pt-3 space-y-2">
                <Textarea
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={handleChatKeyDown}
                  rows={4}
                  disabled={isSending}
                  placeholder="Nhập tin nhắn để chat với Gemini (Enter gửi, Shift+Enter xuống dòng)..."
                  className="bg-background text-sm leading-relaxed resize-y"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`font-mono text-[11px] ${
                      chatInput.length > maxMessageChars
                        ? "text-destructive font-semibold"
                        : "text-muted-foreground"
                    }`}
                  >
                    {chatInput.length} / {maxMessageChars} ký tự
                  </span>
                  <Button
                    type="button"
                    onClick={() => void handleSend()}
                    disabled={isSending || !chatInput.trim() || chatInput.length > maxMessageChars}
                    className="gap-2"
                  >
                    {isSending ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang xử lý...
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" />
                        Gửi tin nhắn
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Optional Sanitized Debug Drawer */}
          {latestDebugMessage?.debug && (
            <Card className="bg-paper">
              <CardHeader className="py-3">
                <button
                  type="button"
                  onClick={() => setShowDebugPanel((v) => !v)}
                  className="flex w-full items-center justify-between text-left text-xs font-mono font-semibold"
                >
                  <span className="inline-flex items-center gap-2">
                    <Bug className="h-3.5 w-3.5 text-primary" />
                    Debug Request / Response (đã loại bỏ API key &amp; header nhạy cảm)
                  </span>
                  {showDebugPanel ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
              </CardHeader>
              {showDebugPanel && (
                <CardContent className="pt-0 space-y-3 text-[11px] font-mono">
                  <div>
                    <p className="text-muted-foreground mb-1">
                      Endpoint: {latestDebugMessage.debug.endpoint}
                    </p>
                    <p className="text-muted-foreground mb-1">Request Body:</p>
                    <pre className="rounded border bg-background p-2.5 overflow-x-auto max-h-56">
                      {JSON.stringify(latestDebugMessage.debug.requestBody, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-1">Response Summary:</p>
                    <pre className="rounded border bg-background p-2.5 overflow-x-auto max-h-56">
                      {JSON.stringify(latestDebugMessage.debug.responseBody, null, 2)}
                    </pre>
                  </div>
                </CardContent>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
