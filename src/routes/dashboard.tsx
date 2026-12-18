import { promptHeading } from "@/lib/prompt-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowRight, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, type WritingPromptItem } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBand } from "@/lib/scoring";

export const Route = createFileRoute("/dashboard")({
  component: DashboardPage,
});

function DashboardPage() {
  const { user, isLoading: authLoading } = useAuth();

  const {
    data: stats,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["statistics", "overview", user?.id],
    queryFn: () =>
      apiFetch<{
        summary: {
          totalSubmissions: number;
          completedEssays: number;
          totalWords: number;
          avgBand: number | null;
          bestBand: number | null;
          streakDays: number;
        };
        criterionAverages: {
          tr: number | null;
          cc: number | null;
          lr: number | null;
          gra: number | null;
        };
        weakestCriterion: string | null;
        errorBreakdown: Array<{ code: string; label: string; count: number }>;
        scoreHistory: Array<{
          id: string;
          date: string;
          topic: string;
          overallBand: number;
        }>;
        activeDrafts: Array<{
          promptId: string;
          wordCount: number;
          topic: string;
          task: number;
        }>;
        quota: { limit: number; used: number; remaining: number };
      }>("/api/statistics/overview"),
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  const { data: recs } = useQuery({
    queryKey: ["recommendations", user?.id],
    queryFn: () =>
      apiFetch<{
        recommendedPrompts: WritingPromptItem[];
        focusErrorGroup: string;
        recommendedDrills: Array<{
          id: string;
          incorrect: string;
          correct: string;
          category: string;
          explanationVi: string | null;
        }>;
      }>("/api/recommendations"),
    enabled: Boolean(user),
    staleTime: 60_000,
  });

  if (authLoading)
    return (
      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10" role="status">
        <Skeleton className="h-28" />
        <span className="sr-only">Đang tải tiến độ học tập</span>
      </div>
    );

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="font-serif text-3xl font-semibold">Tiến độ học tập</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Đăng nhập để xem điểm theo thời gian, lỗi thường gặp và các đề luyện tập phù hợp.
        </p>
        <Button className="mt-5" asChild>
          <Link to="/auth">Đăng nhập / Đăng ký</Link>
        </Button>
      </div>
    );
  }

  const criterionChartData = stats
    ? [
        { name: "Task (TR/TA)", score: stats.criterionAverages.tr },
        { name: "Coherence (CC)", score: stats.criterionAverages.cc },
        { name: "Lexical (LR)", score: stats.criterionAverages.lr },
        { name: "Grammar (GRA)", score: stats.criterionAverages.gra },
      ]
    : [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b hairline pb-5">
        <div>
          <h1 className="mt-1 font-serif text-3xl font-semibold">Tiến độ của {user.displayName}</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Xem band ước lượng, lỗi thường gặp và bài luyện tiếp theo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">
            <Target className="mr-1.5 h-3.5 w-3.5 text-primary" />
            Mục tiêu: Band {user.targetBand.toFixed(1)} ({user.cefrLevel})
          </Badge>
          {stats?.quota && (
            <Badge variant="secondary" className="font-mono">
              AI hôm nay: {stats.quota.remaining}/{stats.quota.limit} lượt
            </Badge>
          )}
        </div>
      </div>

      {isError ? (
        <div role="alert" className="rounded-xl border bg-paper p-6 text-sm">
          <p>Chưa tải được tiến độ học tập.</p>
          <Button variant="outline" className="mt-3" onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      ) : isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 rounded-lg" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="bg-paper">
              <CardContent className="p-5">
                <span className="text-xs text-muted-foreground">Bài đã hoàn thành</span>
                <p className="mt-1 font-mono text-3xl font-semibold">
                  {stats?.summary.completedEssays ?? 0}
                </p>
              </CardContent>
            </Card>
            <Card className="bg-paper">
              <CardContent className="p-5">
                <span className="text-xs text-muted-foreground">Band trung bình / Cao nhất</span>
                <p className="mt-1 font-mono text-3xl font-semibold text-primary">
                  {formatBand(stats?.summary.avgBand)}{" "}
                  <span className="text-base text-muted-foreground">
                    / {formatBand(stats?.summary.bestBand)}
                  </span>
                </p>
              </CardContent>
            </Card>
            <Card className="bg-paper">
              <CardContent className="p-5">
                <span className="text-xs text-muted-foreground">Tổng số từ đã luyện</span>
                <p className="mt-1 font-mono text-3xl font-semibold">
                  {(stats?.summary.totalWords ?? 0).toLocaleString("vi-VN")}
                </p>
              </CardContent>
            </Card>
            <Card className="bg-paper">
              <CardContent className="p-5">
                <span className="text-xs text-muted-foreground">Chuỗi ngày luyện tập</span>
                <p className="mt-1 flex items-center gap-2 font-mono text-3xl font-semibold">
                  {stats?.summary.streakDays ?? 0} ngày
                </p>
              </CardContent>
            </Card>
          </div>

          <div id="charts" className="grid gap-6 lg:grid-cols-12">
            <Card className="bg-paper lg:col-span-7">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  Biểu đồ Band theo bài viết
                </CardTitle>
              </CardHeader>
              <CardContent>
                {stats?.scoreHistory && stats.scoreHistory.length > 0 ? (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={stats.scoreHistory}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                        <XAxis
                          dataKey="date"
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          tickFormatter={(date) =>
                            new Intl.DateTimeFormat("vi-VN", {
                              day: "numeric",
                              month: "numeric",
                            }).format(new Date(date))
                          }
                        />
                        <YAxis
                          domain={[0, 9]}
                          ticks={[0, 3, 5, 6, 7, 8, 9]}
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                        />
                        <Tooltip
                          contentStyle={{
                            background: "var(--paper)",
                            borderColor: "var(--border)",
                            color: "var(--foreground)",
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="overallBand"
                          name="Band ước lượng"
                          stroke="var(--chart-1)"
                          strokeWidth={2.5}
                          dot={{ r: 4 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="py-16 text-center text-sm text-muted-foreground">
                    Chưa có bài chấm AI nào để vẽ biểu đồ điểm.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card className="bg-paper lg:col-span-5">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Điểm trung bình 4 tiêu chí</CardTitle>
              </CardHeader>
              <CardContent>
                {criterionChartData.some(({ score }) => score !== null) ? (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={criterionChartData}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                        />
                        <YAxis
                          domain={[0, 9]}
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                        />
                        <Tooltip
                          contentStyle={{
                            background: "var(--paper)",
                            borderColor: "var(--border)",
                            color: "var(--foreground)",
                          }}
                        />
                        <Bar dataKey="score" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="py-16 text-center text-sm text-muted-foreground">
                    Điểm từng tiêu chí sẽ hiện sau khi bạn chấm bài đầu tiên.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Error Breakdown & Active Drafts */}
          <div id="errors" className="grid gap-6 lg:grid-cols-12">
            <Card className="bg-paper lg:col-span-6">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Nhóm lỗi hay gặp gần đây</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {stats?.errorBreakdown.length === 0 && (
                  <p className="text-sm text-muted-foreground">Chưa có lỗi được ghi nhận.</p>
                )}
                {stats?.errorBreakdown.map((eb) => (
                  <div key={eb.code} className="flex items-center justify-between text-sm">
                    <span>{eb.label}</span>
                    <Badge variant="secondary" className="font-mono">
                      {eb.count} lỗi
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="bg-paper lg:col-span-6">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Bài đang viết dở</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {stats?.activeDrafts && stats.activeDrafts.length > 0 ? (
                  stats.activeDrafts.map((d) => (
                    <Link
                      key={d.promptId}
                      to="/write"
                      search={{ promptId: d.promptId }}
                      className="flex items-center justify-between rounded-md border bg-background p-3 text-sm hover:border-primary/40"
                    >
                      <div>
                        <span className="font-medium">{d.topic}</span>
                        <span className="ml-2 font-mono text-xs text-muted-foreground">
                          Task {d.task} · {d.wordCount} từ
                        </span>
                      </div>
                      <ArrowRight className="h-4 w-4 text-primary" />
                    </Link>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">Không có bản nháp dở.</p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Personalized Next Drills & Prompts */}
          {recs && (
            <div id="recommendations" className="grid gap-6 lg:grid-cols-12">
              <Card className="bg-paper lg:col-span-6">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Đề bài đề xuất tiếp theo</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {recs.recommendedPrompts.length === 0 && (
                    <p className="text-sm text-muted-foreground">Chưa có đề được đề xuất.</p>
                  )}
                  {recs.recommendedPrompts.map((p) => (
                    <Link
                      key={p.id}
                      to="/write"
                      search={{ promptId: p.id }}
                      className="flex items-center justify-between rounded-md border bg-background p-3 text-sm hover:border-primary/40"
                    >
                      <div className="pr-3">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className="text-[10px]">
                            Task {p.task}
                          </Badge>
                          <span className="font-medium">{promptHeading(p)}</span>
                        </div>
                        <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                          {p.prompt}
                        </p>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-primary" />
                    </Link>
                  ))}
                </CardContent>
              </Card>

              <Card className="bg-paper lg:col-span-6">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    Luyện sửa lỗi trọng tâm
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {recs.recommendedDrills.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Gợi ý sửa lỗi sẽ xuất hiện khi có bài viết phù hợp.
                    </p>
                  )}
                  {recs.recommendedDrills.map((dr) => (
                    <div
                      key={dr.id}
                      className="rounded-md border bg-background p-3 text-xs space-y-1"
                    >
                      <p className="font-mono">
                        <span className="line-through text-destructive">{dr.incorrect}</span> →{" "}
                        <span className="font-semibold text-success">{dr.correct}</span>
                      </p>
                      {dr.explanationVi && (
                        <p className="text-muted-foreground">{dr.explanationVi}</p>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
