import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Calculator } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatBand, overallBand } from "@/lib/scoring";

export const Route = createFileRoute("/score-calculator")({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: typeof search["tab"] === "string" ? search["tab"] : undefined,
  }),
  component: ScoreCalculatorPage,
});

const BAND_OPTIONS = [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9];

const BAND_DESCRIPTORS = [
  {
    band: "9.0",
    title: "Expert User",
    desc: "Hoàn toàn làm chủ ngôn ngữ, lập luận sâu sắc, từ vựng và ngữ pháp tự nhiên chuẩn xác.",
  },
  {
    band: "8.0",
    title: "Very Good User",
    desc: "Đáp ứng đầy đủ yêu cầu đề bài, xử lý tốt từ vựng học thuật ít gặp, chỉ mắc lỗi nhỏ hiếm hoi.",
  },
  {
    band: "7.0",
    title: "Good User",
    desc: "Ý tưởng rõ ràng, mạch lạc, dùng được cấu trúc phức và collocation tốt dù đôi lúc còn lỗi nhỏ.",
  },
  {
    band: "6.0",
    title: "Competent User",
    desc: "Trả lời được phần lớn yêu cầu đề, bố cục rõ nhưng từ vựng còn lặp và lỗi ngữ pháp xuất hiện định kỳ.",
  },
  {
    band: "5.0",
    title: "Modest User",
    desc: "Giải quyết được một phần đề bài, triển khai ý còn hạn chế, lỗi ngữ pháp gây khó khăn nhẹ cho người đọc.",
  },
];

function ScoreCalculatorPage() {
  const { tab: searchTab } = Route.useSearch();
  const [tab, setTab] = useState(searchTab || "calculator");

  const [listening, setListening] = useState(7.0);
  const [reading, setReading] = useState(7.0);
  const [writing, setWriting] = useState(6.5);
  const [speaking, setSpeaking] = useState(6.5);

  const [task1Band, setTask1Band] = useState(6.5);
  const [task2Band, setTask2Band] = useState(7.0);

  useEffect(() => {
    if (searchTab === "calculator" || searchTab === "band-scale" || searchTab === "rubric") {
      setTab(searchTab);
    }
  }, [searchTab]);

  const rawOverall = (listening + reading + writing + speaking) / 4;
  const officialOverall = overallBand([listening, reading, writing, speaking]);
  const weightedWriting = overallBand([task1Band, task2Band, task2Band]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
      <div className="border-b hairline pb-5">
        <h1 className="mt-1 font-serif text-3xl font-semibold tracking-tight">
          Tính điểm IELTS Overall &amp; Thang điểm Writing
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Áp dụng quy tắc làm tròn chuẩn IELTS (.25 → .5, .75 → điểm nguyên kế tiếp), hoàn toàn bằng
          thuật toán cục bộ.
        </p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="max-sm:h-auto max-sm:max-w-full max-sm:flex-wrap max-sm:justify-start">
          <TabsTrigger value="calculator">Overall Band</TabsTrigger>
          <TabsTrigger value="band-scale">Thang điểm 0–9</TabsTrigger>
          <TabsTrigger value="rubric">Tiêu chí Writing</TabsTrigger>
        </TabsList>

        <TabsContent value="calculator" className="mt-5 grid gap-6 md:grid-cols-2">
          <Card className="bg-paper">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Calculator className="h-4 w-4 text-primary" />
                Tính IELTS Overall (4 kỹ năng)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: "Listening", value: listening, set: setListening },
                  { label: "Reading", value: reading, set: setReading },
                  { label: "Writing", value: writing, set: setWriting },
                  { label: "Speaking", value: speaking, set: setSpeaking },
                ].map((skill) => (
                  <div key={skill.label} className="space-y-1.5">
                    <Label htmlFor={skill.label}>{skill.label}</Label>
                    <select
                      id={skill.label}
                      value={skill.value}
                      onChange={(e) => skill.set(Number(e.target.value))}
                      className="h-9 w-full rounded-md border bg-background px-3 font-mono text-sm"
                    >
                      {BAND_OPTIONS.map((b) => (
                        <option key={b} value={b}>
                          {b.toFixed(1)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border bg-primary text-primary-foreground p-4 flex items-center justify-between">
                <div>
                  <span className="text-xs opacity-80 block">
                    Trung bình cộng: {rawOverall.toFixed(3)}
                  </span>
                  <span className="text-sm font-medium">IELTS Overall Band</span>
                </div>
                <span className="font-mono text-4xl font-semibold">
                  {formatBand(officialOverall)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-paper">
            <CardHeader>
              <CardTitle className="text-base">
                Tính điểm IELTS Writing (Task 1 chiếm 1/3 · Task 2 chiếm 2/3)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="writing-task-1">Writing Task 1 (1/3)</Label>
                  <select
                    id="writing-task-1"
                    value={task1Band}
                    onChange={(e) => setTask1Band(Number(e.target.value))}
                    className="h-9 w-full rounded-md border bg-background px-3 font-mono text-sm"
                  >
                    {BAND_OPTIONS.map((b) => (
                      <option key={b} value={b}>
                        {b.toFixed(1)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="writing-task-2">Writing Task 2 (2/3)</Label>
                  <select
                    id="writing-task-2"
                    value={task2Band}
                    onChange={(e) => setTask2Band(Number(e.target.value))}
                    className="h-9 w-full rounded-md border bg-background px-3 font-mono text-sm"
                  >
                    {BAND_OPTIONS.map((b) => (
                      <option key={b} value={b}>
                        {b.toFixed(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-lg border bg-background p-4 flex items-center justify-between">
                <div>
                  <span className="text-xs text-muted-foreground block">
                    Công thức: (Task 1 + 2 × Task 2) / 3 ={" "}
                    {((task1Band + task2Band * 2) / 3).toFixed(2)}
                  </span>
                  <span className="text-sm font-semibold">Writing Overall ước tính</span>
                </div>
                <span className="font-mono text-3xl font-semibold text-primary">
                  {formatBand(weightedWriting)}
                </span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="band-scale" className="mt-5 space-y-3">
          {BAND_DESCRIPTORS.map((d) => (
            <Card key={d.band} className="bg-paper">
              <CardContent className="p-4 flex items-start gap-4">
                <Badge className="font-mono text-base px-3 py-1">{d.band}</Badge>
                <div>
                  <h3 className="font-semibold text-foreground">{d.title}</h3>
                  <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{d.desc}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="rubric" className="mt-5 grid gap-4 md:grid-cols-2">
          {[
            {
              code: "TA / TR (25%)",
              title: "Task Achievement (Task 1) / Task Response (Task 2)",
              points: [
                "Trả lời đầy đủ mọi phần của câu hỏi, có quan điểm rõ ràng xuyên suốt.",
                "Task 1: Nêu được overview nổi bật, chọn lọc và so sánh số liệu chính xác.",
                "Task 2: Phát triển luận điểm có chiều sâu kèm ví dụ/lập luận cụ thể.",
              ],
            },
            {
              code: "CC (25%)",
              title: "Coherence & Cohesion",
              points: [
                "Chia đoạn logic (Mở bài, 2–3 thân bài, Kết bài), mỗi đoạn 1 ý chính rõ ràng.",
                "Sử dụng từ nối và phép quy chiếu (this, such, respectively) tự nhiên, không lạm dụng.",
              ],
            },
            {
              code: "LR (25%)",
              title: "Lexical Resource",
              points: [
                "Vốn từ học thuật đa dạng, paraphrase đề bài tự nhiên.",
                "Dùng collocation chính xác theo ngữ cảnh, hạn chế lỗi chính tả và word form.",
              ],
            },
            {
              code: "GRA (25%)",
              title: "Grammatical Range & Accuracy",
              points: [
                "Kết hợp linh hoạt câu đơn, câu ghép, câu phức (mệnh đề quan hệ, điều kiện, nhượng bộ).",
                "Kiểm soát tốt thì động từ, hòa hợp chủ-vị, mạo từ và dấu câu.",
              ],
            },
          ].map((c) => (
            <Card key={c.code} className="bg-paper">
              <CardHeader className="pb-2">
                <Badge variant="secondary" className="w-fit font-mono text-xs">
                  {c.code}
                </Badge>
                <CardTitle className="mt-1 font-serif text-lg">{c.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted-foreground leading-relaxed">
                  {c.points.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}
