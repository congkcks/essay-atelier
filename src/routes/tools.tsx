import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Copy, FileText, Loader2, Sparkles, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api";
import { countWords } from "@/lib/scoring";

export const Route = createFileRoute("/tools")({
  validateSearch: (search: Record<string, unknown>) => ({
    tool: typeof search["tool"] === "string" ? search["tool"] : undefined,
  }),
  component: WritingToolsPage,
});

type ToolKey =
  | "counter"
  | "paraphrase"
  | "vocabulary"
  | "sentence"
  | "outline"
  | "linking"
  | "vocab-bank"
  | "samples";

const LINKING_GROUPS = [
  {
    group: "Bổ sung ý (Addition)",
    words: ["Furthermore", "Moreover", "In addition", "Additionally", "Not only ... but also"],
  },
  {
    group: "Tương phản (Contrast)",
    words: ["However", "Nevertheless", "On the other hand", "Conversely", "Whereas", "Although"],
  },
  {
    group: "Nguyên nhân & Kết quả (Cause & Effect)",
    words: ["Consequently", "Therefore", "As a result", "Owing to", "Lead to", "Stem from"],
  },
  {
    group: "Ví dụ & Minh họa (Exemplification)",
    words: ["For instance", "For example", "Specifically", "To illustrate", "Namely"],
  },
  {
    group: "Kết luận (Conclusion)",
    words: ["In conclusion", "To sum up", "Ultimately", "Overall", "All things considered"],
  },
];

function WritingToolsPage() {
  const { tool: searchTool } = Route.useSearch();
  const [tool, setTool] = useState<ToolKey>((searchTool as ToolKey) || "counter");

  const [counterText, setCounterText] = useState("");
  const [aiInput, setAiInput] = useState("");
  const [tone, setTone] = useState<"academic" | "formal" | "clear">("academic");
  const [outlineTask, setOutlineTask] = useState<1 | 2>(2);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{
    source: string;
    model: string;
    latencyMs: number;
    usage: { totalTokenCount: number };
    data: Record<string, unknown>;
  } | null>(null);

  const [vocabSearch, setVocabSearch] = useState("");
  const [vocabLevel, setVocabLevel] = useState("");
  const [samplesPage, setSamplesPage] = useState(1);

  useEffect(() => {
    if (searchTool) {
      setTool(searchTool as ToolKey);
      setAiResult(null);
    }
  }, [searchTool]);

  const counterStats = useMemo(() => {
    const trimmed = counterText.trim();
    const words = countWords(trimmed);
    const chars = counterText.length;
    const charsNoSpaces = counterText.replace(/\s+/g, "").length;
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
    const readingTimeMin = words > 0 ? Math.max(1, Math.ceil(words / 200)) : 0;
    return { words, chars, charsNoSpaces, sentences, paragraphs, readingTimeMin };
  }, [counterText]);

  const { data: vocabBankData, isLoading: vocabLoading } = useQuery({
    queryKey: ["tools", "vocab-bank", vocabLevel, vocabSearch],
    queryFn: () => {
      const sp = new URLSearchParams({ itemType: "collocation", limit: "24" });
      if (vocabLevel) sp.set("level", vocabLevel);
      if (vocabSearch.trim()) sp.set("search", vocabSearch.trim());
      return apiFetch<{
        items: Array<{
          id: string;
          level: string | null;
          topic: string | null;
          term: string | null;
          payload: Record<string, unknown>;
        }>;
      }>(`/api/dataset/vocabulary?${sp.toString()}`);
    },
    enabled: tool === "vocab-bank",
    staleTime: 60_000,
  });

  const { data: samplesData, isLoading: samplesLoading } = useQuery({
    queryKey: ["tools", "samples", samplesPage],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          promptId: string;
          promptTitle?: string;
          task?: number;
          essay: string;
          wordCount: number;
          scores: { mean: number | null };
        }>;
        pagination: { page: number; hasMore: boolean };
      }>(`/api/dataset/samples?page=${samplesPage}&limit=6`),
    enabled: tool === "samples",
    staleTime: 60_000,
  });

  const runAiTool = async () => {
    const trimmed = aiInput.trim();
    if (!trimmed) {
      toast.error("Vui lòng nhập nội dung trước khi chạy công cụ.");
      return;
    }
    setAiLoading(true);
    setAiResult(null);
    try {
      let endpoint = "/api/tools/paraphrase";
      let body: Record<string, unknown> = { text: trimmed, tone };
      if (tool === "vocabulary") {
        endpoint = "/api/tools/vocabulary";
        body = { text: trimmed, targetBand: 7.5 };
      } else if (tool === "sentence") {
        endpoint = "/api/tools/sentence";
        body = { text: trimmed };
      } else if (tool === "outline") {
        endpoint = "/api/tools/outline";
        body = { topic: trimmed, task: outlineTask };
      }

      const res = await apiFetch<typeof aiResult>(endpoint, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setAiResult(res);
      if (res) {
        toast.success(
          res.source === "cache"
            ? "Trả về từ cache (0 token AI)"
            : `Hoàn tất (${res.model}, ${res.usage.totalTokenCount} tokens)`,
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể xử lý yêu cầu.");
    } finally {
      setAiLoading(false);
    }
  };

  const copyString = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      toast.success("Đã sao chép.");
    } catch {
      toast.error("Không thể sao chép.");
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="border-b hairline pb-5">
        <p className="eyebrow">Writing Tools Suite</p>
        <h1 className="mt-1 font-serif text-3xl font-semibold tracking-tight">
          Bộ công cụ hỗ trợ luyện viết IELTS
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Đếm từ/câu, từ nối, từ vựng học thuật và bài viết mẫu chạy hoàn toàn cục bộ (0 token). Các
          công cụ AI chỉ kích hoạt khi bạn chủ động bấm thực hiện.
        </p>
      </div>

      <ToggleGroup
        type="single"
        aria-label="Công cụ viết"
        className="mode-picker"
        value={tool}
        onValueChange={(v) => {
          if (!v) return;
          setTool(v as ToolKey);
          setAiResult(null);
        }}
      >
        <ToggleGroupItem value="counter">Word &amp; Sentence Counter</ToggleGroupItem>
        <ToggleGroupItem value="paraphrase">Paraphrasing (AI)</ToggleGroupItem>
        <ToggleGroupItem value="vocabulary">Vocabulary Improvement (AI)</ToggleGroupItem>
        <ToggleGroupItem value="sentence">Sentence Improvement (AI)</ToggleGroupItem>
        <ToggleGroupItem value="outline">Essay Outline (AI)</ToggleGroupItem>
        <ToggleGroupItem value="linking">Linking Words</ToggleGroupItem>
        <ToggleGroupItem value="vocab-bank">Academic Vocabulary</ToggleGroupItem>
        <ToggleGroupItem value="samples">Bài viết mẫu</ToggleGroupItem>
      </ToggleGroup>

      {tool === "counter" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="bg-paper lg:col-span-8">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Wrench className="h-4 w-4 text-primary" />
                Bộ đếm từ, câu, ký tự &amp; thời gian đọc (0 AI tokens)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea
                rows={12}
                value={counterText}
                onChange={(e) => setCounterText(e.target.value)}
                placeholder="Dán bài viết tiếng Anh vào đây để đếm ngay lập tức..."
                className="bg-background font-serif text-base leading-7"
              />
            </CardContent>
          </Card>

          <Card className="bg-paper lg:col-span-4 h-fit">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Thống kê thời gian thực</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 font-mono text-xs">
              {[
                { label: "Số từ (Words)", value: counterStats.words },
                { label: "Số câu (Sentences)", value: counterStats.sentences },
                { label: "Số đoạn (Paragraphs)", value: counterStats.paragraphs },
                { label: "Thời gian đọc", value: `${counterStats.readingTimeMin} phút` },
                { label: "Ký tự (có dấu cách)", value: counterStats.chars },
                { label: "Ký tự (không dấu cách)", value: counterStats.charsNoSpaces },
              ].map((s) => (
                <div key={s.label} className="rounded-md border bg-background p-3">
                  <span className="text-[10px] text-muted-foreground block">{s.label}</span>
                  <span className="text-xl font-semibold text-foreground">{s.value}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {(tool === "paraphrase" ||
        tool === "vocabulary" ||
        tool === "sentence" ||
        tool === "outline") && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="bg-paper lg:col-span-6">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                {tool === "paraphrase" && "Paraphrasing câu / đoạn văn (tối đa 1.500 ký tự)"}
                {tool === "vocabulary" && "Nâng cấp từ vựng học thuật (tối đa 2.000 ký tự)"}
                {tool === "sentence" && "Cải thiện cấu trúc câu (tối đa 1.200 ký tự)"}
                {tool === "outline" && "Lập dàn ý bài viết IELTS (tối đa 1.200 ký tự)"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {tool === "paraphrase" && (
                <div className="flex items-center gap-2 text-xs">
                  <Label>Văn phong:</Label>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value as typeof tone)}
                    className="h-8 rounded-md border bg-background px-2"
                  >
                    <option value="academic">Academic (IELTS)</option>
                    <option value="formal">Formal</option>
                    <option value="clear">Clear &amp; Natural</option>
                  </select>
                </div>
              )}
              {tool === "outline" && (
                <div className="flex items-center gap-2 text-xs">
                  <Button
                    type="button"
                    size="sm"
                    variant={outlineTask === 1 ? "default" : "outline"}
                    onClick={() => setOutlineTask(1)}
                  >
                    Task 1
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={outlineTask === 2 ? "default" : "outline"}
                    onClick={() => setOutlineTask(2)}
                  >
                    Task 2
                  </Button>
                </div>
              )}

              <Textarea
                rows={8}
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder={
                  tool === "outline"
                    ? "Dán đề bài IELTS Writing vào đây..."
                    : "Nhập câu hoặc đoạn văn tiếng Anh cần xử lý..."
                }
                className="bg-background font-serif text-base leading-7"
              />

              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-muted-foreground">{aiInput.length} ký tự</span>
                <Button
                  type="button"
                  disabled={aiLoading || !aiInput.trim()}
                  onClick={() => void runAiTool()}
                  className="gap-1.5"
                >
                  {aiLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Thực hiện với AI
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-paper lg:col-span-6">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Kết quả xử lý</CardTitle>
                {aiResult && (
                  <div className="flex items-center gap-1.5 font-mono text-[11px]">
                    <Badge variant="outline">{aiResult.model}</Badge>
                    <Badge variant="secondary">{aiResult.usage.totalTokenCount} tok</Badge>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {!aiResult ? (
                <p className="py-10 text-center text-xs text-muted-foreground">
                  Kết quả sẽ hiển thị tại đây sau khi bạn bấm Thực hiện. Đã bật cache tự động cho
                  yêu cầu trùng lặp.
                </p>
              ) : (
                <div className="space-y-3">
                  {typeof aiResult.data["paraphrased"] === "string" && (
                    <div className="rounded-md border bg-background p-3 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="eyebrow">Bản Paraphrase chính</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-xs"
                          onClick={() => void copyString(String(aiResult.data["paraphrased"]))}
                        >
                          <Copy className="mr-1 h-3 w-3" /> Chép
                        </Button>
                      </div>
                      <p className="font-serif text-base leading-relaxed">
                        {String(aiResult.data["paraphrased"])}
                      </p>
                      {Array.isArray(aiResult.data["alternatives"]) &&
                        aiResult.data["alternatives"].length > 0 && (
                          <div className="border-t hairline pt-2 space-y-1 text-xs text-muted-foreground">
                            <span className="font-semibold text-foreground">Phương án khác:</span>
                            {(aiResult.data["alternatives"] as string[]).map((alt, idx) => (
                              <p key={idx}>• {alt}</p>
                            ))}
                          </div>
                        )}
                      {typeof aiResult.data["keyChangesVi"] === "string" && (
                        <p className="text-xs text-muted-foreground">
                          {String(aiResult.data["keyChangesVi"])}
                        </p>
                      )}
                    </div>
                  )}

                  {typeof aiResult.data["improved"] === "string" && (
                    <div className="rounded-md border bg-background p-3 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="eyebrow">Câu đã cải thiện</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-xs"
                          onClick={() => void copyString(String(aiResult.data["improved"]))}
                        >
                          <Copy className="mr-1 h-3 w-3" /> Chép
                        </Button>
                      </div>
                      <p className="font-serif text-base leading-relaxed">
                        {String(aiResult.data["improved"])}
                      </p>
                      {typeof aiResult.data["explanationVi"] === "string" && (
                        <p className="text-xs text-muted-foreground">
                          {String(aiResult.data["explanationVi"])}
                        </p>
                      )}
                    </div>
                  )}

                  {Array.isArray(aiResult.data["upgrades"]) && (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground">
                        {String(aiResult.data["overallNoteVi"] ?? "")}
                      </p>
                      {(
                        aiResult.data["upgrades"] as Array<{
                          original: string;
                          suggested: string;
                          partOfSpeech?: string;
                          explanationVi: string;
                        }>
                      ).map((u, idx) => (
                        <div
                          key={idx}
                          className="rounded-md border bg-background p-3 text-xs space-y-1"
                        >
                          <div className="font-mono">
                            <span className="line-through text-destructive">{u.original}</span> →{" "}
                            <span className="font-semibold text-primary">{u.suggested}</span>
                          </div>
                          <p className="text-muted-foreground">{u.explanationVi}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {typeof aiResult.data["thesis"] === "string" && (
                    <div className="space-y-3 text-xs">
                      <div className="rounded-md border bg-background p-3">
                        <span className="eyebrow block mb-1">Thesis Statement</span>
                        <p className="font-serif text-sm">{String(aiResult.data["thesis"])}</p>
                      </div>
                      {Array.isArray(aiResult.data["paragraphs"]) &&
                        (
                          aiResult.data["paragraphs"] as Array<{
                            heading: string;
                            mainIdea: string;
                            supportingPoints: string[];
                          }>
                        ).map((p, idx) => (
                          <div key={idx} className="rounded-md border bg-background p-3 space-y-1">
                            <p className="font-semibold">{p.heading}</p>
                            <p className="text-muted-foreground">{p.mainIdea}</p>
                            <ul className="list-disc pl-4 text-muted-foreground">
                              {p.supportingPoints.map((sp, i) => (
                                <li key={i}>{sp}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      {Array.isArray(aiResult.data["keyVocabulary"]) && (
                        <div className="flex flex-wrap gap-1.5">
                          {(aiResult.data["keyVocabulary"] as string[]).map((kw) => (
                            <Badge key={kw} variant="outline">
                              {kw}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tool === "linking" && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {LINKING_GROUPS.map((g) => (
            <Card key={g.group} className="bg-paper">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{g.group}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {g.words.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => void copyString(w)}
                    className="rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:border-primary/50"
                    title="Bấm để sao chép"
                  >
                    {w}
                  </button>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {tool === "vocab-bank" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <Input
              value={vocabSearch}
              onChange={(e) => setVocabSearch(e.target.value)}
              placeholder="Tìm collocation học thuật..."
              className="max-w-sm bg-paper"
            />
            <select
              value={vocabLevel}
              onChange={(e) => setVocabLevel(e.target.value)}
              className="h-9 rounded-md border bg-paper px-3 text-xs"
            >
              <option value="">Tất cả trình độ</option>
              {["A1", "A2", "B1", "B2", "C1"].map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          {vocabLoading ? (
            <p className="text-xs text-muted-foreground">Đang tải từ vựng học thuật...</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {(vocabBankData?.items ?? []).map((v) => (
                <Card key={v.id} className="bg-paper">
                  <CardContent className="p-4 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-serif text-base font-semibold text-primary">
                        {v.term}
                      </span>
                      {v.level && <Badge variant="outline">{v.level}</Badge>}
                    </div>
                    {typeof v.payload["meaning"] === "string" && (
                      <p className="text-foreground">{String(v.payload["meaning"])}</p>
                    )}
                    {typeof v.payload["example"] === "string" && (
                      <p className="italic text-muted-foreground">
                        &ldquo;{String(v.payload["example"])}&rdquo;
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tool === "samples" && (
        <div className="space-y-4">
          {samplesLoading ? (
            <p className="text-xs text-muted-foreground">Đang tải bài viết mẫu từ dataset...</p>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                {(samplesData?.items ?? []).map((s) => (
                  <Card key={s.id} className="bg-paper">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          <FileText className="mr-1 h-3 w-3" />
                          {s.task ? `Task ${s.task}` : "IELTS"} · {s.wordCount} từ
                        </Badge>
                        {s.scores.mean && (
                          <Badge variant="outline" className="font-mono text-[10px]">
                            Mean: {s.scores.mean}/9
                          </Badge>
                        )}
                      </div>
                      <CardTitle className="mt-1 font-serif text-base">
                        {s.promptTitle || s.promptId}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="max-h-56 overflow-y-auto whitespace-pre-line font-serif text-xs leading-relaxed text-muted-foreground">
                        {s.essay}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>
              <div className="flex justify-between items-center pt-2 text-xs font-mono">
                <span>Trang {samplesPage}</span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={samplesPage <= 1}
                    onClick={() => setSamplesPage((p) => p - 1)}
                  >
                    Trước
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!samplesData?.pagination.hasMore}
                    onClick={() => setSamplesPage((p) => p + 1)}
                  >
                    Sau
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
