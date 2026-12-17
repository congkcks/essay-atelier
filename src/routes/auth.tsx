import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch, type UserProfile } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/auth")({
  component: AuthPage,
});

function AuthPage() {
  const { user, refetchUser, logout } = useAuth();
  const navigate = useNavigate();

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

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch<{ user: UserProfile }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      await refetchUser();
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
      await apiFetch<{ user: UserProfile }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          displayName: regName,
          email: regEmail,
          password: regPassword,
          cefrLevel: regLevel,
        }),
      });
      await refetchUser();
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
      toast.success("Đã cập nhật hồ sơ học tập.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể cập nhật.");
    } finally {
      setSubmitting(false);
    }
  };

  if (user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <Card className="bg-paper paper-shadow">
          <CardHeader>
            <CardTitle className="font-serif text-2xl">Hồ sơ tài khoản</CardTitle>
            <CardDescription>
              {user.email} · Quyền: {user.role}
            </CardDescription>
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

              <div className="flex items-center justify-between pt-2">
                <Button type="button" variant="outline" onClick={() => void logout()}>
                  Đăng xuất
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Đang lưu..." : "Lưu thay đổi"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <Card className="bg-paper paper-shadow">
        <CardHeader className="text-center">
          <CardTitle className="font-serif text-2xl">Tài khoản Margin</CardTitle>
          <CardDescription>
            Đăng nhập để lưu bản nháp, lịch sử chấm bài và theo dõi tiến độ.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="login">
            <TabsList className="grid w-full grid-cols-2 mb-4">
              <TabsTrigger value="login">Đăng nhập</TabsTrigger>
              <TabsTrigger value="register">Đăng ký</TabsTrigger>
            </TabsList>

            <TabsContent value="login">
              <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="login-email">Email</Label>
                  <Input
                    id="login-email"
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
