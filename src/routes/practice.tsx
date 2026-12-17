import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, CheckCircle2, Search, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch, ERROR_CODE_META } from "@/lib/api";

export const Route = createFileRoute("/practice")({
  component: PracticePage,
});

function PracticePage() {
  const [errGroup, setErrGroup] = useState("");
  const [errSearch, setErrSearch] = useState("");
  const [errPage, setErrPage] = useState(1);

  const [grammarLevel, setGrammarLevel] = useState("");
  const [grammarAnswers, setGrammarAnswers] = useState<
    Record<
      string,
      { selected: string; isCorrect: boolean; correctAnswer: string; explanationVi: string }
    >
  >({});

  const [vocabType, setVocabType] = useState("vocabulary");
  const [vocabLevel, setVocabLevel] = useState("");
  const [vocabSearch, setVocabSearch] = useState("");

  const [dictQuery, setDictQuery] = useState("");
  const [revealedPractice, setRevealedPractice] = useState<Record<string, boolean>>({});

  const { data: errorsData, isLoading: errLoading } = useQuery({
    queryKey: ["dataset", "errors", errGroup, errSearch, errPage],
    queryFn: () => {
      const sp = new URLSearchParams({ page: String(errPage), limit: "15" });
      if (errGroup) sp.set("group", errGroup);
      if (errSearch.trim()) sp.set("search", errSearch.trim());
      return apiFetch<{
        items: Array<{
          id: string;
          incorrect: string;
          correct: string;
          category: string;
          errorGroup: "G" | "V" | "C" | "T";
          cefrLevel: string | null;
          explanationVi: string | null;
          explanationEn: string | null;
        }>;
        pagination: { page: number; totalPages: number; total: number };
      }>(`/api/dataset/errors?${sp.toString()}`);
    },
  });

  const { data: grammarData, isLoading: grammarLoading } = useQuery({
    queryKey: ["dataset", "grammar", grammarLevel],
    queryFn: () => {
      const sp = new URLSearchParams({ limit: "20" });
      if (grammarLevel) sp.set("level", grammarLevel);
      return apiFetch<{
        items: Array<{
          id: string;
          category: string;
          level: string;
          question: string;
          options: string[];
        }>;
      }>(`/api/dataset/grammar?${sp.toString()}`);
    },
  });

  const { data: vocabData, isLoading: vocabLoading } = useQuery({
    queryKey: ["dataset", "vocabulary", vocabType, vocabLevel, vocabSearch],
    queryFn: () => {
      const sp = new URLSearchParams({ itemType: vocabType, limit: "24" });
      if (vocabLevel) sp.set("level", vocabLevel);
      if (vocabSearch.trim()) sp.set("search", vocabSearch.trim());
      return apiFetch<{
        items: Array<{
          id: string;
          itemType: string;
          level: string | null;
          topic: string | null;
          term: string | null;
          payload: Record<string, unknown>;
        }>;
      }>(`/api/dataset/vocabulary?${sp.toString()}`);
    },
  });

  const { data: translationData } = useQuery({
    queryKey: ["dataset", "practice", "translation"],
    queryFn: () =>
      apiFetch<{
        items: Array<{ id: string; sentence_vi: string; accepted_answers: string[] }>;
      }>("/api/dataset/practice?type=translation"),
  });

  const { data: paraphraseData } = useQuery({
    queryKey: ["dataset", "practice", "paraphrase"],
    queryFn: () =>
      apiFetch<{
        items: Array<{ id: string; sentence: string; accepted_answers: string[] }>;
      }>("/api/dataset/practice?type=paraphrase"),
  });

  const { data: dictData } = useQuery({
    queryKey: ["dataset", "dictionary", dictQuery],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          term: string;
          definition: string;
          familiarityRank: number | null;
        }>;
      }>(`/api/dataset/dictionary?q=${encodeURIComponent(dictQuery)}`),
    enabled: dictQuery.trim().length >= 2,
  });

  const handleSelectGrammar = async (id: string, option: string) => {
    const res = await apiFetch<{
      isCorrect: boolean;
      correctAnswer: string;
      explanationVi: string;
    }>("/api/dataset/grammar/check", {
      method: "POST",
      body: JSON.stringify({ id, selectedOption: option }),
    });
    setGrammarAnswers((prev) => ({
      ...prev,
      [id]: { selected: option, ...res },
    }));
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-6">
      <div className="border-b hairline pb-5">
        <p className="eyebrow">Học liệu chuẩn hóa (0 token AI)</p>
        <h1 className="mt-1 font-serif text-3xl font-semibold">
          Thư viện lỗi sai, ngữ pháp &amp; từ vựng A1 – C2
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Khai thác trực tiếp từ bộ dữ liệu luyện viết tiếng Anh đã nhập vào PostgreSQL.
        </p>
      </div>

      <Tabs defaultValue="errors" className="space-y-6">
        <TabsList className="flex flex-wrap h-auto gap-1 bg-paper border p-1">
          <TabsTrigger value="errors">Thư viện lỗi sai</TabsTrigger>
          <TabsTrigger value="grammar">Trắc nghiệm ngữ pháp</TabsTrigger>
          <TabsTrigger value="vocabulary">Từ vựng &amp; Collocations</TabsTrigger>
          <TabsTrigger value="drills">Dịch Việt–Anh &amp; Paraphrase</TabsTrigger>
          <TabsTrigger value="dictionary">Từ điển tham khảo</TabsTrigger>
        </TabsList>

        <TabsContent value="errors" className="space-y-4">
          <div className="flex flex-wrap gap-3 rounded-lg border bg-paper p-4">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={errSearch}
                onChange={(e) => {
                  setErrSearch(e.target.value);
                  setErrPage(1);
                }}
                placeholder="Tìm câu sai, câu sửa hoặc chủ điểm..."
                className="pl-9 bg-background"
              />
            </div>
            <select
              value={errGroup}
              onChange={(e) => {
                setErrGroup(e.target.value);
                setErrPage(1);
              }}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="">Tất cả nhóm lỗi</option>
              <option value="G">Ngữ pháp (G)</option>
              <option value="V">Từ vựng (V)</option>
              <option value="C">Mạch lạc (C)</option>
              <option value="T">Cấu trúc (T)</option>
            </select>
          </div>

          {errLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {errorsData?.items.map((item) => (
                <Card key={item.id} className="bg-paper">
                  <CardContent className="p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <Badge
                        variant="outline"
                        className={
                          ERROR_CODE_META[item.errorGroup]?.badgeClass ??
                          ERROR_CODE_META.G.badgeClass
                        }
                      >
                        {item.category}
                      </Badge>
                      {item.cefrLevel && (
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          {item.cefrLevel}
                        </Badge>
                      )}
                    </div>
                    <p className="font-mono text-sm">
                      <span className="line-through text-destructive">{item.incorrect}</span>
                    </p>
                    <p className="font-mono text-sm font-semibold text-success">→ {item.correct}</p>
                    {(item.explanationVi || item.explanationEn) && (
                      <p className="text-muted-foreground leading-relaxed">
                        {item.explanationVi || item.explanationEn}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {errorsData && errorsData.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-muted-foreground">
                Trang {errorsData.pagination.page} / {errorsData.pagination.totalPages} (
                {errorsData.pagination.total} mẫu)
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={errPage <= 1}
                  onClick={() => setErrPage((p) => p - 1)}
                >
                  Trước
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={errPage >= errorsData.pagination.totalPages}
                  onClick={() => setErrPage((p) => p + 1)}
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="grammar" className="space-y-4">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Trình độ:</span>
            {["", "A2", "B1", "B2", "C1"].map((lvl) => (
              <Button
                key={lvl || "all"}
                size="sm"
                variant={grammarLevel === lvl ? "default" : "outline"}
                onClick={() => setGrammarLevel(lvl)}
              >
                {lvl || "Tất cả"}
              </Button>
            ))}
          </div>

          {grammarLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {grammarData?.items.map((q) => {
                const ans = grammarAnswers[q.id];
                return (
                  <Card key={q.id} className="bg-paper">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <Badge variant="outline">{q.category}</Badge>
                        <Badge variant="secondary" className="font-mono">
                          {q.level}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <p className="font-serif text-base">{q.question}</p>
                      <div className="flex flex-wrap gap-2">
                        {q.options.map((opt) => (
                          <Button
                            key={opt}
                            size="sm"
                            variant={
                              ans?.selected === opt
                                ? ans.isCorrect
                                  ? "default"
                                  : "destructive"
                                : "outline"
                            }
                            onClick={() => void handleSelectGrammar(q.id, opt)}
                          >
                            {opt}
                          </Button>
                        ))}
                      </div>
                      {ans && (
                        <div className="rounded-md border bg-background p-3 text-xs space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold">
                            {ans.isCorrect ? (
                              <span className="text-success flex items-center gap-1">
                                <CheckCircle2 className="h-4 w-4" /> Chính xác!
                              </span>
                            ) : (
                              <span className="text-destructive flex items-center gap-1">
                                <XCircle className="h-4 w-4" /> Đáp án đúng: {ans.correctAnswer}
                              </span>
                            )}
                          </div>
                          <p className="text-muted-foreground">{ans.explanationVi}</p>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="vocabulary" className="space-y-4">
          <div className="flex flex-wrap gap-3 rounded-lg border bg-paper p-4">
            <select
              value={vocabType}
              onChange={(e) => setVocabType(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="vocabulary">Từ vựng theo chủ đề</option>
              <option value="collocation">Collocations</option>
              <option value="idiom">Idioms</option>
              <option value="phrasal_verb">Phrasal Verbs</option>
              <option value="confusing_word">Từ dễ nhầm lẫn</option>
              <option value="verb_form">Dạng động từ</option>
            </select>
            <select
              value={vocabLevel}
              onChange={(e) => setVocabLevel(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="">Mọi trình độ</option>
              {["A1", "A2", "B1", "B2", "C1"].map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
            <Input
              value={vocabSearch}
              onChange={(e) => setVocabSearch(e.target.value)}
              placeholder="Tìm từ hoặc chủ đề..."
              className="flex-1 min-w-[200px] bg-background"
            />
          </div>

          {vocabLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {vocabData?.items.map((v) => (
                <Card key={v.id} className="bg-paper">
                  <CardContent className="p-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-serif text-base font-semibold text-foreground">
                        {v.term || String(v.payload["term"] ?? "")}
                      </span>
                      {v.level && (
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          {v.level}
                        </Badge>
                      )}
                    </div>
                    {v.topic && <p className="text-[11px] text-primary">{v.topic}</p>}
                    {typeof v.payload["meaning"] === "string" && (
                      <p className="text-muted-foreground">{v.payload["meaning"]}</p>
                    )}
                    {typeof v.payload["example"] === "string" && (
                      <p className="italic text-foreground/80">“{v.payload["example"]}”</p>
                    )}
                    {typeof v.payload["past_simple"] === "string" && (
                      <p className="font-mono text-[11px] text-muted-foreground">
                        V2: {v.payload["past_simple"]} · V3:{" "}
                        {String(v.payload["past_participle"] ?? "")}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="drills" className="grid gap-6 md:grid-cols-2">
          <Card className="bg-paper">
            <CardHeader>
              <CardTitle className="text-base">Luyện dịch Việt – Anh</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {translationData?.items.map((t) => (
                <div key={t.id} className="rounded-md border bg-background p-3 space-y-2">
                  <p className="font-medium">{t.sentence_vi}</p>
                  {revealedPractice[t.id] ? (
                    <p className="font-mono text-xs text-success">
                      Tham khảo: {t.accepted_answers?.join(" / ")}
                    </p>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setRevealedPractice((p) => ({ ...p, [t.id]: true }))}
                    >
                      Xem gợi ý tiếng Anh
                    </Button>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="bg-paper">
            <CardHeader>
              <CardTitle className="text-base">Luyện Paraphrase học thuật</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {paraphraseData?.items.map((p) => (
                <div key={p.id} className="rounded-md border bg-background p-3 space-y-2">
                  <p className="font-serif">{p.sentence}</p>
                  {revealedPractice[p.id] ? (
                    <p className="font-mono text-xs text-success">
                      Gợi ý: {p.accepted_answers?.join(" / ")}
                    </p>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setRevealedPractice((prev) => ({ ...prev, [p.id]: true }))}
                    >
                      Xem câu paraphrase
                    </Button>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="dictionary" className="space-y-4">
          <div className="max-w-md">
            <Input
              value={dictQuery}
              onChange={(e) => setDictQuery(e.target.value)}
              placeholder="Nhập từ tiếng Anh (ít nhất 2 ký tự)..."
              className="bg-paper"
            />
          </div>
          {dictData?.items && dictData.items.length > 0 ? (
            <div className="grid gap-3 md:grid-cols-2">
              {dictData.items.map((d) => (
                <Card key={d.id} className="bg-paper">
                  <CardContent className="p-4 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-serif text-lg font-semibold">{d.term}</span>
                      {d.familiarityRank && (
                        <Badge variant="outline" className="font-mono text-[10px]">
                          Rank #{d.familiarityRank}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">{d.definition}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground flex items-center gap-2">
              <BookOpen className="h-4 w-4" />
              Tra cứu từ điển mở Linguabase (nếu đã import `--include-dictionary`).
            </p>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
