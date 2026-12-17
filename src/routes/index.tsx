import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Feather,
  Flame,
  GraduationCap,
  Layers,
  Library,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, ERROR_CODE_META, type WritingPromptItem } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBand } from "@/lib/scoring";

export const Route = createFileRoute("/")({
  component: HomePage,
});

/**
 * Static illustrative sample for the homepage hero preview.
 * NEVER triggers any AI API call when users visit the homepage.
 */
const STATIC_PREVIEW_ERRORS = [
  {
    id: "demo-1",
    code: "G" as const,
    original: "Many people believes",
    correction: "Many people believe",
    explanation: "Danh từ 'people' ở dạng số nhiều nên động từ 'believe' không thêm -s.",
  },
  {
    id: "demo-2",
    code: "V" as const,
    original: "discuss about",
    correction: "discuss",
    explanation: "'Discuss' là ngoại động từ, đi trực tiếp với tân ngữ (không dùng 'about').",
  },
  {
    id: "demo-3",
    code: "C" as const,
    original: "more better",
    correction: "much better",
    explanation: "Không dùng 'more' trước tính từ so sánh bất quy tắc 'better'.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Chọn đề bài chuẩn",
    desc: "Lọc theo Task 1 (biểu đồ, bảng, quy trình, thư) hoặc Task 2 theo chủ đề & trình độ.",
    icon: Library,
  },
  {
    step: "02",
    title: "Viết trên giấy số",
    desc: "Trình soạn thảo tập trung có đếm từ IELTS, đồng hồ, lưu nháp tự động và kiểm tra cục bộ.",
    icon: Feather,
  },
  {
    step: "03",
    title: "AI chấm 4 tiêu chí",
    desc: "Nhận điểm ước lượng TR, CC, LR, GRA cùng tối đa 5 lỗi trọng tâm chỉ trong 1 lượt phân tích.",
    icon: Sparkles,
  },
  {
    step: "04",
    title: "Sửa lỗi & học kiến thức",
    desc: "Nhấn vào lỗi được highlight để xem câu sửa đúng và giải thích ngữ pháp tiếng Việt.",
    icon: CheckCircle2,
  },
  {
    step: "05",
    title: "Theo dõi tiến bộ",
    desc: "Biểu đồ điểm theo thời gian, thống kê nhóm lỗi hay mắc và đề xuất bài luyện tiếp theo.",
    icon: TrendingUp,
  },
];

const CEFR_LEVELS = [
  {
    code: "A1–A2",
    title: "Nền tảng",
    desc: "Ngữ pháp cơ bản, hòa hợp chủ-vị, viết câu đúng cấu trúc.",
  },
  {
    code: "B1",
    title: "Trung cấp",
    desc: "Thư giao tiếp General Training, nối đoạn mạch lạc, cụm động từ.",
  },
  {
    code: "B2",
    title: "Trung cao cấp",
    desc: "IELTS Academic Task 1 & Task 2, collocation học thuật, câu phức.",
  },
  {
    code: "C1–C2",
    title: "Thành thạo",
    desc: "Lập luận sắc bén, từ vựng chuẩn xác, giảm lặp cấu trúc.",
  },
];

function HomePage() {
  const { user } = useAuth();
  const [selectedErrorId, setSelectedErrorId] = useState<string>("demo-1");
  const activeError =
    STATIC_PREVIEW_ERRORS.find((e) => e.id === selectedErrorId) ?? STATIC_PREVIEW_ERRORS[0]!;

  // Lightweight DB reads only — zero AI calls on homepage
  const { data: recData, isLoading: recLoading } = useQuery({
    queryKey: ["recommendations", user?.id ?? "anon"],
    queryFn: () => apiFetch<{ recommendedPrompts: WritingPromptItem[] }>("/api/recommendations"),
    staleTime: 120_000,
  });

  const { data: metaData } = useQuery({
    queryKey: ["topics", "meta"],
    queryFn: () =>
      apiFetch<{
        counts: { total: number; task1Count: number; task2Count: number };
        topics: string[];
      }>("/api/topics/meta"),
    staleTime: 300_000,
  });

  const { data: statsData } = useQuery({
    queryKey: ["statistics", "overview", user?.id],
    queryFn: () =>
      apiFetch<{
        summary: {
          completedEssays: number;
          avgBand: number | null;
          streakDays: number;
          totalWords: number;
        };
        activeDrafts: Array<{
          promptId: string;
          wordCount: number;
          topic: string;
          task: number;
        }>;
        quota: { remaining: number; limit: number };
      }>("/api/statistics/overview"),
    enabled: Boolean(user),
    staleTime: 60_000,
  });

  return (
    <div className="pb-16">
      {/* Hero + Static Grading Showcase */}
      <section className="border-b hairline bg-paper/50 py-12 sm:py-16">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-xs font-medium text-muted-foreground">
              <GraduationCap className="h-3.5 w-3.5 text-primary" />
              <span>Nền tảng luyện viết tiếng Anh học thuật &amp; IELTS Writing</span>
            </div>

            <h1 className="font-serif text-4xl font-semibold tracking-tight text-foreground sm:text-5xl leading-[1.12]">
              Luyện viết tiếng Anh mỗi ngày,{" "}
              <span className="italic text-primary">sửa từng lỗi sai</span> cùng AI.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
              Thực hành trên phòng viết tối giản, kiểm tra lỗi ngữ pháp tức thì không tốn lượt AI,
              nhận phản hồi chi tiết theo 4 tiêu chí IELTS và theo dõi tiến bộ qua từng phiên bản
              bài viết.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button size="lg" asChild className="gap-2">
                <Link to="/write">
                  <Feather className="h-4 w-4" />
                  Bắt đầu luyện viết
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild className="gap-2 bg-paper">
                <Link to="/topics">
                  <Library className="h-4 w-4" />
                  Khám phá thư viện đề bài
                  {metaData?.counts.total ? ` (${metaData.counts.total})` : ""}
                </Link>
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t hairline pt-5 text-xs">
              <div>
                <p className="font-mono text-lg font-semibold text-foreground">
                  {metaData?.counts.total ?? "180+"}
                </p>
                <p className="text-muted-foreground">Đề Task 1 &amp; Task 2</p>
              </div>
              <div>
                <p className="font-mono text-lg font-semibold text-foreground">4 tiêu chí</p>
                <p className="text-muted-foreground">TR · CC · LR · GRA</p>
              </div>
              <div>
                <p className="font-mono text-lg font-semibold text-foreground">A1 – C2</p>
                <p className="text-muted-foreground">Kho lỗi &amp; từ vựng mở</p>
              </div>
            </div>
          </div>

          {/* Interactive Static Sample Preview (ZERO AI Calls) */}
          <div className="lg:col-span-6">
            <div className="rounded-xl border bg-paper p-5 sm:p-6 paper-shadow">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b hairline pb-3">
                <div>
                  <span className="eyebrow">Minh họa trải nghiệm chấm bài (Dữ liệu mẫu)</span>
                  <h2 className="mt-0.5 font-serif text-base font-semibold">
                    Task 2 · Education &amp; Public Policy
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <div className="rounded-md bg-primary px-2.5 py-1 text-right text-primary-foreground">
                    <span className="block text-[9px] uppercase tracking-wider opacity-80">
                      Ước lượng
                    </span>
                    <span className="font-mono text-base font-semibold">6.5</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-2 text-center">
                {[
                  { label: "TR", score: "6.5" },
                  { label: "CC", score: "7.0" },
                  { label: "LR", score: "6.0" },
                  { label: "GRA", score: "6.0" },
                ].map((c) => (
                  <div key={c.label} className="rounded border bg-background/70 py-1.5">
                    <span className="block text-[10px] font-semibold text-muted-foreground">
                      {c.label}
                    </span>
                    <span className="font-mono text-sm font-semibold">{c.score}</span>
                  </div>
                ))}
              </div>

              <div className="mt-4 rounded-md border bg-background/60 p-4 font-serif text-[15px] leading-7 text-foreground">
                <button
                  type="button"
                  onClick={() => setSelectedErrorId("demo-1")}
                  className={`cursor-pointer rounded-xs px-0.5 ${ERROR_CODE_META.G.markClass} ${
                    selectedErrorId === "demo-1" ? "ring-2 ring-primary" : ""
                  }`}
                >
                  Many people believes
                </button>{" "}
                that investing in public libraries is less urgent in the digital era. However, when
                educators{" "}
                <button
                  type="button"
                  onClick={() => setSelectedErrorId("demo-2")}
                  className={`cursor-pointer rounded-xs px-0.5 ${ERROR_CODE_META.V.markClass} ${
                    selectedErrorId === "demo-2" ? "ring-2 ring-primary" : ""
                  }`}
                >
                  discuss about
                </button>{" "}
                equal access to knowledge, physical study spaces remain{" "}
                <button
                  type="button"
                  onClick={() => setSelectedErrorId("demo-3")}
                  className={`cursor-pointer rounded-xs px-0.5 ${ERROR_CODE_META.C.markClass} ${
                    selectedErrorId === "demo-3" ? "ring-2 ring-primary" : ""
                  }`}
                >
                  more better
                </button>{" "}
                for low-income students than paid online platforms.
              </div>

              <div className="mt-3 rounded-md border bg-secondary/40 p-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="outline" className={ERROR_CODE_META[activeError.code].badgeClass}>
                    {ERROR_CODE_META[activeError.code].label}
                  </Badge>
                  <span className="text-[11px] text-muted-foreground">
                    Nhấn vào đoạn gạch chân để xem chi tiết
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs">
                  <span className="line-through text-destructive">{activeError.original}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-semibold text-success">{activeError.correction}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {activeError.explanation}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Personalized Section for Logged-in Learners */}
      {user && (
        <section className="mx-auto mt-10 max-w-7xl px-4 sm:px-6">
          <Card className="bg-paper paper-shadow">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 pb-3">
              <div>
                <p className="eyebrow">Hồ sơ học tập của bạn</p>
                <CardTitle className="mt-1 font-serif text-xl">
                  Chào {user.displayName}, tiếp tục bài luyện viết hôm nay
                </CardTitle>
              </div>
              <div className="flex items-center gap-2">
                {statsData?.quota && (
                  <Badge variant="secondary" className="font-mono text-xs">
                    Lượt AI hôm nay: {statsData.quota.remaining}/{statsData.quota.limit}
                  </Badge>
                )}
                <Button variant="outline" size="sm" asChild>
                  <Link to="/dashboard">Mở Dashboard</Link>
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border bg-background/60 p-4">
                  <span className="text-xs text-muted-foreground">Bài đã hoàn thành</span>
                  <p className="mt-1 font-mono text-2xl font-semibold">
                    {statsData?.summary.completedEssays ?? 0}
                  </p>
                </div>
                <div className="rounded-lg border bg-background/60 p-4">
                  <span className="text-xs text-muted-foreground">Band trung bình (ước lượng)</span>
                  <p className="mt-1 font-mono text-2xl font-semibold text-primary">
                    {formatBand(statsData?.summary.avgBand)}
                  </p>
                </div>
                <div className="rounded-lg border bg-background/60 p-4">
                  <span className="text-xs text-muted-foreground">Chuỗi ngày học</span>
                  <p className="mt-1 flex items-center gap-1.5 font-mono text-2xl font-semibold">
                    <Flame className="h-5 w-5 text-mark" />
                    {statsData?.summary.streakDays ?? 0} ngày
                  </p>
                </div>
                <div className="rounded-lg border bg-background/60 p-4">
                  <span className="text-xs text-muted-foreground">Bài viết đang làm dở</span>
                  {statsData?.activeDrafts?.[0] ? (
                    <Link
                      to="/write"
                      search={{ promptId: statsData.activeDrafts[0].promptId }}
                      className="mt-1 block text-sm font-medium text-primary hover:underline truncate"
                    >
                      Tiếp tục: {statsData.activeDrafts[0].topic} (
                      {statsData.activeDrafts[0].wordCount} từ)
                    </Link>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">Chưa có bản nháp dở</p>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      {/* 5-Step Learning Workflow */}
      <section className="mx-auto mt-14 max-w-7xl px-4 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Quy trình luyện tập</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold sm:text-3xl">
              Từ ý tưởng thô đến bài luận mạch lạc
            </h2>
          </div>
          <Link
            to="/practice"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Xem kho lỗi sai &amp; bài tập bổ trợ <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {WORKFLOW_STEPS.map((s) => (
            <div
              key={s.step}
              className="rounded-lg border bg-paper p-5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    BƯỚC {s.step}
                  </span>
                  <s.icon className="h-4 w-4 text-primary" />
                </div>
                <h3 className="mt-3 font-semibold text-foreground">{s.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{s.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recommended Prompts from Database */}
      <section className="mx-auto mt-14 max-w-7xl px-4 sm:px-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Đề bài gợi ý từ ngân hàng dữ liệu</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold sm:text-3xl">
              Chọn một đề và bắt đầu viết ngay
            </h2>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link to="/topics">Xem tất cả đề bài</Link>
          </Button>
        </div>

        {recLoading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-40 w-full rounded-lg" />
            ))}
          </div>
        ) : recData?.recommendedPrompts && recData.recommendedPrompts.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {recData.recommendedPrompts.map((p) => (
              <Card key={p.id} className="bg-paper transition-colors hover:border-primary/40">
                <CardContent className="p-5 flex h-full flex-col justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        Task {p.task}
                      </Badge>
                      <Badge variant="outline" className="text-[11px]">
                        {p.questionType}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {p.cefrLevel}
                      </Badge>
                      <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground font-mono">
                        <Clock className="h-3 w-3" /> {p.timeLimitMinutes}p · ≥{p.minWords} từ
                      </span>
                    </div>
                    <h3 className="mt-2.5 font-serif text-lg font-semibold text-foreground">
                      {p.topic}
                    </h3>
                    <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                      {p.prompt}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t hairline">
                    <span className="text-xs text-muted-foreground">
                      {p.examModule === "academic"
                        ? "Academic"
                        : p.examModule === "general"
                          ? "General Training"
                          : "Academic / General"}
                    </span>
                    <Button size="sm" asChild className="gap-1.5">
                      <Link to="/write" search={{ promptId: p.id }}>
                        Viết bài này <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <Card className="bg-paper">
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              Chưa có đề bài trong database hoặc chưa kết nối PostgreSQL. Hãy chạy migration và
              import dataset để hiển thị đầy đủ thư viện đề bài.
            </CardContent>
          </Card>
        )}
      </section>

      {/* CEFR Levels A1-C2 & Writing Formats */}
      <section className="mx-auto mt-14 max-w-7xl px-4 sm:px-6">
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="eyebrow">Phân tầng năng lực A1 – C2</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold">
              Lộ trình hỗ trợ từ nền tảng đến nâng cao
            </h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {CEFR_LEVELS.map((lvl) => (
                <Link
                  key={lvl.code}
                  to="/practice"
                  className="rounded-lg border bg-paper p-4 transition-colors hover:border-primary/40"
                >
                  <div className="flex items-center justify-between">
                    <Badge className="font-mono">{lvl.code}</Badge>
                    <BookOpen className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <h3 className="mt-2.5 font-semibold">{lvl.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{lvl.desc}</p>
                </Link>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5">
            <p className="eyebrow">Các dạng bài được hỗ trợ</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold">Task 1 &amp; Task 2</h2>
            <div className="mt-5 space-y-2.5 rounded-lg border bg-paper p-5">
              {[
                {
                  name: "Academic Task 1",
                  detail: "Biểu đồ đường, cột, tròn, bảng số liệu & quy trình",
                },
                {
                  name: "General Training Task 1",
                  detail: "Thư trang trọng, bán trang trọng & thân mật",
                },
                {
                  name: "Task 2 — Opinion & Agree/Disagree",
                  detail: "Trình bày và bảo vệ quan điểm cá nhân",
                },
                {
                  name: "Task 2 — Discussion & Two-Part",
                  detail: "Phân tích hai chiều và trả lời câu hỏi kép",
                },
                {
                  name: "Task 2 — Causes / Problem & Solution",
                  detail: "Phân tích nguyên nhân, hệ quả và giải pháp",
                },
              ].map((fmt) => (
                <div
                  key={fmt.name}
                  className="flex items-start gap-2.5 border-b hairline pb-2.5 last:border-0 last:pb-0"
                >
                  <Layers className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <div>
                    <p className="text-sm font-medium text-foreground">{fmt.name}</p>
                    <p className="text-xs text-muted-foreground">{fmt.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
