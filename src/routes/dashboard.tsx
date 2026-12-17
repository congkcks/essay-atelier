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
import { ArrowRight, BookOpen, Flame, Target, TrendingUp } from "lucide-react";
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
  const { user } = useAuth();

  const { data: stats, isLoading } = useQuery({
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

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="font-serif text-3xl font-semibold">Dashboard tiến độ học tập</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Đăng nhập để theo dõi điểm số theo thời gian, lỗi thường gặp và lộ trình đề bài cá nhân
          hóa (không tốn token AI).
        </p>
        <Button className="mt-5" asChild>
          <Link to="/auth">Đăng nhập / Đăng ký</Link>
        </Button>
      </div>
    );
  }

  const criterionChartData = stats
    ? [
        { name: "Task (TR/TA)", score: stats.criterionAverages.tr ?? 0 },
        { name: "Coherence (CC)", score: stats.criterionAverages.cc ?? 0 },
        { name: "Lexical (LR)", score: stats.criterionAverages.lr ?? 0 },
        { name: "Grammar (GRA)", score: stats.criterionAverages.gra ?? 0 },
      ]
    : [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b hairline pb-5">
        <div>
          <p className="eyebrow">Thống kê học tập cá nhân</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold">Tiến độ của {user.displayName}</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Dữ liệu tính toán trực tiếp từ database PostgreSQL — hoàn toàn không gọi AI.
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

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-4">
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
                  <Flame className="h-6 w-6 text-mark" />
                  {stats?.summary.streakDays ?? 0} ngày
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="bg-paper lg:col-span-7">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <TrendingUp className="h-4 w-4 text-primary" />
                  Biểu đồ Band theo bài viết
                </CardTitle>
              </CardHeader>
              <CardContent>
                {stats?.scoreHistory && stats.scoreHistory.length > 0 ? (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={stats.scoreHistory}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis
                          domain={[0, 9]}
                          ticks={[0, 3, 5, 6, 7, 8, 9]}
                          tick={{ fontSize: 11 }}
                        />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="overallBand"
                          name="Band ước lượng"
                          stroke="oklch(0.27 0.075 262)"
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
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={criterionChartData}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 9]} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="score" fill="oklch(0.56 0.15 35)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Error Breakdown & Active Drafts */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="bg-paper lg:col-span-6">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Nhóm lỗi hay gặp gần đây</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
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
            <div className="grid gap-6 lg:grid-cols-12">
              <Card className="bg-paper lg:col-span-6">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Đề bài đề xuất tiếp theo</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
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
                          <span className="font-medium">{p.topic}</span>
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
                    <BookOpen className="h-4 w-4 text-primary" />
                    Luyện sửa lỗi trọng tâm (Nhóm {recs.focusErrorGroup})
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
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
