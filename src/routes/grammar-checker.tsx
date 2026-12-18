import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, CheckCircle2, Copy, FileCheck2, Loader2, Sparkles, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, ERROR_CODE_META, type LocalAnalysisResult } from "@/lib/api";

export const Route = createFileRoute("/grammar-checker")({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: typeof search["tab"] === "string" ? search["tab"] : undefined,
  }),
  component: GrammarCheckerPage,
});

interface AiGrammarIssue {
  type: "grammar" | "spelling" | "punctuation" | "style";
  original: string;
  correction: string;
  explanationVi: string;
}

interface GrammarCheckApiResponse {
  source: "local" | "cache" | "ai";
  cacheHit: boolean;
  model: string;
  latencyMs: number;
  usage: { totalTokenCount: number };
  localAnalysis: LocalAnalysisResult;
  result: {
    correctedText: string;
    summaryVi: string;
    issues: AiGrammarIssue[];
  } | null;
}

function GrammarCheckerPage() {
  const { tab: searchTab } = Route.useSearch();
  const [tab, setTab] = useState<"grammar" | "spelling" | "rewrite" | "explain">(
    (searchTab as "grammar" | "spelling" | "rewrite" | "explain") || "grammar",
  );
  const [text, setText] = useState(
    "Many peoples believes that enviroment protection is very important, despite of high cost. I am interested on learning how to write a effective essay.",
  );
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [response, setResponse] = useState<GrammarCheckApiResponse | null>(null);
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (
      searchTab === "grammar" ||
      searchTab === "spelling" ||
      searchTab === "rewrite" ||
      searchTab === "explain"
    ) {
      setTab(searchTab);
    }
  }, [searchTab]);

  const runCheck = async (useAi: boolean) => {
    const trimmed = text.trim();
    if (!trimmed) {
      toast.error("Vui lòng nhập câu hoặc đoạn văn tiếng Anh để kiểm tra.");
      return;
    }
    if (trimmed.length > 4000) {
      toast.error("Vui lòng kiểm tra tối đa 4.000 ký tự mỗi lần để tiết kiệm token.");
      return;
    }

    if (useAi) setLoadingAi(true);
    else setLoadingLocal(true);

    try {
      const res = await apiFetch<GrammarCheckApiResponse>("/api/tools/grammar-check", {
        method: "POST",
        body: JSON.stringify({ text: trimmed, mode: tab, useAi }),
      });
      setResponse(res);
      setDismissedKeys(new Set());
      toast.success(
        useAi
          ? res.cacheHit
            ? "Đã trả về kết quả từ cache (0 token AI)."
            : `Kiểm tra AI xong (${res.model}, ${res.usage.totalTokenCount} tokens).`
          : `Kiểm tra cục bộ xong: ${res.localAnalysis.issues.length} gợi ý (0 token AI).`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể kiểm tra ngữ pháp.");
    } finally {
      setLoadingLocal(false);
      setLoadingAi(false);
    }
  };

  const applySingleFix = (original: string, correction: string) => {
    if (!text.includes(original)) {
      toast.info("Đoạn gốc đã được thay đổi trước đó.");
      return;
    }
    setText((prev) => prev.replace(original, correction));
    toast.success("Đã áp dụng sửa lỗi vào văn bản.");
  };

  const applyAllAiText = () => {
    if (!response?.result?.correctedText) return;
    setText(response.result.correctedText);
    toast.success("Đã áp dụng toàn bộ bản sửa.");
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Đã sao chép văn bản.");
    } catch {
      toast.error("Không thể sao chép vào clipboard.");
    }
  };

  const localIssues = (response?.localAnalysis.issues ?? []).filter(
    (i) => !dismissedKeys.has(`loc:${i.id}`),
  );
  const aiIssues = (response?.result?.issues ?? []).filter(
    (i, idx) => !dismissedKeys.has(`ai:${idx}:${i.original}`),
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b hairline pb-5">
        <div>
          <p className="eyebrow">Grammar &amp; Spelling Checker</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold tracking-tight">
            Kiểm tra ngữ pháp, chính tả &amp; sửa câu
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Ưu tiên kiểm tra cục bộ miễn phí (0 token). Chỉ gọi AI trong 1 request gộp khi bạn chủ
            động bấm Kiểm tra bằng AI.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link to="/practice">Luyện tập theo kho lỗi thường gặp</Link>
        </Button>
      </div>

      <ToggleGroup
        type="single"
        aria-label="Chế độ kiểm tra"
        className="mode-picker"
        value={tab}
        onValueChange={(v) => {
          if (v) setTab(v as typeof tab);
        }}
      >
        <ToggleGroupItem value="grammar">Ngữ pháp</ToggleGroupItem>
        <ToggleGroupItem value="spelling">Chính tả</ToggleGroupItem>
        <ToggleGroupItem value="rewrite">Sửa câu</ToggleGroupItem>
        <ToggleGroupItem value="explain">Giải thích</ToggleGroupItem>
      </ToggleGroup>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Text Editor */}
        <Card className="bg-paper lg:col-span-6">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-primary" />
              Văn bản cần kiểm tra (tối đa 4.000 ký tự)
            </CardTitle>
            <Button type="button" variant="ghost" size="sm" onClick={() => void copyText()}>
              <Copy className="mr-1.5 h-3.5 w-3.5" /> Sao chép
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              rows={11}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Dán một câu hoặc đoạn văn tiếng Anh vào đây..."
              className="bg-background font-serif text-base leading-7"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-muted-foreground">{text.length} / 4000 ký tự</span>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={loadingLocal || loadingAi || !text.trim()}
                  onClick={() => void runCheck(false)}
                  className="gap-1.5"
                >
                  {loadingLocal ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  Kiểm tra cục bộ (0 token)
                </Button>
                <Button
                  type="button"
                  disabled={loadingLocal || loadingAi || !text.trim()}
                  onClick={() => void runCheck(true)}
                  className="gap-1.5"
                >
                  {loadingAi ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Kiểm tra bằng AI
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Right: Results */}
        <div className="lg:col-span-6 space-y-4">
          {!response ? (
            <Card className="bg-paper">
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                Bấm &ldquo;Kiểm tra cục bộ&rdquo; để quét lỗi chính tả, hòa hợp chủ-vị, giới từ ngay
                lập tức (0 token), hoặc bấm &ldquo;Kiểm tra bằng AI&rdquo; để nhận bản sửa toàn
                diện.
              </CardContent>
            </Card>
          ) : (
            <>
              {response.result && (
                <Card className="bg-paper border-primary/30">
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="text-base">Kết quả AI ({response.model})</CardTitle>
                      <div className="flex items-center gap-1.5 font-mono text-[11px]">
                        <Badge variant="outline">{response.latencyMs}ms</Badge>
                        <Badge variant="secondary">{response.usage.totalTokenCount} tokens</Badge>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    <p className="text-foreground leading-relaxed">{response.result.summaryVi}</p>
                    <div className="rounded-md border bg-background p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="eyebrow">Văn bản gợi ý đã sửa</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={applyAllAiText}
                          className="h-7 text-xs"
                        >
                          <Check className="mr-1 h-3 w-3" /> Áp dụng tất cả
                        </Button>
                      </div>
                      <p className="font-serif text-sm leading-relaxed text-foreground">
                        {response.result.correctedText}
                      </p>
                    </div>

                    {aiIssues.length > 0 && (
                      <div className="space-y-2">
                        {aiIssues.map((iss, idx) => {
                          const key = `ai:${idx}:${iss.original}`;
                          return (
                            <div
                              key={key}
                              className="rounded-md border bg-background p-3 space-y-1.5"
                            >
                              <div className="flex items-center justify-between">
                                <Badge variant="outline" className="uppercase text-[10px]">
                                  {iss.type}
                                </Badge>
                                <div className="flex items-center gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-2 text-[11px]"
                                    onClick={() => applySingleFix(iss.original, iss.correction)}
                                  >
                                    <Check className="mr-1 h-3 w-3" /> Sửa
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-1.5 text-muted-foreground"
                                    onClick={() => setDismissedKeys((s) => new Set([...s, key]))}
                                    title="Bỏ qua"
                                  >
                                    <X className="h-3 w-3" />
                                  </Button>
                                </div>
                              </div>
                              <p className="font-mono">
                                <span className="line-through text-destructive">
                                  {iss.original}
                                </span>{" "}
                                →{" "}
                                <span className="font-semibold text-success">{iss.correction}</span>
                              </p>
                              <p className="text-muted-foreground">{iss.explanationVi}</p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              <Card className="bg-paper">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-semibold">
                      Kiểm tra quy tắc cục bộ (0 token AI)
                    </CardTitle>
                    <Badge variant="outline" className="font-mono text-xs">
                      {localIssues.length} phát hiện
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {localIssues.length === 0 ? (
                    <p className="flex items-center gap-1.5 text-success">
                      <CheckCircle2 className="h-4 w-4" /> Không phát hiện lỗi quy tắc cơ bản.
                    </p>
                  ) : (
                    localIssues.map((iss) => {
                      const key = `loc:${iss.id}`;
                      return (
                        <div
                          key={iss.id}
                          className="rounded-md border bg-background p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${ERROR_CODE_META[iss.code].badgeClass}`}
                            >
                              {ERROR_CODE_META[iss.code].label} · {iss.category}
                            </Badge>
                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-2 text-[11px]"
                                onClick={() => applySingleFix(iss.original, iss.correction)}
                              >
                                <Check className="mr-1 h-3 w-3" /> Áp dụng
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-1.5 text-muted-foreground"
                                onClick={() => setDismissedKeys((s) => new Set([...s, key]))}
                              >
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          </div>
                          <p className="font-mono">
                            <span className="line-through text-destructive">{iss.original}</span> →{" "}
                            <span className="font-semibold text-success">{iss.correction}</span>
                          </p>
                          <p className="text-muted-foreground">{iss.explanationVi}</p>
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
