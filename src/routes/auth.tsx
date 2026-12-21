import { googleClick, mark, useCommit } from "@/lib/auth-trace";
import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, KeyRound, Laptop, LogOut, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch, type UserProfile } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>) => ({
    mode:
      search.mode === "register"
        ? ("register" as const)
        : search.mode === "login"
          ? ("login" as const)
          : undefined,
  }),
  component: AuthPage,
});

interface SessionRecord {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
}

function AuthPage() {
  useCommit("auth");
  const { user, refetchUser, logout, logoutAll } = useAuth();
  const navigate = useNavigate();
  const { mode } = Route.useSearch();
  const queryClient = useQueryClient();

  const {
    data: authConfig,
    isFetching,
    refetch: reloadAuthConfig,
  } = useQuery({
    queryKey: ["auth", "config"],
    queryFn: () =>
      apiFetch<{ authMode: string; databaseConfigured: boolean; googleEnabled: boolean }>(
        "/api/auth/config",
      ),
    staleTime: 0,
    retry: 1,
  });
  useEffect(() => {
    if (authConfig?.googleEnabled) mark("google.enabled", 0);
  }, [authConfig?.googleEnabled]);
  const googleLabel = mode === "register" ? "Đăng ký bằng Google" : "Đăng nhập bằng Google";

  const { data: sessionsData, refetch: refetchSessions } = useQuery({
    queryKey: ["auth", "sessions", user?.id],
    queryFn: () => apiFetch<{ items: SessionRecord[] }>("/api/auth/sessions"),
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regLevel, setRegLevel] = useState("B1");
  const [submitting, setSubmitting] = useState(false);

  const [profileName, setProfileName] = useState(user?.displayName ?? "");
  const [profileLevel, setProfileLevel] = useState(user?.cefrLevel ?? "B1");
  const [profileBand, setProfileBand] = useState(String(user?.targetBand ?? 6.5));
  const [profileGoal, setProfileGoal] = useState(String(user?.dailyWordGoal ?? 250));

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const profile = await apiFetch<{ user: UserProfile }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      await queryClient.cancelQueries({ queryKey: ["auth", "me"] });
      queryClient.setQueryData(["auth", "me"], profile);
      toast.success("Đăng nhập thành công!");
      void navigate({ to: "/dashboard" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Đăng nhập thất bại.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const profile = await apiFetch<{ user: UserProfile }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          displayName: regName.trim(),
          email: regEmail.trim(),
          password: regPassword,
          cefrLevel: regLevel,
        }),
      });
      await queryClient.cancelQueries({ queryKey: ["auth", "me"] });
      queryClient.setQueryData(["auth", "me"], profile);
      toast.success("Tạo tài khoản thành công!");
      void navigate({ to: "/write" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Đăng ký thất bại.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch("/api/users/me", {
        method: "PATCH",
        body: JSON.stringify({
          displayName: profileName || user?.displayName,
          cefrLevel: profileLevel,
          targetBand: Number(profileBand),
          dailyWordGoal: Number(profileGoal),
        }),
      });
      await refetchUser();
      toast.success("Đã cập nhật hồ sơ & mục tiêu học tập.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể cập nhật.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      await refetchSessions();
      toast.success("Đã đổi mật khẩu và thu hồi các phiên đăng nhập cũ.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể đổi mật khẩu.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await apiFetch(`/api/auth/sessions/${sessionId}`, { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: ["auth", "sessions"] });
      toast.success("Đã thu hồi phiên đăng nhập.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể thu hồi phiên.");
    }
  };

  if (user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10 space-y-6">
        <Card className="bg-paper paper-shadow" id="goals">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="font-serif text-2xl">Hồ sơ &amp; Mục tiêu học tập</CardTitle>
                <CardDescription>
                  {user.email} · Quyền: {user.role}
                </CardDescription>
              </div>
              <Badge variant="secondary" className="gap-1">
                <ShieldCheck className="h-3.5 w-3.5" />
                NestJS JWT + Refresh Token
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleUpdateProfile(e)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="pf-name">Tên hiển thị</Label>
                <Input
                  id="pf-name"
                  value={profileName || user.displayName}
                  onChange={(e) => setProfileName(e.target.value)}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pf-cefr">Trình độ CEFR</Label>
                  <select
                    id="pf-cefr"
                    value={profileLevel}
                    onChange={(e) => setProfileLevel(e.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    {["A1", "A2", "B1", "B2", "C1", "C2"].map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pf-band">Mục tiêu Band</Label>
                  <Input
                    id="pf-band"
                    type="number"
                    step="0.5"
                    min="4"
                    max="9"
                    value={profileBand}
                    onChange={(e) => setProfileBand(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pf-goal">Mục tiêu từ/ngày</Label>
                  <Input
                    id="pf-goal"
                    type="number"
                    min="50"
                    max="2000"
                    value={profileGoal}
                    onChange={(e) => setProfileGoal(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => void logout()}>
                    <LogOut className="mr-1.5 h-3.5 w-3.5" /> Đăng xuất
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => void logoutAll()}>
                    Đăng xuất tất cả thiết bị
                  </Button>
                </div>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Đang lưu..." : "Lưu thay đổi"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Change Password */}
        <Card className="bg-paper">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" /> Đổi mật khẩu (Bcrypt)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => void handleChangePassword(e)}
              className="grid gap-3 sm:grid-cols-2"
            >
              <div className="space-y-1">
                <Label htmlFor="cur-pw">Mật khẩu hiện tại</Label>
                <Input
                  id="cur-pw"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-pw">Mật khẩu mới (≥ 8 ký tự)</Label>
                <Input
                  id="new-pw"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="bg-background"
                />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" size="sm" variant="outline" disabled={submitting}>
                  Cập nhật mật khẩu
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Active Sessions */}
        <Card className="bg-paper">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Laptop className="h-4 w-4 text-primary" /> Phiên đăng nhập đang hoạt động (
              {sessionsData?.items.length ?? 0})
            </CardTitle>
            <CardDescription className="text-xs">
              Refresh Token được lưu dưới dạng SHA-256 hash trong bảng sessions và hỗ trợ thu hồi
              tức thì.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {sessionsData?.items.length ? (
              sessionsData.items.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-md border bg-background p-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{s.userAgent || "Trình duyệt / Client"}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      Dùng gần nhất: {new Date(s.lastUsedAt).toLocaleString("vi-VN")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleRevokeSession(s.id)}
                    title="Thu hồi phiên"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              ))
            ) : (
              <p className="text-muted-foreground">Không có phiên hoạt động khác.</p>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-10 space-y-4">
      {authConfig && !authConfig.databaseConfigured && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-lg border bg-secondary p-4 text-sm text-muted-foreground"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          Tài khoản hiện chưa khả dụng. Bạn vẫn có thể xem đề, viết nháp và kiểm tra ngữ pháp cục
          bộ.
        </p>
      )}

      <Card className="bg-paper paper-shadow">
        <CardHeader className="text-center">
          <h1 className="font-serif text-3xl font-semibold">
            {mode === "register" ? "Tạo tài khoản EasyWrite" : "Chào mừng đến với EasyWrite"}
          </h1>
          <CardDescription>Lưu bài đã chấm và theo dõi tiến độ luyện viết của bạn.</CardDescription>
        </CardHeader>
        <CardContent>
          {new URLSearchParams(window.location.search).has("googleError") && (
            <p role="alert" className="mb-4 text-sm text-destructive">
              Chưa đăng nhập được bằng Google. Nếu email đã đăng ký bằng mật khẩu, hãy dùng mật khẩu
              đó. Bạn cũng có thể thử lại với tài khoản Google khác.
            </p>
          )}
          <Tabs
            value={mode ?? "login"}
            onValueChange={(value) => {
              void navigate({
                to: "/auth",
                search: { mode: value === "register" ? "register" : "login" },
                replace: true,
                resetScroll: false,
              });
            }}
          >
            <TabsList className="grid w-full grid-cols-2 mb-4">
              <TabsTrigger value="login">Đăng nhập</TabsTrigger>
              <TabsTrigger value="register">Đăng ký</TabsTrigger>
            </TabsList>

            <div className="mb-4 space-y-3">
              {authConfig?.googleEnabled ? (
                <Button asChild variant="outline" className="w-full">
                  <a href="/api/auth/google" onClick={googleClick}>
                    {googleLabel}
                  </a>
                </Button>
              ) : (
                <>
                  <Button type="button" variant="outline" className="w-full" disabled>
                    {googleLabel}
                  </Button>
                  <p role="status" className="text-center text-sm text-muted-foreground">
                    {isFetching ? (
                      "Đang kiểm tra kết nối…"
                    ) : (
                      <>
                        {authConfig
                          ? "Google tạm thời chưa khả dụng."
                          : "Chưa tải được cấu hình đăng nhập."}{" "}
                        <button
                          type="button"
                          className="text-primary underline"
                          onClick={() => void reloadAuthConfig()}
                        >
                          Thử lại
                        </button>
                      </>
                    )}
                  </p>
                </>
              )}
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="flex-1 border-t" />
                hoặc dùng email
                <span className="flex-1 border-t" />
              </div>
            </div>

            <TabsContent value="login">
              <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="login-email">Email</Label>
                  <Input
                    id="login-email"
                    autoComplete="email"
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="login-pass">Mật khẩu</Label>
                  <Input
                    id="login-pass"
                    autoComplete="current-password"
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? "Đang xử lý..." : "Đăng nhập"}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="register">
              <form onSubmit={(e) => void handleRegister(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="reg-name">Tên hiển thị</Label>
                  <Input
                    id="reg-name"
                    autoComplete="name"
                    required
                    minLength={2}
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reg-email">Email</Label>
                  <Input
                    id="reg-email"
                    autoComplete="email"
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reg-pass">Mật khẩu (tối thiểu 8 ký tự)</Label>
                  <Input
                    id="reg-pass"
                    autoComplete="new-password"
                    type="password"
                    required
                    minLength={8}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reg-lvl">Trình độ hiện tại</Label>
                  <select
                    id="reg-lvl"
                    value={regLevel}
                    onChange={(e) => setRegLevel(e.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    {["A1", "A2", "B1", "B2", "C1", "C2"].map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? "Đang tạo tài khoản..." : "Đăng ký miễn phí"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
