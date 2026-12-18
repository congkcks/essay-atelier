import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Calendar, Clock, Flame, PenLine } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { apiFetch, type WritingPromptItem } from "@/lib/api";

export const Route = createFileRoute("/english-practice")({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: typeof search["tab"] === "string" ? search["tab"] : undefined,
  }),
  component: EnglishPracticePage,
});

const CEFR_TRACKS = [
  {
    level: "A1–A2",
    title: "Nền tảng câu & đoạn ngắn",
    desc: "Luyện viết đoạn 60–100 từ về sinh hoạt hằng ngày, gia đình, sở thích.",
    query: { exam: "GENERAL_ENGLISH" },
  },
  {
    level: "B1",
    title: "Thư giao tiếp & Phản tư",
    desc: "Viết email, thư trang trọng/thân mật General Training và bài phản tư ngắn.",
    query: { examModule: "general", task: "1" },
  },
  {
    level: "B2",
    title: "Học thuật & Lập luận",
    desc: "IELTS Writing Task 1 biểu đồ & Task 2 dạng Opinion / Causes & Solutions.",
    query: { task: "2" },
  },
  {
    level: "C1–C2",
    title: "Diễn đạt sắc bén & Đa dạng",
    desc: "Nâng cấp collocation, câu phức nâng cao và lập luận phản biện hai chiều.",
    query: { task: "2", questionType: "discussion" },
  },
];

function EnglishPracticePage() {
  const { tab: searchTab } = Route.useSearch();
  const [tab, setTab] = useState(searchTab || "cefr");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (searchTab) {
      setTab(searchTab);
      setPage(1);
    }
  }, [searchTab]);

  const queryParams = new URLSearchParams({ page: String(page), limit: "12" });
  if (tab === "paragraph" || tab === "cefr" || tab === "topics") {
    queryParams.set("exam", "GENERAL_ENGLISH");
  } else if (tab === "email") {
    queryParams.set("examModule", "general");
    queryParams.set("task", "1");
  } else if (tab === "essay") {
    queryParams.set("task", "2");
  }

  const { data: listData, isLoading } = useQuery({
    queryKey: ["english-practice", tab, page],
    queryFn: () =>
      apiFetch<{
        items: WritingPromptItem[];
        pagination: { page: number; totalPages: number; total: number };
      }>(`/api/topics?${queryParams.toString()}`),
    enabled: tab !== "daily",
    staleTime: 60_000,
  });

  const { data: dailyData, isLoading: dailyLoading } = useQuery({
    queryKey: ["topics", "daily"],
    queryFn: () =>
      apiFetch<{
        date: string;
        ieltsPrompt: WritingPromptItem | null;
        generalPrompt: WritingPromptItem | null;
      }>("/api/topics/daily"),
    staleTime: 300_000,
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="border-b hairline pb-5">
        <p className="eyebrow">English Writing Practice</p>
        <h1 className="mt-1 font-serif text-3xl font-semibold tracking-tight">
          Luyện viết tiếng Anh từ cơ bản đến học thuật
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Kho 500+ đề luyện viết đoạn văn, viết email/thư, essay và thử thách hằng ngày — hoàn toàn
          không gọi AI khi duyệt đề.
        </p>
      </div>

      <ToggleGroup
        type="single"
        aria-label="Chọn cách luyện viết"
        className="mode-picker"
        value={tab}
        onValueChange={(v) => {
          if (!v) return;
          setTab(v);
          setPage(1);
        }}
      >
        <ToggleGroupItem value="cefr">Trình độ A1–C2</ToggleGroupItem>
        <ToggleGroupItem value="paragraph">Viết đoạn văn</ToggleGroupItem>
        <ToggleGroupItem value="email">Viết Email / Thư</ToggleGroupItem>
        <ToggleGroupItem value="essay">Viết Essay</ToggleGroupItem>
        <ToggleGroupItem value="topics">Theo chủ đề</ToggleGroupItem>
        <ToggleGroupItem value="daily">Thử thách hằng ngày</ToggleGroupItem>
      </ToggleGroup>

      {tab === "cefr" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CEFR_TRACKS.map((tr) => (
            <Card key={tr.level} className="bg-paper">
              <CardHeader className="pb-2">
                <Badge className="w-fit font-mono">{tr.level}</Badge>
                <CardTitle className="mt-2 font-serif text-lg">{tr.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <p className="text-muted-foreground leading-relaxed">{tr.desc}</p>
                <Button size="sm" variant="outline" asChild className="w-full">
                  <Link to="/topics" search={tr.query as never}>
                    Mở đề phù hợp <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {tab === "daily" ? (
        dailyLoading ? (
          <Skeleton className="h-56 w-full rounded-lg" />
        ) : (
          <div className="grid gap-6 md:grid-cols-2">
            {[
              { label: "Thử thách IELTS hôm nay", item: dailyData?.ieltsPrompt },
              { label: "Thử thách viết phản tư hôm nay", item: dailyData?.generalPrompt },
            ].map(
              (entry) =>
                entry.item && (
                  <Card key={entry.label} className="bg-paper border-primary/30">
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <span className="eyebrow flex items-center gap-1.5 text-primary">
                          <Flame className="h-3.5 w-3.5" /> {entry.label}
                        </span>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          <Calendar className="mr-1 h-3 w-3" /> {dailyData?.date}
                        </Badge>
                      </div>
                      <CardTitle className="mt-1 font-serif text-xl">
                        {entry.item.title || entry.item.topic}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-sm leading-relaxed text-foreground">{entry.item.prompt}</p>
                      <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
                        <span>
                          ≥{entry.item.minWords} từ · {entry.item.timeLimitMinutes} phút
                        </span>
                        <Button size="sm" asChild>
                          <Link to="/write" search={{ promptId: entry.item.id }}>
                            <PenLine className="mr-1.5 h-3.5 w-3.5" /> Nhận thử thách
                          </Link>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ),
            )}
          </div>
        )
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-44 rounded-lg" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(listData?.items ?? []).map((item) => (
              <Card key={item.id} className="bg-paper flex flex-col justify-between">
                <CardContent className="p-5 space-y-3 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      {item.task === 0 ? "Practice" : `Task ${item.task}`}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {item.questionType}
                    </Badge>
                    <span className="ml-auto font-mono text-[10px] text-muted-foreground flex items-center gap-1">
                      <Clock className="h-3 w-3" /> ≥{item.minWords}w
                    </span>
                  </div>
                  <h3 className="font-serif text-base font-semibold line-clamp-2">
                    {item.title || item.topic}
                  </h3>
                  <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed">
                    {item.prompt}
                  </p>
                </CardContent>
                <div className="px-5 pb-4 pt-2 border-t hairline flex justify-between items-center">
                  <span className="text-[11px] text-muted-foreground capitalize">
                    {item.topic.replace(/-/g, " ")}
                  </span>
                  <Button size="sm" asChild>
                    <Link to="/write" search={{ promptId: item.id }}>
                      Viết ngay <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          {listData && listData.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t hairline pt-4 text-xs font-mono">
              <span>
                Trang {listData.pagination.page}/{listData.pagination.totalPages} (
                {listData.pagination.total} đề)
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
                  disabled={page >= listData.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
