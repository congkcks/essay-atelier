import { IconTooltip } from "@/components/IconButton";
import { promptHeading } from "@/lib/prompt-display";
import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Loader2,
  Maximize2,
  Minimize2,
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
import { TaskFigure } from "@/components/TaskFigure";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  apiFetch,
  apiStreamPost,
  ERROR_CODE_META,
  type LocalAnalysisResult,
  type SubmissionRecord,
  type WritingPromptItem,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { countWords, formatClock } from "@/lib/scoring";

export const Route = createFileRoute("/write")({
  validateSearch: (search: Record<string, unknown>) => ({
    promptId: typeof search["promptId"] === "string" ? search["promptId"] : undefined,
    fromSubmission:
      typeof search["fromSubmission"] === "string" ? search["fromSubmission"] : undefined,
    task: typeof search["task"] === "string" ? search["task"] : undefined,
    module: typeof search["module"] === "string" ? search["module"] : undefined,
    mode: typeof search["mode"] === "string" ? search["mode"] : undefined,
    continue: typeof search["continue"] === "string" ? search["continue"] : undefined,
  }),
  component: WritePage,
});

const STORAGE_PREFIX = "margin_draft_v1_";

function findLatestLocalDraft(): { promptId: string; content: string; savedAt: number } | null {
  try {
    let best: { promptId: string; content: string; savedAt: number } | null = null;
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(STORAGE_PREFIX)) continue;
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { content?: string; savedAt?: number };
      if (!parsed.content?.trim()) continue;
      const savedAt = Number(parsed.savedAt ?? 0);
      if (!best || savedAt > best.savedAt) {
        best = {
          promptId: k.slice(STORAGE_PREFIX.length),
          content: parsed.content,
          savedAt,
        };
      }
    }
    return best;
  } catch {
    return null;
  }
}

function WritePage() {
  const {
    promptId: searchPromptId,
    fromSubmission,
    task: searchTask,
    module: searchModule,
    mode: searchMode,
    continue: continueFlag,
  } = Route.useSearch();
  const navigate = useNavigate();
  const { user } = useAuth();

  const isFreeMode = searchMode === "free";

  // Continue latest draft if ?continue=1
  const { data: latestDraftsData } = useQuery({
    queryKey: ["drafts", "latest-continue", user?.id],
    queryFn: () => apiFetch<{ items: Array<{ promptId: string }> }>("/api/drafts"),
    enabled: Boolean(continueFlag === "1" && !searchPromptId && user),
    staleTime: 10_000,
  });

  const localContinuePromptId =
    continueFlag === "1" && !searchPromptId && typeof window !== "undefined"
      ? findLatestLocalDraft()?.promptId
      : undefined;

  const resolvedContinueId = latestDraftsData?.items?.[0]?.promptId || localContinuePromptId;

  // Fetch default prompt list filtered by task/module when promptId is not provided
  const fallbackParams = new URLSearchParams({ limit: "6" });
  if (searchTask) fallbackParams.set("task", searchTask);
  if (searchModule) fallbackParams.set("examModule", searchModule);

  const { data: fallbackList } = useQuery({
    queryKey: ["topics", "first", fallbackParams.toString()],
    queryFn: () =>
      apiFetch<{ items: WritingPromptItem[] }>(`/api/topics?${fallbackParams.toString()}`),
    enabled: !searchPromptId && !isFreeMode && !resolvedContinueId,
    staleTime: 120_000,
  });

  const [freePromptId] = useState(() => `custom-free-${Date.now()}`);
  const activePromptId = isFreeMode
    ? freePromptId
    : searchPromptId || resolvedContinueId || fallbackList?.items?.[0]?.id || "";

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
      >(`/api/topics/${activePromptId}?view=editor`),
    enabled: Boolean(activePromptId && !isFreeMode),
  });

  const { data: parentSubData } = useQuery({
    queryKey: ["submissions", "parent", fromSubmission],
    queryFn: () =>
      apiFetch<{ submission: { id: string; content: string; durationSeconds: number } }>(
        `/api/submissions/${fromSubmission}`,
      ),
    enabled: Boolean(fromSubmission && user),
  });

  const [customTitle, setCustomTitle] = useState("Bài viết tự do (Free Writing)");
  const [customPromptText, setCustomPromptText] = useState(
    "Write an essay discussing an issue or argument of your choice in academic English.",
  );
  const [customTask, setCustomTask] = useState<1 | 2>(2);

  const [content, setContent] = useState("");
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerMode, setTimerMode] = useState<"exam" | "unlimited">("exam");
  const [isFullscreen, setIsFullscreen] = useState(false);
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
  const [lastSubmitMode, setLastSubmitMode] = useState<"local" | "fast" | "deep">("fast");
  const [preliminaryScores, setPreliminaryScores] = useState<{
    overall: number;
    tr: number;
    cc: number;
    lr: number;
    gra: number;
    elapsedMs?: number;
  } | null>(null);
  const [streamStartAt, setStreamStartAt] = useState<number | null>(null);
  const [streamSeconds, setStreamSeconds] = useState(0);

  const submitLockRef = useRef(false);
  const initializedPromptRef = useRef<string | null>(null);
  const [savingCloud, setSavingCloud] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!activePromptId || (!promptData && !isFreeMode)) return;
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

    const dbDraft = promptData?.draft;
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
  }, [activePromptId, promptData, parentSubData, fromSubmission, isFreeMode]);

  useEffect(() => {
    if (!user || !activePromptId || isFreeMode) return;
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
  }, [user, activePromptId, isFreeMode]);

  useEffect(() => {
    if (!streamStartAt) {
      setStreamSeconds(0);
      return;
    }
    const id = setInterval(() => {
      setStreamSeconds(Number(((Date.now() - streamStartAt) / 1000).toFixed(1)));
    }, 100);
    return () => clearInterval(id);
  }, [streamStartAt]);

  const jobKey =
    user && activePromptId && !isFreeMode
      ? JSON.stringify(["margin:grading", user.id, activePromptId, fromSubmission ?? ""])
      : null;
  const rememberJob = (id: string | null) => {
    if (!jobKey) return;
    try {
      if (id) sessionStorage.setItem(jobKey, id);
      else sessionStorage.removeItem(jobKey);
    } catch {
      /* Storage may be disabled. */
    }
  };

  useEffect(() => {
    if (!jobKey) return;
    try {
      const saved = sessionStorage.getItem(jobKey);
      if (saved) {
        setActiveJobId(saved);
        setJobStatusText("Đang kiểm tra lượt chấm trước…");
      }
    } catch {
      /* Continue without reload recovery. */
    }
    return () => setActiveJobId(null);
  }, [jobKey]);

  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    let delay = 650;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      try {
        const res = await apiFetch<{
          job: { id: string; status: string; submissionId: string; errorMessage?: string | null };
        }>(`/api/jobs/${activeJobId}`);
        if (cancelled) return;

        const st = res.job.status;
        if (st === "completed") {
          rememberJob(null);
          setPreliminaryScores(null);
          setActiveJobId(null);
          setJobStatusText(null);
          setStreamStartAt(null);
          toast.success("Chấm bài hoàn tất!");
          void navigate({
            to: "/results/$submissionId",
            params: { submissionId: res.job.submissionId },
          });
          return;
        }
        if (st === "failed" || st === "uncertain" || st === "cancelled") {
          rememberJob(null);
          setPreliminaryScores(null);
          setActiveJobId(null);
          setJobStatusText(null);
          setStreamStartAt(null);
          setSubmitError(
            res.job.errorMessage || "Quá trình chấm bài gặp sự cố. Bạn có thể thử lại.",
          );
          return;
        }

        setJobStatusText(
          st === "processing" ? "AI đang phân tích bài viết..." : "Đang xếp hàng xử lý...",
        );
        delay = Math.min(2000, Math.round(delay * 1.25));
        timer = setTimeout(poll, delay);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          rememberJob(null);
          setActiveJobId(null);
          setPreliminaryScores(null);
          setJobStatusText(null);
          setSubmitError("Không thể truy cập lượt chấm. Kiểm tra lịch sử trước khi nộp lại.");
          return;
        }
        if (!cancelled) {
          timer = setTimeout(poll, 1800);
        }
      }
    };

    timer = setTimeout(poll, 650);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeJobId, navigate, jobKey]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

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

  // LocalStorage-first autosave ONLY while typing (zero Supabase requests on keystroke!)
  const persistDraft = useCallback(
    (nextText: string, nextSecs: number) => {
      if (!activePromptId) return;
      try {
        localStorage.setItem(
          `${STORAGE_PREFIX}${activePromptId}`,
          JSON.stringify({ content: nextText, elapsedSeconds: nextSecs, savedAt: Date.now() }),
        );
        setLastSavedLabel("Đã lưu local");
      } catch {
        // Ignore storage quota errors
      }
      setIsDirty(false);
    },
    [activePromptId],
  );

  // Explicit cloud save to Supabase only when user actively requests it
  const handleExplicitCloudSave = async () => {
    if (!activePromptId) return;
    persistDraft(content, elapsedSeconds);
    if (!user) {
      toast.success("Đã lưu bản nháp vào trình duyệt (đăng nhập để đồng bộ lên tài khoản).");
      return;
    }
    if (isFreeMode) {
      toast.success("Đã lưu bản nháp vào trình duyệt.");
      return;
    }
    setSavingCloud(true);
    try {
      await apiFetch(`/api/drafts/${activePromptId}`, {
        method: "PUT",
        body: JSON.stringify({
          content,
          wordCount: countWords(content),
          durationSeconds: elapsedSeconds,
        }),
      });
      setLastSavedLabel("Đã lưu lên tài khoản");
      toast.success("Đã lưu bản nháp lên tài khoản!");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Đã lưu local; chưa thể đồng bộ lên server.",
      );
    } finally {
      setSavingCloud(false);
    }
  };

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
    if (!activePromptId || isFreeMode) return;
    setSampleLoading(true);
    try {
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
    if (!activePromptId || submitLockRef.current || isSubmitting || activeJobId) return;

    // Fast client-side guard (<5ms): avoids firing doomed HTTP 400 requests and keeps essay intact
    const currentWords = countWords(content);
    if (!content.trim()) {
      const msg = "Bài viết không được để trống. Hãy viết nội dung trước khi nộp chấm.";
      setSubmitError(msg);
      toast.error(msg);
      return;
    }
    if (currentWords < 30) {
      const msg = `Bài viết hiện có ${currentWords} từ, cần tối thiểu 30 từ để AI đánh giá chính xác.`;
      setSubmitError(msg);
      toast.error(msg);
      return;
    }
    if (currentWords > 1500) {
      const msg = `Bài viết vượt quá giới hạn tối đa 1500 từ (hiện tại ${currentWords} từ).`;
      setSubmitError(msg);
      toast.error(msg);
      return;
    }
    if (isFreeMode && !customPromptText.trim()) {
      const msg = "Vui lòng nhập đề bài cho chế độ Free Writing trước khi chấm.";
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    submitLockRef.current = true;
    setLastSubmitMode(submitMode);
    setIsSubmitting(true);
    setSubmitError(null);
    setPreliminaryScores(null);
    setStreamStartAt(Date.now());
    setJobStatusText(
      submitMode === "local"
        ? "Đang phân tích và lưu bài viết..."
        : "Đang kiểm tra dữ liệu và gửi bài tới AI...",
    );

    const payload = {
      promptId: activePromptId,
      content,
      mode: submitMode,
      durationSeconds: elapsedSeconds,
      ...(fromSubmission?.trim() ? { parentSubmissionId: fromSubmission.trim() } : {}),
      ...(isFreeMode
        ? {
            customPrompt: {
              title: customTitle.trim() || "Bài viết tự do",
              prompt: customPromptText.trim() || "Free writing essay",
              task: customTask,
              minWords: customTask === 1 ? 150 : 250,
            },
          }
        : {}),
    };

    let streamCompleted = false;
    let streamJobId: string | null = null;
    try {
      await apiStreamPost("/api/grading/submit-stream", payload, (event, data) => {
        if (streamCompleted) return;
        if (event === "job" && typeof data["jobId"] === "string") {
          streamJobId = data["jobId"];
          rememberJob(streamJobId);
        } else if (event === "progress") {
          const label = typeof data["label"] === "string" ? data["label"] : null;
          if (label) setJobStatusText(label);
        } else if (event === "local_analysis" && data["localAnalysis"]) {
          setLocalResult(data["localAnalysis"] as LocalAnalysisResult);
        } else if (event === "preliminary_scores" && data["scores"]) {
          const sc = data["scores"] as {
            overall: number;
            tr: number;
            cc: number;
            lr: number;
            gra: number;
          };
          setPreliminaryScores({
            ...sc,
            elapsedMs: typeof data["elapsedMs"] === "number" ? data["elapsedMs"] : undefined,
          });
          setJobStatusText("Điểm Band tạm thời đã sẵn sàng — đang hoàn tất nhận xét chi tiết...");
        } else if (event === "deduplicated" && typeof data["jobId"] === "string") {
          streamCompleted = true;
          rememberJob(data["jobId"]);
          setActiveJobId(data["jobId"]);
          setJobStatusText("Bài viết này đang được xử lý (đang đồng bộ tiến trình hiện có)...");
        } else if (event === "completed" && data["submission"]) {
          streamCompleted = true;
          rememberJob(null);
          const sub = data["submission"] as SubmissionRecord;
          setIsDirty(false);
          setStreamStartAt(null);
          setJobStatusText(null);
          // Pre-populate result query cache so /results/$submissionId renders instantaneously (0ms)
          queryClient.setQueryData(["submission", sub.id], {
            submission: sub,
            prompt: data["prompt"] ?? promptData ?? null,
            revisions: Array.isArray(data["revisions"]) ? data["revisions"] : [],
          });
          const elapsedSec =
            typeof data["elapsedMs"] === "number" ? (data["elapsedMs"] / 1000).toFixed(1) : null;
          toast.success(
            data["cacheHit"]
              ? "Trùng bài đã chấm — trả kết quả từ cache (0 token AI)!"
              : submitMode === "local"
                ? "Đã lưu kết quả phân tích cục bộ!"
                : elapsedSec
                  ? `Chấm bài hoàn tất trong ${elapsedSec}s!`
                  : "Chấm bài hoàn tất!",
          );
          void navigate({
            to: "/results/$submissionId",
            params: { submissionId: sub.id },
          });
        } else if (event === "error") {
          streamJobId = null;
          rememberJob(null);
          const msg =
            typeof data["message"] === "string"
              ? data["message"]
              : "Quá trình chấm bài gặp sự cố. Bạn có thể thử lại.";
          throw new ApiError(
            typeof data["status"] === "number" ? data["status"] : 500,
            msg,
            typeof data["code"] === "string" ? data["code"] : undefined,
            data,
          );
        }
      });

      if (!streamCompleted) {
        if (streamJobId) {
          // Stream disconnected early after backend job was created -> recover existing job cleanly
          setActiveJobId(streamJobId);
          setJobStatusText("Mất kết nối luồng — đang tự động lấy lại kết quả bài chấm hiện có...");
          return;
        }
        throw new Error("Luồng phản hồi kết thúc trước khi nhận được kết quả chấm bài.");
      }
    } catch (err) {
      if (streamCompleted) return;
      if (streamJobId) {
        setActiveJobId(streamJobId);
        setJobStatusText("Đang kết nối lại với lượt chấm hiện tại…");
        return;
      }
      setPreliminaryScores(null);
      const msg = err instanceof Error ? err.message : "Không thể nộp bài. Vui lòng thử lại.";
      setSubmitError(msg);
      setJobStatusText(null);
      setStreamStartAt(null);
      toast.error(msg);
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const words = countWords(content);
  const minWords = isFreeMode
    ? customTask === 1
      ? 150
      : 250
    : (promptData?.minWords ?? (promptData?.task === 1 ? 150 : 250));
  const targetSecs =
    (isFreeMode ? (customTask === 1 ? 20 : 40) : (promptData?.timeLimitMinutes ?? 40)) * 60;
  const displayClockSecs = timerMode === "exam" ? targetSecs - elapsedSeconds : elapsedSeconds;
  const belowRecommended = words > 0 && words < minWords;

  const promptPane = (
    <div className="space-y-4">
      {isFreeMode ? (
        <Card className="bg-paper">
          <CardHeader className="pb-3">
            <span className="eyebrow">Chế độ tự do · Free Writing</span>
            <CardTitle className="font-serif text-xl">Tự nhập đề bài hoặc chủ đề</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={customTask === 1 ? "default" : "outline"}
                onClick={() => setCustomTask(1)}
              >
                Task 1 (≥150 từ)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={customTask === 2 ? "default" : "outline"}
                onClick={() => setCustomTask(2)}
              >
                Task 2 (≥250 từ)
              </Button>
            </div>
            <Input
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Tiêu đề ngắn..."
              className="bg-background"
            />
            <Textarea
              rows={5}
              value={customPromptText}
              onChange={(e) => setCustomPromptText(e.target.value)}
              placeholder="Nhập đề bài tiếng Anh của bạn..."
              className="bg-background"
            />
          </CardContent>
        </Card>
      ) : promptLoading ? (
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
            <CardTitle className="font-serif text-xl">{promptHeading(promptData)}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p className="leading-relaxed text-foreground whitespace-pre-line">
              {promptData.prompt}
            </p>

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
            Chưa có đề bài khả dụng. Hãy chọn đề bài từ thư viện.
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

      {localResult && (
        <Card className="bg-paper">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-semibold">Phân tích bài viết</CardTitle>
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
  );

  const editorPane = (
    <div className="flex h-full min-w-0 flex-1 flex-col rounded-xl border bg-paper p-4 paper-shadow sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b hairline pb-3">
        <div className="flex items-center gap-1">
          <IconTooltip label="Hoàn tác">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Hoàn tác"
              aria-label="Hoàn tác"
            >
              <Undo2 className="h-4 w-4" />
            </Button>
          </IconTooltip>
          <IconTooltip label="Làm lại">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Làm lại"
              aria-label="Làm lại"
            >
              <Redo2 className="h-4 w-4" />
            </Button>
          </IconTooltip>
          <IconTooltip label={isFullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
              aria-label={isFullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </Button>
          </IconTooltip>
        </div>

        <label className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
          Chế độ AI
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as "fast" | "deep")}
            disabled={Boolean(activeJobId || isSubmitting)}
            className="h-8 max-w-full rounded-md border bg-background px-2.5 text-xs font-medium"
          >
            <option value="fast">Chấm nhanh</option>
            <option value="deep">Phân tích chuyên sâu</option>
          </select>
        </label>
      </div>

      {belowRecommended && (
        <div className="mb-3 flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Bài viết hiện có <strong>{words} từ</strong>, ngắn hơn mức khuyến nghị IELTS (
            <strong>{minWords} từ</strong>). Bạn vẫn có thể nộp bài (tối thiểu 30 từ), nhưng điểm
            Task Achievement/Response có thể bị ảnh hưởng.
          </span>
        </div>
      )}

      <textarea
        aria-label="Khung soạn thảo bài viết tiếng Anh"
        value={content}
        onChange={(e) => handleTextChange(e.target.value)}
        placeholder="Bắt đầu viết bài tiếng Anh tại đây…"
        spellCheck={false}
        className="min-h-[320px] scroll-mt-20 focus-visible:outline-primary focus-visible:outline-offset-4 w-full flex-1 resize-y bg-transparent font-serif text-[17px] editor-lines text-foreground placeholder:text-muted-foreground/60 sm:min-h-[420px]"
      />

      {submitError && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{submitError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 border-destructive/40 bg-background text-xs text-foreground hover:bg-destructive/10"
            disabled={isSubmitting || Boolean(activeJobId)}
            onClick={() => void handleSubmit(lastSubmitMode)}
          >
            Thử lại
          </Button>
        </div>
      )}

      {(isSubmitting || activeJobId) && jobStatusText && (
        <div className="mt-3 space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3.5 text-xs">
          <div role="status" className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-primary font-medium">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span>{jobStatusText}</span>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">
              {streamSeconds > 0 ? `${streamSeconds.toFixed(1)}s` : "Đang kết nối..."}
            </span>
          </div>

          {preliminaryScores ? (
            <div className="space-y-1.5 pt-1">
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                <div className="col-span-4 sm:col-span-1 rounded-md bg-primary px-2.5 py-2 text-primary-foreground text-center">
                  <span className="block text-[10px] uppercase opacity-80">Band (Tạm thời)</span>
                  <span className="font-mono text-lg font-semibold">
                    {preliminaryScores.overall.toFixed(1)}
                  </span>
                </div>
                {[
                  { label: promptData?.task === 1 ? "TA" : "TR", val: preliminaryScores.tr },
                  { label: "CC", val: preliminaryScores.cc },
                  { label: "LR", val: preliminaryScores.lr },
                  { label: "GRA", val: preliminaryScores.gra },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="rounded-md border bg-background px-2.5 py-2 text-center"
                  >
                    <span className="block text-[10px] text-muted-foreground">{s.label}</span>
                    <span className="font-mono text-base font-semibold text-primary">
                      {s.val.toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Điểm có thể thay đổi khi phần nhận xét hoàn tất.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-md" />
              ))}
            </div>
          )}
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

          {user && !isFreeMode && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={savingCloud || !content.trim()}
              onClick={() => void handleExplicitCloudSave()}
              className="gap-1.5"
            >
              <Save className="h-3.5 w-3.5" />
              {savingCloud ? "Đang lưu..." : "Lưu nháp lên tài khoản"}
            </Button>
          )}

          {user && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isSubmitting || Boolean(activeJobId) || !content.trim()}
              onClick={() => void handleSubmit("local")}
            >
              Lưu bài (0 AI)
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
  );

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 overflow-y-auto bg-background px-4 py-4 sm:px-6"
          : "mx-auto max-w-7xl px-4 py-6 sm:px-6"
      }
    >
      {/* Top Workspace Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-4">
        <div className="min-w-0 space-y-2">
          <h1 className="font-serif text-base font-semibold">
            {isFreeMode
              ? "Viết tự do"
              : promptData
                ? promptHeading(promptData)
                : "Phòng luyện viết"}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to="/topics">Đổi đề bài</Link>
            </Button>
            {!isFreeMode && (
              <Button variant="ghost" size="sm" asChild>
                <Link to="/write" search={{ mode: "free" }}>
                  Viết tự do
                </Link>
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Chế độ đồng hồ"
            value={timerMode}
            onChange={(e) => setTimerMode(e.target.value as "exam" | "unlimited")}
            className="h-8 rounded-md border bg-paper px-2 text-xs"
          >
            <option value="exam">Mô phỏng thi ({Math.round(targetSecs / 60)}p)</option>
            <option value="unlimited">Luyện tập không giới hạn</option>
          </select>

          <div className="flex items-center gap-1.5 rounded-md border bg-paper px-3 py-1 font-mono text-xs">
            <Clock className="h-3.5 w-3.5 text-muted-foreground" />
            <span
              className={
                timerMode === "exam" && displayClockSecs < 0 ? "text-destructive font-semibold" : ""
              }
            >
              {formatClock(displayClockSecs)}
            </span>
            <IconTooltip label={timerRunning ? "Tạm dừng đồng hồ" : "Chạy đồng hồ"}>
              <button
                type="button"
                onClick={() => setTimerRunning((v) => !v)}
                className="ml-1 grid size-8 place-items-center rounded-md text-primary hover:bg-secondary"
                title={timerRunning ? "Tạm dừng đồng hồ" : "Chạy đồng hồ"}
                aria-label={timerRunning ? "Tạm dừng đồng hồ" : "Chạy đồng hồ"}
              >
                {timerRunning ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
              </button>
            </IconTooltip>
            <IconTooltip label={"Đặt lại đồng hồ"}>
              <button
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setElapsedSeconds(0);
                }}
                className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-secondary"
                title="Đặt lại đồng hồ"
                aria-label="Đặt lại đồng hồ"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </IconTooltip>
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

      {/* Desktop: Resizable Split Pane */}
      <div className="mt-6 hidden lg:block">
        <ResizablePanelGroup orientation="horizontal" className="min-h-[620px] gap-4">
          <ResizablePanel defaultSize={42} minSize={28}>
            <div className="pr-2 h-full overflow-y-auto">{promptPane}</div>
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel defaultSize={58} minSize={35}>
            <div className="pl-2 h-full">{editorPane}</div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {/* Mobile: Tabbed Layout */}
      <div className="mt-5 lg:hidden">
        <Tabs defaultValue="write">
          <TabsList className="grid w-full grid-cols-2 mb-4">
            <TabsTrigger value="prompt">Đề bài &amp; Gợi ý</TabsTrigger>
            <TabsTrigger value="write">Viết bài ({words} từ)</TabsTrigger>
          </TabsList>
          <TabsContent value="prompt">{promptPane}</TabsContent>
          <TabsContent value="write">{editorPane}</TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
