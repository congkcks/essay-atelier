import { useCommit } from "@/lib/auth-trace";
import { IconTooltip } from "@/components/IconButton";
import { promptHeading } from "@/lib/prompt-display";
import { lazy, Suspense, useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  FileEdit,
  Search,
  Shuffle,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, apiFetch, type WritingPromptItem } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBand } from "@/lib/scoring";

const TaskFigure = lazy(() =>
  import("@/components/TaskFigure").then((m) => ({ default: m.TaskFigure })),
);

export const Route = createFileRoute("/topics")({
  validateSearch: (search: Record<string, unknown>) => ({
    task: typeof search["task"] === "string" ? search["task"] : undefined,
    examModule: typeof search["examModule"] === "string" ? search["examModule"] : undefined,
    questionType: typeof search["questionType"] === "string" ? search["questionType"] : undefined,
    topic: typeof search["topic"] === "string" ? search["topic"] : undefined,
    cefrLevel: typeof search["cefrLevel"] === "string" ? search["cefrLevel"] : undefined,
    status: typeof search["status"] === "string" ? search["status"] : undefined,
    view: typeof search["view"] === "string" ? search["view"] : undefined,
    search: typeof search["search"] === "string" ? search["search"] : undefined,
  }),
  component: TopicsPage,
});

const LOCAL_BOOKMARKS_KEY = "margin_local_bookmarks_v1";

function loadLocalBookmarks(): string[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveLocalBookmarks(ids: string[]) {
  try {
    window.localStorage.setItem(LOCAL_BOOKMARKS_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage error
  }
}

function TopicsPage() {
  useCommit("topics");
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const searchParams = Route.useSearch();

  const [search, setSearch] = useState(searchParams.search ?? "");
  const [task, setTask] = useState<string>(searchParams.task ?? "");
  const [examModule, setExamModule] = useState<string>(searchParams.examModule ?? "");
  const [topicFilter, setTopicFilter] = useState<string>(searchParams.topic ?? "");
  const [cefrLevel, setCefrLevel] = useState<string>(searchParams.cefrLevel ?? "");
  const [questionType, setQuestionType] = useState<string>(searchParams.questionType ?? "");
  const [sourceType, setSourceType] = useState<string>("");
  const [sort, setSort] = useState<string>("default");
  const [status, setStatus] = useState<string>(searchParams.status ?? "");
  const [page, setPage] = useState(1);
  const [previewPrompt, setPreviewPrompt] = useState<WritingPromptItem | null>(null);
  const [randomLoading, setRandomLoading] = useState(false);
  const [localBookmarks, setLocalBookmarks] = useState<string[]>(() =>
    typeof window !== "undefined" ? loadLocalBookmarks() : [],
  );

  // Sync URL search params when clicking sidebar links
  useEffect(() => {
    setTask(searchParams.task ?? "");
    setExamModule(searchParams.examModule ?? "");
    setTopicFilter(searchParams.topic ?? "");
    setCefrLevel(searchParams.cefrLevel ?? "");
    setQuestionType(searchParams.questionType ?? "");
    setStatus(searchParams.status ?? "");
    if (searchParams.search !== undefined) setSearch(searchParams.search);
    setPage(1);
  }, [
    searchParams.task,
    searchParams.examModule,
    searchParams.topic,
    searchParams.cefrLevel,
    searchParams.questionType,
    searchParams.status,
    searchParams.search,
  ]);

  const [term, setTerm] = useState(search);
  useEffect(() => {
    if (search === term) return;
    const timer = setTimeout(() => {
      setTerm(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, term]);

  const personalized = Boolean(status && user);
  const queryParams = new URLSearchParams();
  if (term.trim()) queryParams.set("search", term.trim());
  if (task) queryParams.set("task", task);
  if (examModule) queryParams.set("examModule", examModule);
  if (topicFilter) queryParams.set("topic", topicFilter);
  if (cefrLevel) queryParams.set("cefrLevel", cefrLevel);
  if (questionType) queryParams.set("questionType", questionType);
  if (sourceType) queryParams.set("sourceType", sourceType);
  if (sort !== "default") queryParams.set("sort", sort);
  if (status && user) queryParams.set("status", status);
  queryParams.set("page", String(page));
  queryParams.set("limit", "12");

  const { data: metaData } = useQuery({
    queryKey: ["topics", "meta"],
    queryFn: () =>
      apiFetch<{
        counts: { total: number; task1Count: number; task2Count: number; generalCount?: number };
        topics: string[];
        questionTypes: Array<{ questionType: string; task: number }>;
        cefrLevels: string[];
        sourceIds?: string[];
      }>("/api/topics/meta"),
    staleTime: 300_000,
  });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [
      "topics",
      personalized ? "list" : "cards",
      queryParams.toString(),
      personalized ? user?.id : null,
    ],
    queryFn: () =>
      apiFetch<{
        items: WritingPromptItem[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/api/topics${personalized ? "" : "/cards"}?${queryParams.toString()}`),
    staleTime: personalized ? 30_000 : 600_000,
    gcTime: 1800_000,
    refetchOnWindowFocus: false,
    placeholderData: (previous, query) =>
      !personalized && query?.queryKey[1] === "cards" ? previous : undefined,
  });

  const ids = data?.items.map((item) => item.id).join(",");
  const { data: progress, isLoading: progressLoading } = useQuery({
    queryKey: ["topics", "progress", user?.id, ids],
    enabled: Boolean(user && ids && !personalized),
    // apiFetch already tried session refresh. Retrying a final 401 repeats the same refresh.
    retry: (failures, error) =>
      !(error instanceof ApiError && error.status === 401) && failures < 3,
    queryFn: () =>
      apiFetch<Pick<WritingPromptItem, "id" | "userProgress" | "isBookmarked">[]>(
        "/api/topics/progress?ids=" + encodeURIComponent(ids!),
      ),
    staleTime: 30_000,
  });
  const openPreview = async (item: WritingPromptItem) => {
    try {
      const detail = await queryClient.fetchQuery({
        queryKey: ["topics", "preview", item.id],
        queryFn: () =>
          apiFetch<WritingPromptItem>("/api/topics/preview/" + encodeURIComponent(item.id)),
        staleTime: 600_000,
      });
      setPreviewPrompt(detail);
    } catch (err) {
      if (err instanceof Error) toast.error(err.message);
    }
  };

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

  const handleToggleBookmark = async (prompt: WritingPromptItem) => {
    const currentlyBookmarked = Boolean(prompt.isBookmarked || localBookmarks.includes(prompt.id));
    if (user) {
      try {
        if (currentlyBookmarked) {
          await apiFetch(`/api/bookmarks/${prompt.id}`, { method: "DELETE" });
        } else {
          await apiFetch(`/api/bookmarks/${prompt.id}`, { method: "POST" });
        }
        await Promise.all(
          ["list", "progress"].map((key) =>
            queryClient.invalidateQueries({ queryKey: ["topics", key] }),
          ),
        );
        toast.success(
          currentlyBookmarked ? "Đã bỏ khỏi đề yêu thích." : "Đã lưu vào đề yêu thích.",
        );
        return;
      } catch {
        // Fallback to localStorage if DB isn't configured
      }
    }

    const next = currentlyBookmarked
      ? localBookmarks.filter((id) => id !== prompt.id)
      : [...localBookmarks, prompt.id];
    setLocalBookmarks(next);
    saveLocalBookmarks(next);
    toast.success(
      currentlyBookmarked
        ? "Đã bỏ khỏi danh sách yêu thích (trình duyệt)."
        : "Đã lưu đề yêu thích (trình duyệt).",
    );
  };

  const handleRandomPrompt = async () => {
    setRandomLoading(true);
    try {
      const rp = new URLSearchParams();
      if (task) rp.set("task", task);
      if (examModule) rp.set("examModule", examModule);
      if (topicFilter) rp.set("topic", topicFilter);
      if (questionType) rp.set("questionType", questionType);
      if (search.trim()) rp.set("search", search.trim());
      const picked = await apiFetch<WritingPromptItem>(`/api/topics/random?${rp.toString()}`);
      void navigate({ to: "/write", search: { promptId: picked.id } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể chọn đề ngẫu nhiên.");
    } finally {
      setRandomLoading(false);
    }
  };

  const resetFilters = () => {
    setSearch("");
    setTask("");
    setExamModule("");
    setTopicFilter("");
    setCefrLevel("");
    setQuestionType("");
    setSourceType("");
    setSort("default");
    setStatus("");
    setPage(1);
    void navigate({ to: "/topics" });
  };

  const rawItems = (data?.items ?? []).map((item) => ({
    ...item,
    ...progress?.find((p) => p.id === item.id),
  }));
  const displayItems =
    status === "bookmarked" && !user
      ? rawItems.filter((i) => localBookmarks.includes(i.id))
      : rawItems;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b hairline pb-5">
        <div>
          <h1 className="mt-1 font-serif text-3xl font-semibold tracking-tight">
            Thư viện đề luyện viết
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Tìm đề IELTS và tiếng Anh theo chủ đề, dạng bài hoặc mục tiêu luyện tập.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {metaData && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
              <Badge variant="secondary">Tổng: {metaData.counts.total}</Badge>
              <Badge variant="outline">Task 1: {metaData.counts.task1Count}</Badge>
              <Badge variant="outline">Task 2: {metaData.counts.task2Count}</Badge>
              {(metaData.counts.generalCount ?? 0) > 0 && (
                <Badge variant="outline">General: {metaData.counts.generalCount}</Badge>
              )}
            </div>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleRandomPrompt()}
            disabled={randomLoading}
            className="gap-1.5 bg-paper"
          >
            <Shuffle className="h-3.5 w-3.5" />
            Chọn đề ngẫu nhiên
          </Button>
        </div>
      </div>

      {/* View mode contextual pills */}
      {searchParams.view === "category" && metaData?.topics && (
        <div className="rounded-lg border bg-paper p-4 space-y-2">
          <p className="eyebrow">Lọc nhanh theo chủ đề</p>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={!topicFilter ? "default" : "outline"}
              onClick={() => {
                setTopicFilter("");
                setPage(1);
              }}
              className="h-7 text-xs"
            >
              Tất cả
            </Button>
            {metaData.topics.map((t) => (
              <Button
                key={t}
                size="sm"
                variant={topicFilter === t ? "default" : "outline"}
                onClick={() => {
                  setTopicFilter(t);
                  setPage(1);
                }}
                className="h-7 text-xs capitalize"
              >
                {t.replace(/-/g, " ")}
              </Button>
            ))}
          </div>
        </div>
      )}

      {searchParams.view === "type" && metaData?.questionTypes && (
        <div className="rounded-lg border bg-paper p-4 space-y-2">
          <p className="eyebrow">Lọc nhanh theo dạng bài</p>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={!questionType ? "default" : "outline"}
              onClick={() => {
                setQuestionType("");
                setPage(1);
              }}
              className="h-7 text-xs"
            >
              Tất cả dạng bài
            </Button>
            {metaData.questionTypes.map((qt) => (
              <Button
                key={`${qt.task}:${qt.questionType}`}
                size="sm"
                variant={questionType === qt.questionType ? "default" : "outline"}
                onClick={() => {
                  setQuestionType(qt.questionType);
                  setTask(String(qt.task));
                  setPage(1);
                }}
                className="h-7 text-xs"
              >
                {qt.task === 0 ? "General" : `T${qt.task}`} · {qt.questionType}
              </Button>
            ))}
          </div>
        </div>
      )}

      {searchParams.view === "year" && (
        <div className="rounded-lg border bg-paper p-4 text-xs space-y-1.5">
          <p className="eyebrow flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            Phân loại theo năm &amp; Nguồn xác minh
          </p>
          <p className="text-muted-foreground leading-relaxed">
            Hệ thống không tự gán năm thi thật nếu nguồn chưa xác minh. Các đề hiện có thuộc nhóm{" "}
            <strong className="text-foreground">Đề luyện tập chuẩn hóa (synthetic-practice)</strong>{" "}
            và <strong className="text-foreground">Đề tự biên soạn (original-practice)</strong> theo
            giấy phép mở CC-BY-4.0 / CC0-1.0. Bạn có thể lọc theo nguồn dữ liệu ở thanh bộ lọc bên
            dưới.
          </p>
        </div>
      )}

      {/* Filter Bar */}
      <div className="rounded-lg border bg-paper p-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-7">
          <div className="relative col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Tìm đề bài"
              type="search"
              placeholder="Tìm từ khóa, chủ đề, dạng bài..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
              }}
              className="pl-9 bg-background h-11 text-base sm:h-10 sm:text-sm"
            />
          </div>

          <select
            aria-label="Chọn Task"
            value={task}
            onChange={(e) => {
              setTask(e.target.value);
              setPage(1);
            }}
            className="h-9 min-w-0 rounded-md border bg-background px-2.5 text-xs"
          >
            <option value="">Tất cả Task</option>
            <option value="1">IELTS Task 1</option>
            <option value="2">IELTS Task 2</option>
            <option value="0">General English</option>
          </select>

          <select
            aria-label="Chọn Module"
            value={examModule}
            onChange={(e) => {
              setExamModule(e.target.value);
              setPage(1);
            }}
            className="h-9 min-w-0 rounded-md border bg-background px-2.5 text-xs"
          >
            <option value="">Tất cả Module</option>
            <option value="academic">Academic</option>
            <option value="general">General Training</option>
            <option value="academic_or_general">Academic / General</option>
            <option value="general_english">General English</option>
          </select>

          <select
            aria-label="Chọn chủ đề"
            value={topicFilter}
            onChange={(e) => {
              setTopicFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 min-w-0 rounded-md border bg-background px-2.5 text-xs"
          >
            <option value="">Tất cả chủ đề</option>
            {(metaData?.topics ?? []).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            aria-label="Chọn dạng bài"
            value={questionType}
            onChange={(e) => {
              setQuestionType(e.target.value);
              setPage(1);
            }}
            className="h-9 min-w-0 rounded-md border bg-background px-2.5 text-xs"
          >
            <option value="">Tất cả dạng bài</option>
            {Array.from(new Set((metaData?.questionTypes ?? []).map((q) => q.questionType))).map(
              (qt) => (
                <option key={qt} value={qt}>
                  {qt}
                </option>
              ),
            )}
          </select>

          <select
            aria-label="Sắp xếp"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            className="h-9 min-w-0 rounded-md border bg-background px-2.5 text-xs"
          >
            <option value="default">Mặc định</option>
            <option value="min_words_asc">Số từ tăng dần</option>
            <option value="min_words_desc">Số từ giảm dần</option>
            <option value="title">Tiêu đề A–Z</option>
          </select>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="grid w-full grid-cols-2 items-center gap-3 sm:w-auto">
            <select
              aria-label="Nguồn đề"
              value={sourceType}
              onChange={(e) => {
                setSourceType(e.target.value);
                setPage(1);
              }}
              className="h-8 min-w-0 max-w-full rounded-md border bg-background px-2 text-xs"
            >
              <option value="">Tất cả nguồn</option>
              <option value="synthetic_practice">Đề luyện tập tổng hợp (CC-BY)</option>
              <option value="original_practice">Đề tự biên soạn (CC0)</option>
              <option value="verified_exam">Đề thi đã xác minh</option>
            </select>

            <select
              aria-label="Trạng thái luyện tập"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="h-8 min-w-0 max-w-full rounded-md border bg-background px-2 text-xs"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="bookmarked">Đề yêu thích</option>
              {user && (
                <>
                  <option value="unattempted">Chưa làm</option>
                  <option value="in_progress">Đang viết nháp</option>
                  <option value="completed">Đã hoàn thành</option>
                </>
              )}
            </select>
          </div>

          <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
            Xóa bộ lọc
          </Button>
        </div>
      </div>

      {/* Results Grid */}
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-56 w-full rounded-lg" />
          ))}
        </div>
      ) : isError ? (
        <div className="rounded-lg border bg-paper p-10 text-center">
          <p className="text-sm text-destructive">Không thể tải danh sách đề bài.</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      ) : displayItems.length === 0 ? (
        <div className="rounded-lg border bg-paper p-10 text-center text-sm text-muted-foreground">
          Không tìm thấy đề bài phù hợp với bộ lọc hiện tại.
        </div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {displayItems.map((item) => {
              const progress = item.userProgress;
              const isBookmarked = Boolean(item.isBookmarked || localBookmarks.includes(item.id));
              return (
                <Card
                  key={item.id}
                  className="bg-paper transition-colors hover:border-primary/40 flex flex-col"
                >
                  <CardContent className="p-5 flex flex-1 flex-col justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          {item.task === 0 ? "General" : `Task ${item.task}`}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {item.questionType}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {item.sourceType === "verified_exam"
                            ? item.verifiedYear
                              ? `Xác minh ${item.verifiedYear}`
                              : "Đã xác minh"
                            : item.sourceType === "original_practice"
                              ? "Tự biên soạn"
                              : "Luyện tập"}
                        </Badge>
                        <IconTooltip label={isBookmarked ? "Bỏ yêu thích" : "Lưu đề yêu thích"}>
                          <button
                            type="button"
                            disabled={progressLoading}
                            onClick={() => void handleToggleBookmark(item)}
                            title={isBookmarked ? "Bỏ yêu thích" : "Lưu đề yêu thích"}
                            aria-pressed={isBookmarked}
                            className={`ml-auto grid size-9 place-items-center rounded-md transition-colors ${
                              isBookmarked
                                ? "bg-secondary text-primary hover:bg-accent"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {isBookmarked ? (
                              <BookmarkCheck className="size-4" />
                            ) : (
                              <Bookmark className="size-4" />
                            )}
                          </button>
                        </IconTooltip>
                      </div>

                      <h3 className="mt-2.5 font-serif text-base font-semibold text-foreground line-clamp-2">
                        {promptHeading(item)}
                      </h3>
                      {item.cefrLevel !== "Chưa xác định" && (
                        <p className="mt-1 text-xs text-muted-foreground">{item.cefrLevel}</p>
                      )}
                      <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                        {item.prompt}
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground font-mono">
                        <span className="flex items-center gap-1">
                          <Clock className="h-4 w-4" /> {item.timeLimitMinutes} phút ·{" "}
                          {item.minWords}+ từ
                        </span>
                        {progress?.completedCount ? (
                          <span className="inline-flex items-center gap-1 text-success">
                            <CheckCircle2 className="h-3 w-3" />
                            Band {formatBand(progress.bestBand)}
                          </span>
                        ) : progress?.hasDraft ? (
                          <span className="inline-flex items-center gap-1 text-amber-600">
                            <FileEdit className="h-3 w-3" />
                            Nháp ({progress.draftWords}w)
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2 border-t hairline pt-3">
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 text-xs"
                          onClick={() => void openPreview(item)}
                        >
                          Xem đề &amp; mẫu
                        </Button>
                        <Button size="sm" className="flex-1 text-xs gap-1" asChild>
                          <Link to="/write" search={{ promptId: item.id }}>
                            Viết bài <ArrowRight className="h-3 w-3" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {data && data.pagination.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t hairline pt-5 text-sm">
              <span className="text-xs text-muted-foreground font-mono">
                Trang {data.pagination.page} / {data.pagination.totalPages} ({data.pagination.total}{" "}
                đề)
              </span>
              <div className="flex gap-2">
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

      {/* Preview Dialog */}
      <Dialog open={Boolean(previewPrompt)} onOpenChange={(o) => !o && setPreviewPrompt(null)}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-2xl max-h-[85dvh] overflow-y-auto bg-paper">
          {previewPrompt && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">
                    {previewPrompt.task === 0 ? "General Writing" : `Task ${previewPrompt.task}`}
                  </Badge>
                  <Badge variant="outline">{previewPrompt.questionType}</Badge>
                  <Badge variant="outline">
                    {previewPrompt.sourceName || previewPrompt.sourceId} (
                    {previewPrompt.license || "open"})
                  </Badge>
                </div>
                <DialogTitle className="mt-2 font-serif text-xl">
                  {promptHeading(previewPrompt)}
                </DialogTitle>
                <DialogDescription>
                  Khuyến nghị tối thiểu {previewPrompt.minWords} từ ·{" "}
                  {previewPrompt.timeLimitMinutes} phút
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-sm">
                <p className="leading-relaxed text-foreground whitespace-pre-line">
                  {previewPrompt.prompt}
                </p>

                {previewPrompt.bulletPoints && previewPrompt.bulletPoints.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                    {previewPrompt.bulletPoints.map((bp, idx) => (
                      <li key={idx}>{bp}</li>
                    ))}
                  </ul>
                )}

                {previewPrompt.figure && (
                  <Suspense fallback={<Skeleton className="h-48" />}>
                    <TaskFigure figure={previewPrompt.figure} topic={previewPrompt.topic} />
                  </Suspense>
                )}

                {previewPrompt.hintVi && (
                  <div className="rounded-md border bg-secondary/40 p-3 text-xs text-muted-foreground">
                    <strong className="text-foreground">Gợi ý cấu trúc:</strong>{" "}
                    {previewPrompt.hintVi}
                  </div>
                )}

                <div className="border-t hairline pt-4">
                  <h3 className="mb-2 font-semibold">Bài viết tham khảo</h3>
                  {samplesLoading ? (
                    <Skeleton className="h-24 w-full" />
                  ) : samplesData?.items && samplesData.items.length > 0 ? (
                    <div className="space-y-3">
                      {samplesData.items.map((s) => (
                        <div key={s.id} className="rounded-md border bg-background p-3 text-xs">
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-muted-foreground font-mono">
                            <span>
                              {s.wordCount} từ ·{" "}
                              {s.scores.mean ? `Mean ${s.scores.mean}/9` : "Tham khảo"}
                            </span>
                            <span>
                              {s.humanVerified ? "Đã kiểm định" : "LLM reference"} · {s.license}
                            </span>
                          </div>
                          <p className="line-clamp-5 leading-relaxed text-foreground whitespace-pre-line">
                            {s.essay}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Chưa có bài mẫu trong dataset cho đề này.
                    </p>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setPreviewPrompt(null)}>
                    Đóng
                  </Button>
                  <Button asChild>
                    <Link to="/write" search={{ promptId: previewPrompt.id }}>
                      Bắt đầu viết đề này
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
