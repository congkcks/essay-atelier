import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Cpu, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/admin")({
  component: AdminPage,
});

interface RuntimeSettings {
  aiEnabled: boolean;
  fastModeEnabled: boolean;
  deepModeEnabled: boolean;
  defaultDailyQuota: number;
  minWords: number;
  maxWords: number;
  fastMaxTokens: number;
  deepMaxTokens: number;
  aiConcurrency: number;
  dailyGlobalTokenBudget: number;
  monthlyGlobalTokenBudget: number;
}

function AdminPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [testingAi, setTestingAi] = useState(false);

  const isAdmin = user?.role === "admin";

  const { data: overview } = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () =>
      apiFetch<{
        counts: {
          usersCount: number;
          promptsCount: number;
          submissionsCount: number;
          activeJobsCount: number;
        };
        aiUsage: {
          aiCalls: number;
          cacheHits: number;
          cacheHitRate: number;
          errorCount: number;
          totalTokens: number;
          tokens24h: number;
          estimatedCostUsd: number;
          avgLatencyMs: number;
          requestsSaved: number;
        };
        providerStatus: {
          mode: string;
          configured: boolean;
          maskedApiKey: string;
          baseUrl: string;
          model: string;
          circuitOpen: boolean;
          activeRequests: number;
        };
        recentErrors: Array<{
          id: string;
          operation: string;
          status: string;
          errorCode: string | null;
          createdAt: string;
        }>;
      }>("/api/admin/overview"),
    enabled: isAdmin,
  });

  const { data: settingsData } = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: () => apiFetch<{ runtime: RuntimeSettings }>("/api/admin/settings"),
    enabled: isAdmin,
  });

  const { data: usersData } = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          email: string;
          displayName: string;
          role: string;
          dailyAiQuota: number;
          isActive: boolean;
        }>;
      }>("/api/admin/users"),
    enabled: isAdmin,
  });

  const { data: jobsData } = useQuery({
    queryKey: ["admin", "jobs"],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          mode: string;
          status: string;
          attempts: number;
          errorCode: string | null;
          createdAt: string;
        }>;
      }>("/api/admin/jobs"),
    enabled: isAdmin,
  });

  const { data: logsData } = useQuery({
    queryKey: ["admin", "dataset-logs"],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          filePath: string;
          recordType: string;
          totalRead: number;
          importedCount: number;
          skippedCount: number;
          errorCount: number;
          createdAt: string;
        }>;
      }>("/api/admin/dataset-logs"),
    enabled: isAdmin,
  });

  const [draftSettings, setDraftSettings] = useState<Partial<RuntimeSettings>>({});
  const effectiveSettings = settingsData?.runtime
    ? { ...settingsData.runtime, ...draftSettings }
    : null;

  if (!user || !isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-3">
        <ShieldAlert className="mx-auto h-10 w-10 text-destructive" />
        <h1 className="font-serif text-2xl font-semibold">Truy cập hạn chế</h1>
        <p className="text-sm text-muted-foreground">
          Trang quản trị chỉ dành cho tài khoản có quyền admin.
        </p>
        <Button variant="outline" asChild>
          <Link to="/">Về trang chủ</Link>
        </Button>
      </div>
    );
  }

  const handleTestAi = async () => {
    setTestingAi(true);
    try {
      const res = await apiFetch<{ ok: boolean; model: string; latencyMs: number; tokens: number }>(
        "/api/admin/ai/test",
        { method: "POST" },
      );
      toast.success(`Kết nối AI OK (${res.model}, ${res.latencyMs}ms, ${res.tokens} tokens)`);
      await queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Test kết nối AI thất bại.");
    } finally {
      setTestingAi(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!effectiveSettings) return;
    try {
      await apiFetch("/api/admin/settings", {
        method: "PATCH",
        body: JSON.stringify(effectiveSettings),
      });
      setDraftSettings({});
      toast.success("Đã lưu cấu hình vận hành AI.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "settings"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lưu cấu hình thất bại.");
    }
  };

  const handleToggleUser = async (id: string, isActive: boolean) => {
    await apiFetch(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: !isActive }),
    });
    await queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b hairline pb-5">
        <div>
          <p className="eyebrow">Quản trị hệ thống</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold">
            Giám sát AI, Quota, Jobs &amp; Dataset
          </h1>
        </div>
        <Button onClick={() => void handleTestAi()} disabled={testingAi} className="gap-2">
          {testingAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cpu className="h-4 w-4" />}
          Kiểm tra kết nối AI (Chủ đích)
        </Button>
      </div>

      {/* KPI Strip */}
      {overview && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="bg-paper">
            <CardContent className="p-4">
              <span className="text-xs text-muted-foreground">
                AI Calls / Tiết kiệm (Cache + Local)
              </span>
              <p className="mt-1 font-mono text-2xl font-semibold">
                {overview.aiUsage.aiCalls}{" "}
                <span className="text-sm text-success">
                  ({overview.aiUsage.requestsSaved} saved)
                </span>
              </p>
              <span className="text-[11px] text-muted-foreground">
                Cache hit rate: {overview.aiUsage.cacheHitRate}%
              </span>
            </CardContent>
          </Card>

          <Card className="bg-paper">
            <CardContent className="p-4">
              <span className="text-xs text-muted-foreground">Tổng Token / 24h</span>
              <p className="mt-1 font-mono text-2xl font-semibold">
                {overview.aiUsage.totalTokens.toLocaleString("en-US")}
              </p>
              <span className="text-[11px] text-muted-foreground">
                24h: {overview.aiUsage.tokens24h.toLocaleString("en-US")} · ~$
                {overview.aiUsage.estimatedCostUsd.toFixed(4)}
              </span>
            </CardContent>
          </Card>

          <Card className="bg-paper">
            <CardContent className="p-4">
              <span className="text-xs text-muted-foreground">Latency TB / Lỗi AI</span>
              <p className="mt-1 font-mono text-2xl font-semibold">
                {overview.aiUsage.avgLatencyMs}ms{" "}
                <span className="text-sm text-destructive">
                  / {overview.aiUsage.errorCount} lỗi
                </span>
              </p>
              <span className="text-[11px] text-muted-foreground">
                Circuit: {overview.providerStatus.circuitOpen ? "OPEN" : "CLOSED"}
              </span>
            </CardContent>
          </Card>

          <Card className="bg-paper">
            <CardContent className="p-4">
              <span className="text-xs text-muted-foreground">Dữ liệu hệ thống</span>
              <p className="mt-1 font-mono text-2xl font-semibold">
                {overview.counts.promptsCount} đề · {overview.counts.usersCount} user
              </p>
              <span className="text-[11px] text-muted-foreground">
                {overview.counts.submissionsCount} bài nộp · {overview.counts.activeJobsCount} job
                chạy
              </span>
            </CardContent>
          </Card>
        </div>
      )}

      <Tabs defaultValue="config" className="space-y-4">
        <TabsList className="bg-paper border max-sm:h-auto max-sm:max-w-full max-sm:flex-wrap max-sm:justify-start">
          <TabsTrigger value="config">Cấu hình AI</TabsTrigger>
          <TabsTrigger value="users">Người dùng</TabsTrigger>
          <TabsTrigger value="jobs">Hàng đợi</TabsTrigger>
          <TabsTrigger value="dataset">Nhật ký dữ liệu</TabsTrigger>
        </TabsList>

        <TabsContent value="config" className="grid gap-6 lg:grid-cols-12">
          <Card className="bg-paper lg:col-span-7">
            <CardHeader>
              <CardTitle className="text-base">Giới hạn token, độ dài &amp; Kill switch</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {effectiveSettings && (
                <>
                  <div className="flex items-center justify-between rounded border bg-background p-3">
                    <div>
                      <p className="font-medium">Bật hệ thống AI (Kill switch)</p>
                      <p className="text-xs text-muted-foreground">
                        Tắt ngay lập tức khi vượt ngân sách hoặc nhà cung cấp lỗi.
                      </p>
                    </div>
                    <Switch
                      checked={effectiveSettings.aiEnabled}
                      onCheckedChange={(v) => setDraftSettings((d) => ({ ...d, aiEnabled: v }))}
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex items-center justify-between rounded border bg-background p-3">
                      <span className="text-xs font-medium">Chế độ chấm nhanh</span>
                      <Switch
                        checked={effectiveSettings.fastModeEnabled}
                        onCheckedChange={(v) =>
                          setDraftSettings((d) => ({ ...d, fastModeEnabled: v }))
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between rounded border bg-background p-3">
                      <span className="text-xs font-medium">Phân tích chuyên sâu</span>
                      <Switch
                        checked={effectiveSettings.deepModeEnabled}
                        onCheckedChange={(v) =>
                          setDraftSettings((d) => ({ ...d, deepModeEnabled: v }))
                        }
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <Label className="text-xs">Fast max_tokens</Label>
                      <Input
                        type="number"
                        value={effectiveSettings.fastMaxTokens}
                        onChange={(e) =>
                          setDraftSettings((d) => ({
                            ...d,
                            fastMaxTokens: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Deep max_tokens</Label>
                      <Input
                        type="number"
                        value={effectiveSettings.deepMaxTokens}
                        onChange={(e) =>
                          setDraftSettings((d) => ({
                            ...d,
                            deepMaxTokens: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                    <div>
                      <Label className="text-xs">AI Concurrency</Label>
                      <Input
                        type="number"
                        min={1}
                        max={5}
                        value={effectiveSettings.aiConcurrency}
                        onChange={(e) =>
                          setDraftSettings((d) => ({
                            ...d,
                            aiConcurrency: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <Label className="text-xs">Từ tối thiểu</Label>
                      <Input
                        type="number"
                        value={effectiveSettings.minWords}
                        onChange={(e) =>
                          setDraftSettings((d) => ({ ...d, minWords: Number(e.target.value) }))
                        }
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Từ tối đa</Label>
                      <Input
                        type="number"
                        value={effectiveSettings.maxWords}
                        onChange={(e) =>
                          setDraftSettings((d) => ({ ...d, maxWords: Number(e.target.value) }))
                        }
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Quota/ngày mặc định</Label>
                      <Input
                        type="number"
                        value={effectiveSettings.defaultDailyQuota}
                        onChange={(e) =>
                          setDraftSettings((d) => ({
                            ...d,
                            defaultDailyQuota: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                  </div>

                  <Button onClick={() => void handleSaveSettings()}>Lưu cấu hình</Button>
                </>
              )}
            </CardContent>
          </Card>

          <Card className="bg-paper lg:col-span-5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-primary" />
                Trạng thái Proxy (ShopAPIKey)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs font-mono">
              {overview && (
                <>
                  <p>Mode: {overview.providerStatus.mode}</p>
                  <p>Base URL: {overview.providerStatus.baseUrl}</p>
                  <p>Model: {overview.providerStatus.model}</p>
                  <p>API Key (masked): {overview.providerStatus.maskedApiKey}</p>
                  <p>Active slots: {overview.providerStatus.activeRequests}</p>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="users">
          <Card className="bg-paper">
            <CardContent className="p-4 space-y-2">
              {usersData?.items.map((u) => (
                <div
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded border bg-background p-3 text-xs"
                >
                  <div>
                    <span className="font-semibold">{u.displayName}</span> · {u.email}{" "}
                    <Badge variant="outline" className="ml-1">
                      {u.role}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono">Quota: {u.dailyAiQuota}/ngày</span>
                    <Button
                      size="sm"
                      variant={u.isActive ? "outline" : "destructive"}
                      onClick={() => void handleToggleUser(u.id, u.isActive)}
                    >
                      {u.isActive ? "Đang hoạt động" : "Đang khóa"}
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="jobs">
          <Card className="bg-paper">
            <CardContent className="p-4 space-y-2 text-xs font-mono">
              {jobsData?.items.map((j) => (
                <div
                  key={j.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background p-3"
                >
                  <span>
                    <Activity className="inline mr-1.5 h-3.5 w-3.5" />
                    {j.id.slice(0, 8)} · {j.mode} · attempts={j.attempts}
                  </span>
                  <div className="flex items-center gap-2">
                    {j.errorCode && <span className="text-destructive">{j.errorCode}</span>}
                    <Badge variant="outline">{j.status}</Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="dataset">
          <Card className="bg-paper">
            <CardContent className="p-4 space-y-2 text-xs font-mono">
              {logsData?.items.length ? (
                logsData.items.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background p-3"
                  >
                    <span>
                      {l.filePath} ({l.recordType})
                    </span>
                    <span>
                      read={l.totalRead} · imported={l.importedCount} · skipped={l.skippedCount} ·
                      err={l.errorCount}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground">Chưa có log import dataset nào.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
