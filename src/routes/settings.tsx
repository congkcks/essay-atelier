import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Moon, Sun } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useThemeMode } from "@/lib/theme";

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const { user } = useAuth();
  const { theme, setTheme } = useThemeMode();

  const { data: health } = useQuery({
    queryKey: ["health"],
    queryFn: () =>
      apiFetch<{ status: string; database: { ok: boolean; error?: string } }>("/api/health"),
    staleTime: 30_000,
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
      <div className="border-b hairline pb-5">
        <h1 className="mt-1 font-serif text-3xl font-semibold flex items-center gap-2">Cài đặt</h1>
      </div>

      <Card className="bg-paper">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Giao diện</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button
            type="button"
            aria-pressed={theme === "light"}
            variant={theme === "light" ? "default" : "outline"}
            onClick={() => setTheme("light")}
            className="gap-2"
          >
            <Sun className="h-4 w-4" /> Chế độ sáng
          </Button>
          <Button
            type="button"
            aria-pressed={theme === "dark"}
            variant={theme === "dark" ? "default" : "outline"}
            onClick={() => setTheme("dark")}
            className="gap-2"
          >
            <Moon className="h-4 w-4" /> Chế độ tối
          </Button>
        </CardContent>
      </Card>

      <Card className="bg-paper">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Trạng thái dịch vụ</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs font-mono">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background p-3">
            <span>Đăng nhập</span>
            <Badge variant="default">Có sẵn</Badge>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background p-3">
            <span>Đồng bộ dữ liệu</span>
            <Badge variant={health?.database.ok ? "default" : "outline"}>
              {health?.database.ok ? "Đã kết nối" : "Chưa kết nối"}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background p-3">
            <span>Tài khoản hiện tại</span>
            <span>{user ? `${user.email} (${user.cefrLevel})` : "Khách"}</span>
          </div>
          <Button size="sm" variant="outline" asChild>
            <Link to="/auth">Quản lý hồ sơ, mật khẩu &amp; phiên đăng nhập</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
