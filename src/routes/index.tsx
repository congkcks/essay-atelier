import { promptHeading } from "@/lib/prompt-display";
import "../landing.css";
import { countWords, overallBand } from "@/lib/scoring";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useState, useEffect, useRef } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, PenLine } from "lucide-react";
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
          {fixed ? "Xem lại bản gốc" : "Xem đoạn đã sửa"}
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

const criteria = [
  [
    "Task Response",
    "6.5",
    "Bạn đã trả lời đủ các phần của đề chưa?",
    "Với đề thảo luận hai quan điểm, hãy nêu cả lý do chia nhóm theo tuổi và theo năng lực trước khi kết luận.",
  ],
  [
    "Coherence and Cohesion",
    "7.0",
    "Các ý nối tiếp nhau có tự nhiên không?",
    "Khi chuyển từ lợi ích sang hạn chế, dùng However thay cho một từ nối bổ sung như Moreover.",
  ],
  [
    "Lexical Resource",
    "6.5",
    "Từ bạn chọn có diễn đạt đúng ý không?",
    "Thay good for children bằng helps children build confidence để nói rõ lợi ích.",
  ],
  [
    "Grammatical Range and Accuracy",
    "6.0",
    "Cấu trúc câu có đa dạng và chính xác không?",
    "Trong Each player has a role, chủ ngữ Each player ở số ít nên dùng has.",
  ],
];
const question =
  "Some organisers group children in sports competitions according to their ability, while others use age groups. Discuss both approaches and give your own opinion.";
function Photo({ name, alt }: { name: string; alt: string }) {
  const hero = name === "library",
    notes = name === "notes",
    w = notes ? 960 : 762,
    l = notes ? 480 : 420;
  return (
    <img
      className="photo"
      alt={alt}
      width={w}
      height={notes ? 640 : 506}
      src={"/assets/" + name + "-" + w + ".webp"}
      srcSet={`/assets/${name}-${l}.webp ${l}w, /assets/${name}-${w}.webp ${w}w`}
      sizes="(max-width: 760px) 95vw, 570px"
      loading={hero ? "eager" : "lazy"}
      fetchPriority={hero ? "high" : "auto"}
    />
  );
}
function Showcase() {
  return (
    <Tabs defaultValue="editor" className="gap-6">
      <TabsList className="mx-auto h-12" aria-label="Xem trước EasyWrite">
        {["Thư viện", "Soạn thảo", "Kết quả"].map((x, i) => (
          <TabsTrigger key={x} value={["library", "editor", "result"][i] ?? "editor"}>
            {x}
          </TabsTrigger>
        ))}
      </TabsList>
      {["library", "editor", "result"].map((mode, i) => (
        <TabsContent key={mode} value={mode} className="sheet preview">
          <div className="flex justify-between border-b pb-4">
            <b className="font-serif text-xl">EasyWrite</b>
            <small>Minh họa · IELTS Writing</small>
          </div>
          <div className="split mt-8">
            <div>
              <small>Task 2 · Discussion · 40 phút</small>
              <p className="quote" lang="en">
                {question}
              </p>
            </div>
            <div className="rounded-xl bg-secondary p-6">
              {i === 0 ? (
                <>
                  <b>Đề cùng dạng</b>
                  <p className="quote">Education · Sport · Technology</p>
                  <p>Chọn chủ đề, lọc dạng bài rồi mở đề để xem yêu cầu.</p>
                </>
              ) : i === 1 ? (
                <>
                  <small>Bản nháp · Mở bài</small>
                  <p lang="en" className="quote">
                    While age groups are easy to organise, I believe children benefit more from
                    competing with peers of similar ability.
                  </p>
                  <hr />
                  <small>19 / 250 từ</small>
                </>
              ) : (
                <>
                  <small>Band ước lượng · Bài hoàn chỉnh</small>
                  <strong className="block font-serif text-6xl">6.5</strong>
                  <p>
                    Quan điểm rõ ràng. Hãy thêm một ví dụ về chênh lệch kỹ năng giữa hai bạn cùng
                    tuổi.
                  </p>
                </>
              )}
            </div>
          </div>
        </TabsContent>
      ))}
    </Tabs>
  );
}
function Scores() {
  const [i, set] = useState(0);
  return (
    <div className="wrap split">
      <div>
        <small>IELTS · Điểm ước lượng minh họa</small>
        <h2>Bốn góc nhìn về bài viết</h2>
        <p className="lead">
          Task 2 đánh giá cách trả lời đề. Với Task 1, Task Achievement tập trung vào việc hoàn
          thành yêu cầu của đề bài.
        </p>
        <div className="mt-7">
          {criteria.map(([name, band], j) => (
            <button className="criterion" key={name} aria-pressed={i === j} onClick={() => set(j)}>
              <span>{name}</span>
              <b>{band}</b>
            </button>
          ))}
        </div>
      </div>
      <div className="ink rounded-2xl p-7 sm:p-12">
        <small>Overall · Task 2</small>
        <div className="font-serif text-8xl">6.5</div>
        <hr />
        <div aria-live="polite" className="min-h-48">
          <p className="quote" key={i}>
            {criteria[i]![2]}
          </p>
          {criteria[i]![3]}
        </div>
      </div>
    </div>
  );
}
function Grammar() {
  const [done, set] = useState([false, false]);
  return (
    <div className="sheet split">
      <div>
        <small>Thư gửi đồng nghiệp · Ví dụ</small>
        <p lang="en" className="quote" aria-live="polite">
          Hi Anna,
          <br />I{" "}
          <span
            key={String(done[0])}
            className={done[0] ? "text-success" : "underline decoration-destructive"}
          >
            {done[0] ? "received" : "receive"}
          </span>{" "}
          your email yesterday. I look forward to{" "}
          <span
            key={"b" + done[1]}
            className={done[1] ? "text-success" : "underline decoration-destructive"}
          >
            {done[1] ? "meeting" : "meet"}
          </span>{" "}
          you on Friday.
        </p>
      </div>
      <div>
        {[
          "Yesterday chỉ thời điểm đã qua. Dùng received.",
          "Sau look forward to, dùng động từ thêm -ing.",
        ].map((s, i) => (
          <div key={s} className="flex items-center gap-4 border-b py-4">
            <p className="flex-1">{s}</p>
            <Button
              variant={done[i] ? "outline" : "default"}
              onClick={() => set(done.map((v, j) => (i === j ? !v : v)))}
            >
              {done[i] ? "Hoàn tác" : "Áp dụng"}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
function Tools() {
  const [draft, set] = useState("A good example makes an abstract idea easier to understand.");
  const [bands, change] = useState([6, 6.5, 7, 6.5]);
  return (
    <div className="grid gap-4 md:grid-cols-6">
      <div className="sheet md:col-span-3">
        <small>Đếm từ · Viết thử tại đây</small>
        <textarea
          className="my-4 w-full rounded-lg border bg-background p-4 font-serif text-xl"
          rows={3}
          aria-label="Đoạn văn đếm từ"
          value={draft}
          onChange={(e) => set(e.target.value)}
        />
        <strong aria-live="polite">{countWords(draft)} từ</strong>
      </div>
      <div className="ink rounded-2xl p-7 md:col-span-3">
        <small>IELTS Overall · Thử đổi điểm</small>
        <div className="grid grid-cols-2 gap-3 my-6 sm:grid-cols-4">
          {["Listening", "Reading", "Writing", "Speaking"].map((x, i) => (
            <label key={x} className="text-sm">
              {x}
              <select
                className="block rounded bg-paper text-foreground w-full p-2"
                value={bands[i]}
                onChange={(e) =>
                  change(bands.map((v, j) => (j === i ? Number(e.target.value) : v)))
                }
              >
                {Array.from({ length: 19 }, (_, j) => (
                  <option key={j}>{j / 2}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <Link className="underline" to="/score-calculator">
          Overall {overallBand(bands).toFixed(1)} · Mở máy tính
        </Link>
      </div>
      {[
        ["sentence", "Sửa câu", "She work → She works"],
        ["vocabulary", "Từ vựng", "very important → essential"],
        ["outline", "Lập dàn ý", "Opinion → Reason → Example"],
      ].map(([tool, title, example]) => (
        <Link className="sheet md:col-span-2" key={tool} to="/tools" search={{ tool }}>
          <b>{title} ↗</b>
          <p className="mt-3 font-serif text-xl" lang="en">
            {example}
          </p>
        </Link>
      ))}
    </div>
  );
}

type Counts = { total: number; task1Count: number; task2Count: number; generalCount: number };
function Library({ counts }: { counts?: Counts }) {
  const [task, set] = useState(1);
  const ref = useRef<HTMLDivElement>(null);
  const [visible, show] = useState(false);
  useEffect(() => {
    if (!window.IntersectionObserver) {
      show(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          show(true);
          observer.disconnect();
        }
      },
      { rootMargin: "500px" },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const { data, isError, refetch } = useQuery({
    queryKey: ["topics", "home", task],
    enabled: visible,
    queryFn: () =>
      apiFetch<{ items: WritingPromptItem[] }>("/api/topics/cards?limit=3&task=" + task),
    staleTime: 300000,
    retry: false,
  });
  return (
    <div ref={ref} className="wrap">
      <small>Writing Library</small>
      <h2>{counts?.total ?? "Hàng trăm"} đề để bắt đầu</h2>
      <div className="flex flex-wrap gap-2 my-7">
        {[1, 2, 0].map((t) => (
          <Button
            key={t}
            aria-pressed={task === t}
            variant={task === t ? "default" : "outline"}
            onClick={() => set(t)}
          >
            {t ? "Task " + t : "General"}{" "}
            {counts && " · " + [counts.generalCount, counts.task1Count, counts.task2Count][t]}
          </Button>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-3" aria-live="polite">
        {isError ? (
          <Button onClick={() => void refetch()}>Tải lại đề</Button>
        ) : !data ? (
          [1, 2, 3].map((n) => <Skeleton key={n} className="h-64" />)
        ) : !data.items.length ? (
          <p>Chưa có đề phù hợp.</p>
        ) : (
          data.items.map((p) => (
            <article className="sheet flex flex-col" key={p.id}>
              <small>
                {p.questionType} · {p.timeLimitMinutes} phút
              </small>
              <h3 className="my-3 text-xl font-semibold">{promptHeading(p)}</h3>
              <p className="line-clamp-4 mb-6" lang="en">
                {p.prompt}
              </p>
              <Link className="mt-auto underline" to="/write" search={{ promptId: p.id }}>
                Viết bài này ↗
              </Link>
            </article>
          ))
        )}
      </div>
      <Link className="more" to="/topics" search={{ task: String(task) }}>
        Xem tất cả đề trong nhóm ↗
      </Link>
    </div>
  );
}
const journey = [
  [
    "Chọn đề",
    "Bắt đầu với một chủ đề bạn đã có trải nghiệm thực tế.",
    "How has technology changed the way you study?",
  ],
  [
    "Viết bản đầu",
    "Ghi lại ý chính trước khi chỉnh từng câu.",
    "Online classes makes learning easier.",
  ],
  [
    "Đọc phản hồi",
    "Tìm chủ ngữ của câu trước khi chọn dạng động từ.",
    "Classes là danh từ số nhiều. Dùng make thay cho makes.",
  ],
  [
    "Sửa và viết lại",
    "Thêm ví dụ cụ thể rồi xem lại lỗi này trong lịch sử bài viết.",
    "Online classes make learning easier because I can replay difficult lectures.",
  ],
];
function Journey() {
  const [step, set] = useState(0);
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!window.IntersectionObserver) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e?.isIntersecting) set(Number((e.target as HTMLElement).dataset.step));
      },
      { rootMargin: "-35% 0px -40% 0px" },
    );
    for (const el of ref.current!.children) io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div className="wrap split journey">
      <div className="pin">
        <small>Cách hoạt động</small>
        <h2>Từ một ý đến một đoạn văn</h2>
        <div className="sheet hidden lg:block min-h-56">
          <small>0{step + 1} / 04 · Minh họa</small>
          <p className="quote" key={step}>
            {journey[step]![2]}
          </p>
        </div>
      </div>
      <ol ref={ref}>
        {journey.map(([name, description, sample], i) => (
          <li className="border-t py-8 lg:py-14" data-step={i} key={name}>
            <h3 className="font-serif text-3xl">
              0{i + 1} · {name}
            </h3>
            <p className="lead">{description}</p>
            <p className="mt-5 italic lg:hidden">{sample}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
const faq = [
  [
    "EasyWrite có miễn phí không?",
    "Bạn có thể xem đề và viết thử miễn phí. Các lượt chấm AI có hạn mức. Kiểm tra số lượt còn lại trong tài khoản trước khi gửi.",
  ],
  [
    "Tôi có cần đăng ký không?",
    "Bạn có thể khám phá thư viện và soạn bài khi chưa đăng nhập. Đăng nhập để nộp bài nhận phản hồi AI và xem lại lịch sử.",
  ],
  [
    "AI đọc bài như thế nào?",
    "Khi bạn gửi bài, hệ thống dùng đề bài, nội dung bài viết và tiêu chí đánh giá để đưa ra nhận xét. Hãy đối chiếu từng gợi ý với ý định diễn đạt của bạn.",
  ],
  [
    "Band ước lượng có thay thế điểm thi IELTS không?",
    "Không. Đây là phản hồi luyện tập từ AI, có thể có sai sót và không phải kết quả do giám khảo IELTS cấp.",
  ],
  [
    "Tôi có thể luyện dạng bài nào?",
    "Thư viện có Task 1 Academic, viết thư General Training, bài luận Task 2 và các chủ đề tiếng Anh đời thường.",
  ],
  [
    "Bài viết của tôi được lưu ở đâu?",
    "Bản nháp có thể được lưu trong trình duyệt. Khi đăng nhập, bài đã lưu và kết quả chấm được lưu trên máy chủ theo tài khoản. Xem thêm chính sách bảo mật ở cuối trang.",
  ],
];
function HomePage() {
  const { data } = useQuery({
    queryKey: ["topics", "meta"],
    queryFn: () => apiFetch<{ counts: Counts }>("/api/topics/meta"),
    staleTime: 300000,
    retry: false,
  });
  return (
    <div className="atelier">
      <section className="wrap split hero">
        <div>
          <h1>
            <small className="block font-sans">
              EasyWrite · Luyện viết tiếng Anh và chấm IELTS Writing bằng AI
            </small>
            Viết tốt hơn.
            <br />
            <em>Tiến xa hơn.</em>
          </h1>
          <p className="lead">
            Luyện viết tiếng Anh từ câu đầu tiên đến bài luận IELTS. Nhận phản hồi AI theo từng tiêu
            chí và hiểu cách sửa từng lỗi.
          </p>
          <div className="flex flex-wrap gap-3 mt-8">
            <Button asChild size="lg">
              <Link to="/write">
                Bắt đầu luyện viết <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/topics">Khám phá đề bài</Link>
            </Button>
          </div>
        </div>
        <div>
          <Photo name="library" alt="Sinh viên tập trung viết bài bên cửa sổ thư viện" />
          <div className="sheet floating">
            <div className="flex justify-between gap-3">
              <small>Task 2 · Ví dụ</small>
              <b>Band ước lượng 6.5</b>
            </div>
            <p lang="en" className="quote">
              Many students <del className="text-destructive">believes</del>{" "}
              <ins className="text-success">believe</ins> that online courses make education more
              accessible.
            </p>
            <a href="#sua-loi" className="underline">
              Xem cách sửa câu ↓
            </a>
          </div>
        </div>
      </section>
      <section className="ink">
        <div className="wrap grid grid-cols-2 gap-6 md:grid-cols-4">
          {[
            [data?.counts.total ?? "Thư viện", "đề luyện viết"],
            ["3 nhóm", "Task 1, Task 2 và General"],
            ["4 tiêu chí", "phản hồi IELTS Writing"],
            ["Miễn phí", "xem đề và viết thử"],
          ].map(([n, t]) => (
            <div key={t}>
              <strong className="font-serif text-3xl sm:text-4xl">{n}</strong>
              <p>{t}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="wrap split">
        <Photo name="edit" alt="Bút mực trên bản thảo có ghi chú" />
        <div>
          <small>Chuyện tự học</small>
          <h2>
            Viết xong rồi.
            <br />
            <em>Sửa từ đâu?</em>
          </h2>
          <p className="lead">
            Đọc lại ba lần, bạn vẫn thấy câu văn có gì đó chưa ổn. Một con điểm khó giúp bạn tìm ra
            lý do.
          </p>
          <p className="lead">
            EasyWrite đánh dấu cụm từ cần xem lại, giải thích bằng tiếng Việt và đặt câu sửa ngay
            cạnh bản gốc. Lần viết sau, bạn biết cần chú ý điều gì.
          </p>
        </div>
      </section>
      <section className="wash" id="tinh-nang">
        <div className="wrap">
          <h2 className="text-center">Khám phá bàn viết của bạn</h2>
          <Showcase />
        </div>
      </section>
      <section className="wrap split">
        <div>
          <small>IELTS Writing · Task 1 Academic</small>
          <h2>
            Nhìn số liệu,
            <br />
            <em>tìm xu hướng.</em>
          </h2>
          <p className="lead">
            Luyện Line Graph, Bar Chart, Pie Chart và Table. Đọc đề, chọn đặc điểm nổi bật rồi viết
            overview. Khi xem Task Achievement, hãy kiểm tra xem bạn đã so sánh đủ các nhóm chính
            chưa.
          </p>
          <Link className="more" to="/topics" search={{ task: "1", examModule: "academic" }}>
            Mở thư viện Task 1 Academic ↗
          </Link>
        </div>
        <div className="sheet">
          <small>Annual household spending · USD</small>
          <table className="w-full my-6">
            <thead>
              <tr>
                {["Category", "2012", "2018", "2024"].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                ["Housing", "7,200", "8,500", "10,200"],
                ["Food", "3,500", "4,100", "4,600"],
                ["Transport", "2,100", "2,500", "2,800"],
                ["Leisure", "1,800", "2,000", "2,400"],
              ].map((row) => (
                <tr key={row[0]}>
                  {row.map((v) => (
                    <td key={v}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <small>Overview · Ví dụ</small>
          <p lang="en" className="quote">
            Overall, spending rose in all four categories, with housing accounting for the largest
            expense throughout.
          </p>
        </div>
      </section>
      <section className="wash">
        <div className="wrap split">
          <div>
            <Photo name="notes" alt="Dàn ý và bài luận viết tay" />
            <div className="sheet floating">
              <small>Task 2 · Discussion · SynEssay</small>
              <p lang="en" className="mt-3">
                {question}
              </p>
            </div>
          </div>
          <div>
            <small>IELTS Writing · Task 2</small>
            <h2>Cho mỗi ý một lý do</h2>
            <p className="lead">
              Với đề thể thao này, hãy thử bảo vệ cả hai cách chia nhóm. Độ tuổi giúp việc tổ chức
              đơn giản hơn. Trình độ lại giúp các đội thi đấu cân sức.
            </p>
            <p className="lead">
              Ở đoạn kết, chọn cách bạn ủng hộ và giải thích vì sao. Sau đó thử dạng Opinion,
              Advantages and Disadvantages hoặc Problem and Solution.
            </p>
            <Link
              className="more"
              to="/write"
              search={{ promptId: "writing_prompt_42485f0a587436491a50" }}
            >
              Viết bài Task 2 này ↗
            </Link>
          </div>
        </div>
      </section>
      <section className="wrap split">
        <div>
          <small>General English Writing</small>
          <h2>Viết về ngày của bạn</h2>
          <p className="lead">
            Bắt đầu bằng một chuyến đi, cuốn sách yêu thích hay một thói quen mới ở nơi làm việc.
          </p>
          <blockquote className="quote" lang="en">
            “Write about a book or movie that changed your perspective, detailing the scenes that
            evoked strong feelings.”
          </blockquote>
          <small>agentlans · CC BY 4.0</small>
          <br />
          <Link className="more" to="/topics" search={{ task: "0" }}>
            Tìm chủ đề đời sống ↗
          </Link>
        </div>
        <Photo name="train" alt="Sổ tay và tách cà phê bên cửa sổ tàu nhìn ra biển" />
      </section>

      <section id="sua-loi" className="wash">
        <div className="wrap split">
          <div>
            <small>Phòng sửa bài · Thử trực tiếp</small>
            <h2>
              Một chữ <em>s</em> có gì khác?
            </h2>
            <p className="lead">
              Chọn từng cụm được gạch chân để xem lý do. Sau đó chuyển sang đoạn đã sửa và đọc lại
              cả câu.
            </p>
            <p className="mt-5">Ví dụ có sẵn · Không dùng lượt AI</p>
          </div>
          <GradingPreview />
        </div>
      </section>
      <section>
        <Scores />
      </section>
      <section className="wash">
        <div className="wrap">
          <small>Grammar Checker</small>
          <h2>Chỉnh từng câu trước khi gửi</h2>
          <Grammar />
          <Link className="more" to="/grammar-checker">
            Kiểm tra đoạn văn của bạn ↗
          </Link>
        </div>
      </section>
      <section className="wrap" id="cong-cu">
        <small>Writing Tools</small>
        <h2>Thử ngay trên trang giấy</h2>
        <Tools />
        <Link className="more" to="/tools">
          Khám phá các công cụ ↗
        </Link>
      </section>
      <section className="wash" id="thu-vien">
        <Library counts={data?.counts} />
      </section>
      <section id="cach-hoat-dong">
        <Journey />
      </section>
      <section className="ink">
        <div className="wrap split">
          <div>
            <small>Learning Dashboard</small>
            <h2>Đọc lại cả quá trình</h2>
            <p>
              Điểm có thể thay đổi theo đề. Hãy xem những lỗi nào thường quay lại để chọn mục tiêu
              cho lần viết tiếp theo.
            </p>
            <Link className="more" to="/dashboard">
              Xem tiến độ cá nhân ↗
            </Link>
          </div>
          <div className="sheet">
            <small>Dữ liệu minh họa · 6 bài hoàn thành</small>
            <svg
              viewBox="0 0 340 130"
              role="img"
              aria-label="Band qua sáu bài lần lượt là 5.5, 6, 6, 5.5, 6.5 và 6.5"
            >
              <path d="M20 98H320 M20 64H320 M20 30H320" stroke="currentColor" opacity=".15" />
              <path
                className="trend"
                d="M20 98L80 64H140L200 98L260 30H320"
                stroke="currentColor"
                fill="none"
                strokeWidth="3"
                pathLength="1"
              />
              {[5.5, 6, 6, 5.5, 6.5, 6.5].map((v, i) => (
                <text
                  key={i}
                  x={20 + i * 60}
                  y={18 + (6.5 - v) * 68}
                  fill="currentColor"
                  textAnchor="middle"
                  fontSize="12"
                >
                  {v}
                </text>
              ))}
            </svg>
            <p>Lỗi thường gặp · Hòa hợp chủ ngữ và động từ</p>
            <hr className="my-4" />
            <b>Gợi ý tiếp theo · Task 2 về giáo dục</b>
          </div>
        </div>
      </section>
      <section className="wrap split">
        <div className="devices">
          <img
            width="1440"
            height="900"
            loading="lazy"
            src="/assets/screen-1440.webp"
            alt="Thư viện đề trên màn hình máy tính"
          />
          <img
            width="390"
            height="900"
            loading="lazy"
            src="/assets/screen-390.webp"
            alt="Bộ lọc đề trên điện thoại"
          />
        </div>
        <div>
          <small>Trên mọi kích thước màn hình</small>
          <h2>Một đề hay trên đường về</h2>
          <p className="lead">
            Dùng điện thoại để tìm đề trong vài phút rảnh. Khi có thời gian viết dài hơn, mở thư
            viện trên máy tính hoặc máy tính bảng. Bạn cũng có thể đọc lại nhận xét trong lịch sử
            sau khi đăng nhập.
          </p>
        </div>
      </section>
      <section className="wash">
        <div className="wrap split">
          <div>
            <small>Vì sao có EasyWrite</small>
            <h2>Ai cũng cần một người đọc</h2>
            <p className="lead">
              Khi tự học, không phải ai cũng có thể trả phí để được chữa từng bản nháp. EasyWrite
              dành cho những lúc bạn cần một lời giải thích để tự viết lại câu văn theo cách của
              mình.
            </p>
            <p className="mt-6 font-serif text-xl italic">
              <span lang="en">Write better. Every day.</span>
            </p>
          </div>
          <Photo name="friends" alt="Hai bạn học cùng đọc và trao đổi về bản nháp" />
        </div>
      </section>
      <section className="wrap split items-start">
        <div>
          <small>Hỏi đáp</small>
          <h2>Trước khi viết</h2>
        </div>
        <div>
          {faq.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p className="pb-6 text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="ink">
        <div className="wrap split">
          <div>
            <small>Trang giấy tiếp theo</small>
            <h2>Bắt đầu bằng một câu.</h2>
            <Button asChild size="lg" variant="secondary">
              <Link to="/write">
                Viết bài hôm nay <ArrowRight />
              </Link>
            </Button>
          </div>
          <svg viewBox="0 0 440 200" aria-hidden="true" className="w-full max-h-52">
            <g transform="rotate(-6 220 100)" fill="none" stroke="currentColor">
              <rect x="60" y="24" width="310" height="152" rx="6" />
              <path opacity=".5" d="M98 24V176 M60 62H370 M60 92H370 M60 122H370 M60 152H370" />
              <path
                strokeWidth="3"
                d="M115 90q60 -90 20 -20t37 5q-12 30 27 1t-4 10q25 -18 44 -6t75 -10 M145 143Q220 117 334 132"
              />
            </g>
          </svg>
        </div>
      </section>
    </div>
  );
}
