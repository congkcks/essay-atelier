import { promptHeading } from "@/lib/prompt-display";
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ChartNoAxesColumnIncreasing,
  FileCheck2,
  PenLine,
} from "lucide-react";
import { AnnotatedEssay, type HighlightSpan } from "@/components/AnnotatedEssay";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, ERROR_CODE_META, type WritingPromptItem } from "@/lib/api";

export const Route = createFileRoute("/")({ component: HomePage });

const demoEssay =
  "Many students believes that online courses make education more accessible. However, when schools discuss about digital learning, they should also consider students who lack reliable internet access.";
const corrections = [
  {
    id: "agreement",
    code: "G",
    original: "students believes",
    correction: "students believe",
    explanation: "Chủ ngữ “students” ở số nhiều, vì vậy động từ “believe” không thêm -s.",
  },
  {
    id: "verb",
    code: "V",
    original: "discuss about",
    correction: "discuss",
    explanation: "Dùng “discuss” trực tiếp với chủ đề được thảo luận.",
  },
] as const;
const demoSpans: HighlightSpan[] = corrections.map((item) => {
  const start = demoEssay.indexOf(item.original);
  return { ...item, start, end: start + item.original.length };
});

const groups = [
  {
    title: "Task 1 Academic",
    description: "Biểu đồ, bảng và quy trình",
    task: "1",
    examModule: "academic",
  },
  {
    title: "Task 1 General Training",
    description: "Thư cá nhân và thư trang trọng",
    task: "1",
    examModule: "general",
  },
  { title: "Task 2", description: "Bài luận và lập luận", task: "2" },
  {
    title: "General English Writing",
    description: "Email, đoạn văn và viết theo chủ đề",
    task: "0",
  },
];

const steps = [
  { title: "Chọn đề", text: "Chọn dạng bài và chủ đề bạn muốn luyện." },
  { title: "Viết bài", text: "Viết trong trình soạn thảo với bộ đếm từ và đồng hồ." },
  { title: "Nhận phản hồi AI", text: "Xem band ước lượng và nhận xét theo từng tiêu chí." },
  {
    title: "Sửa và thử lại",
    text: "Chọn đoạn được đánh dấu, đọc giải thích rồi áp dụng vào lần viết tiếp theo.",
  },
];

function GradingPreview() {
  const [fixed, setFixed] = useState(false);
  const [selected, setSelected] = useState<string>(corrections[0].id);
  const active = corrections.find((item) => item.id === selected) ?? corrections[0];

  return (
    <Card className="min-w-0 gap-0 overflow-hidden bg-paper py-0 paper-shadow">
      <div className="flex items-center justify-between gap-3 border-b hairline px-4 py-4 sm:px-6">
        <div>
          <p className="text-xs font-semibold text-primary">Ví dụ chấm bài · IELTS Task 2</p>
          <h2 className="mt-1 text-base font-semibold" lang="en">
            Online learning and access
          </h2>
        </div>
        <PenLine className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      </div>
      <div className="p-4 sm:p-6">
        <div className="border-l-2 border-primary/30 pl-4" lang="en">
          {fixed ? (
            <p className="font-serif text-lg leading-8 text-success">
              {corrections.reduce(
                (text: string, item) => text.replace(item.original, item.correction),
                demoEssay,
              )}
            </p>
          ) : (
            <AnnotatedEssay
              content={demoEssay}
              spans={demoSpans}
              selectedId={selected}
              onSelect={setSelected}
            />
          )}
        </div>
        <div
          className="mt-4 rounded-lg border bg-secondary/60 px-4 py-3 text-sm"
          key={selected}
          aria-live="polite"
          data-demo-note=""
        >
          <p className="text-xs font-semibold text-primary">{ERROR_CODE_META[active.code].label}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-medium" lang="en">
            <del className="text-muted-foreground">{active.original}</del>
            <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
            <strong className="text-success">{active.correction}</strong>
          </p>
          <p className="mt-1 text-muted-foreground">{active.explanation}</p>
        </div>
        <Button
          variant="outline"
          className="w-full mt-3"
          aria-pressed={fixed}
          onClick={() => setFixed(!fixed)}
        >
          {fixed ? "Xem l?i b?n g?c" : "Xem ?o?n ?? s?a"}
          <ArrowRight />
        </Button>
        <div className="mt-5 grid grid-cols-4 demo-scores gap-2 text-center min-[480px]:grid-cols-[1.5fr_repeat(4,1fr)]">
          <div className="col-span-4 flex items-center justify-between rounded-lg bg-primary px-3 py-2 text-primary-foreground min-[480px]:col-span-1 min-[480px]:flex-col">
            <span className="text-xs">Band ước lượng</span>
            <strong className="text-2xl tabular-nums">6.5</strong>
          </div>
          {[
            ["TR", "Task Response", "6.5"],
            ["CC", "Coherence and Cohesion", "7.0"],
            ["LR", "Lexical Resource", "6.5"],
            ["GRA", "Grammatical Range and Accuracy", "6.0"],
          ].map(([code, label, value]) => (
            <div
              key={code}
              className="grid place-content-center rounded-lg border bg-background py-2"
            >
              <abbr title={label} className="text-xs text-muted-foreground no-underline">
                {code}
              </abbr>
              <strong className="tabular-nums">{value}</strong>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

function HomePage() {
  const { data: meta } = useQuery({
    queryKey: ["topics", "meta"],
    queryFn: () => apiFetch<{ counts: { total: number } }>("/api/topics/meta"),
    staleTime: 300_000,
    retry: false,
  });
  const {
    data: featured,
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["topics", "landing-featured"],
    queryFn: async () => {
      const picks = await Promise.all(
        [1, 2, 0].map((task) =>
          apiFetch<{ items: WritingPromptItem[] }>(`/api/topics?task=${task}&limit=1`),
        ),
      );
      return picks.flatMap((pick) => pick.items);
    },
    staleTime: 300_000,
    retry: false,
  });
  const count = meta?.counts.total;

  return (
    <>
      <section className="border-b hairline bg-paper/50">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 grid items-center gap-7 py-7 sm:py-16 lg:gap-14 lg:grid-cols-2">
          <div>
            <p className="eyebrow mb-3">IELTS Writing &amp; English Practice</p>
            <h1 className="font-serif text-[2.45rem] font-semibold leading-[1.1] tracking-tight sm:text-6xl xl:text-7xl">
              Luyện viết thông minh hơn <span className="text-primary">cùng AI.</span>
            </h1>
            <p className="mt-4 max-w-lg text-base leading-relaxed text-muted-foreground">
              Luyện viết tiếng Anh, nhận điểm IELTS Writing ước lượng theo bốn tiêu chí và hiểu cách
              sửa từng lỗi để bài viết sau tốt hơn.
            </p>
            <div className="mt-6 grid gap-3 sm:flex sm:flex-wrap">
              <Button size="lg" asChild>
                <Link to="/write">
                  Bắt đầu luyện viết <ArrowRight />
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <Link to="/topics">Khám phá đề bài</Link>
              </Button>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              Miễn phí để bắt đầu · Có thể viết thử trước khi tạo tài khoản
            </p>
          </div>
          <div className="min-w-0 sm:rounded-3xl sm:bg-secondary sm:p-5 lg:p-7">
            <GradingPreview />
          </div>
        </div>
      </section>

      <section id="tinh-nang" className="mx-auto max-w-7xl px-4 sm:px-6 py-10 sm:py-12">
        <h2 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
          Chọn kỹ năng bạn muốn luyện
        </h2>
        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <Feature
            icon={ChartNoAxesColumnIncreasing}
            title="IELTS Writing Task 1"
            className="lg:col-span-4"
            detail="Tóm tắt dữ liệu cho Academic hoặc viết thư đúng ngữ cảnh cho General Training."
            example={
              <div className="flex items-end gap-3 rounded-lg bg-secondary p-4">
                {[18, 27, 24, 38, 50].map((height, i) => (
                  <span
                    key={i}
                    aria-hidden
                    className="w-5 rounded-t-sm bg-primary/70"
                    style={{ height }}
                  />
                ))}
                <p lang="en" className="ml-2 font-serif italic">
                  Despite a slight dip, the figure rose overall.
                </p>
              </div>
            }
          >
            <Link to="/write" search={{ task: "1" }}>
              Luyện Task 1 <ArrowRight />
            </Link>
          </Feature>
          <Feature
            icon={PenLine}
            title="IELTS Writing Task 2"
            className="lg:col-span-2"
            detail="Luyện triển khai quan điểm và xem nhận xét về lập luận, mạch lạc, từ vựng và ngữ pháp."
            example={
              <p className="rounded-md bg-secondary p-3 text-sm text-muted-foreground">
                Luận điểm <span aria-hidden>→</span> Giải thích <span aria-hidden>→</span> Ví dụ
              </p>
            }
          >
            <Link to="/write" search={{ task: "2" }}>
              Luyện Task 2 <ArrowRight />
            </Link>
          </Feature>
          <Feature
            icon={FileCheck2}
            title="Grammar Checker"
            className="lg:col-span-2"
            detail="Đọc giải thích tiếng Việt và so sánh câu gốc với câu đã sửa."
            example={
              <p className="flex flex-wrap items-center gap-2 text-sm" lang="en">
                <del className="text-muted-foreground">She go</del>
                <ArrowRight className="size-4" aria-hidden />
                <strong className="text-success">She goes</strong>
              </p>
            }
          >
            <Link to="/grammar-checker">
              Kiểm tra ngữ pháp <ArrowRight />
            </Link>
          </Feature>
          <Feature
            icon={BookOpen}
            title="Writing Library"
            className="lg:col-span-2"
            detail="Tìm đề theo dạng bài, chủ đề hoặc trình độ. Xem yêu cầu trước khi viết."
            example={
              <div className="flex flex-wrap gap-2">
                <span className="site-chip">Opinion essay</span>
                <span className="site-chip">B2</span>
              </div>
            }
          >
            <Link to="/topics">
              Mở thư viện <ArrowRight />
            </Link>
          </Feature>
          <Feature
            icon={BarChart3}
            title="Tiến độ học tập"
            className="lg:col-span-2"
            detail="Theo dõi band theo thời gian và xem lại những nhóm lỗi bạn thường gặp."
            example={
              <p className="text-sm">
                <span className="text-muted-foreground">Theo dõi theo bài</span>{" "}
                <span className="ml-1 font-medium text-primary">Band · Nhóm lỗi</span>
              </p>
            }
          >
            <Link to="/dashboard">
              Xem tiến độ <ArrowRight />
            </Link>
          </Feature>
        </div>
      </section>

      <section id="thu-vien" className="border-y hairline bg-paper">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10 sm:py-12">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
                {count
                  ? new Intl.NumberFormat("vi-VN").format(count) + " đề để luyện viết"
                  : "Thư viện đề bài"}
              </h2>
              <p className="mt-2 text-muted-foreground">
                Chọn nhóm đề phù hợp với mục tiêu của bạn.
              </p>
            </div>
            <Button variant="outline" asChild>
              <Link to="/topics">
                Xem toàn bộ thư viện <ArrowRight />
              </Link>
            </Button>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {groups.map(({ title, description, task, examModule }) => (
              <Link
                key={title}
                to="/topics"
                search={{ task, examModule }}
                className="site-category"
              >
                <div>
                  <h3 className="font-semibold">{title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{description}</p>
                </div>
                <ArrowRight className="size-4 shrink-0 text-primary" aria-hidden />
              </Link>
            ))}
          </div>
          <h3 className="mt-8 text-lg font-semibold">Đề luyện tập nổi bật</h3>
          {isError && (
            <p className="mt-3 text-sm text-muted-foreground">
              Chưa tải được đề nổi bật.{" "}
              <button
                type="button"
                onClick={() => void refetch()}
                className="font-semibold text-primary underline"
              >
                Thử lại
              </button>
            </p>
          )}
          {!isPending && !isError && !featured?.length && (
            <p className="mt-3 text-sm text-muted-foreground">Hiện chưa có đề nổi bật.</p>
          )}
          <div className="mt-3 grid gap-4 md:grid-cols-3">
            {isPending &&
              [1, 2, 3].map((key) => <Skeleton key={key} className="h-36 rounded-lg" />)}
            {featured?.map((prompt) => (
              <article
                key={prompt.id}
                className="flex flex-col items-start rounded-lg border bg-background p-4"
              >
                <p className="text-xs font-semibold text-primary">
                  {prompt.task ? `IELTS Task ${prompt.task}` : "General English"}
                </p>
                <h4 className="mt-2 font-semibold" lang="en">
                  {promptHeading(prompt)}
                </h4>
                <p
                  className="mt-1 line-clamp-2 text-sm leading-relaxed text-muted-foreground"
                  lang="en"
                >
                  {prompt.prompt}
                </p>
                <Button variant="link" className="mt-auto justify-start px-0" asChild>
                  <Link to="/write" search={{ promptId: prompt.id }}>
                    Luyện đề này <ArrowRight />
                  </Link>
                </Button>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="cach-hoat-dong" className="mx-auto max-w-7xl px-4 sm:px-6 py-10 sm:py-12">
        <h2 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
          Từ bản nháp đến bài viết tốt hơn
        </h2>
        <div className="mt-8 grid items-center gap-8 lg:grid-cols-2">
          <img
            src="/assets/notes-960.webp"
            srcSet="/assets/notes-480.webp 480w, /assets/notes-960.webp 960w"
            sizes="(min-width:1024px) 48vw, 100vw"
            width="960"
            height="640"
            loading="lazy"
            alt="B?n nh?p ti?ng Anh v?i d?n ? v? ghi ch? s?a b?i b?n l?"
            className="w-full rounded-xl paper-shadow"
          />
          <ol className="grid list-none gap-6 sm:grid-cols-2">
            {steps.map(({ title, text }, index) => (
              <li key={title} className="border-t-2 border-primary/35 pt-4">
                <span className="text-sm font-semibold text-primary">Bước {index + 1}</span>
                <h3 className="mt-2 text-lg font-semibold">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 sm:px-6 pb-14 sm:pb-20">
        <div className="rounded-xl bg-primary px-5 py-10 text-center text-primary-foreground sm:px-10 sm:py-14">
          <h2 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
            Viết bài đầu tiên cùng Margin
          </h2>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed sm:text-base">
            Bắt đầu miễn phí với một đề trong thư viện hoặc viết theo chủ đề của riêng bạn.
          </p>
          <Button size="lg" variant="secondary" className="mt-6" asChild>
            <Link to="/write">
              Bắt đầu luyện viết <ArrowRight />
            </Link>
          </Button>
        </div>
      </section>
    </>
  );
}

function Feature({
  icon: Icon,
  title,
  detail,
  example,
  children,
  className,
}: {
  icon: typeof PenLine;
  title: string;
  detail: string;
  example: React.ReactNode;
  children: React.ReactNode;
  className: string;
}) {
  return (
    <article
      className={`flex flex-col rounded-xl border bg-paper p-6 motion-safe:transition-transform motion-safe:hover:-translate-y-1 ${className}`}
    >
      <Icon className="size-6 text-primary" aria-hidden />
      <h3 className="mt-3.5 font-serif text-lg font-semibold">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{detail}</p>
      <div className="my-4">{example}</div>
      <Button variant="link" className="mt-auto self-start px-0" asChild>
        {children}
      </Button>
    </article>
  );
}
