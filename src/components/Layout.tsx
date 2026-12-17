import { useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  BookOpen,
  Feather,
  FlaskConical,
  History,
  Home,
  Library,
  LogOut,
  Menu,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";

const NAV_ITEMS = [
  { to: "/", label: "Trang chủ", icon: Home },
  { to: "/write", label: "Luyện viết", icon: Feather },
  { to: "/topics", label: "Thư viện đề bài", icon: Library },
  { to: "/practice", label: "Kho lỗi & Ngữ pháp", icon: BookOpen },
  { to: "/history", label: "Lịch sử", icon: History },
  { to: "/dashboard", label: "Tiến độ", icon: BarChart3 },
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b hairline bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-sm bg-primary text-primary-foreground font-serif text-lg font-semibold">
              M
            </span>
            <div className="leading-tight">
              <span className="font-serif text-lg font-semibold tracking-tight text-foreground">
                Margin
              </span>
              <span className="hidden sm:inline-block ml-2 text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                Writing Atelier
              </span>
            </div>
          </Link>

          <nav aria-label="Điều hướng chính" className="hidden lg:flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                  }`}
                >
                  <item.icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
            {(import.meta.env.DEV || user?.role === "admin") && (
              <Link
                to="/ai-test"
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  pathname.startsWith("/ai-test")
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                AI Lab
              </Link>
            )}
            {user?.role === "admin" && (
              <Link
                to="/admin"
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  pathname.startsWith("/admin")
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Quản trị
              </Link>
            )}
          </nav>

          <div className="hidden lg:flex items-center gap-2">
            {user ? (
              <div className="flex items-center gap-2">
                <Link
                  to="/auth"
                  className="inline-flex items-center gap-2 rounded-md border bg-paper px-3 py-1.5 text-sm font-medium hover:bg-secondary/50 transition-colors"
                >
                  <User className="h-3.5 w-3.5 text-primary" />
                  <span className="max-w-32 truncate">{user.displayName}</span>
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {user.cefrLevel}
                  </Badge>
                </Link>
                <Button variant="ghost" size="sm" onClick={() => void logout()} title="Đăng xuất">
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/auth">Đăng nhập</Link>
                </Button>
                <Button size="sm" asChild>
                  <Link to="/write">Bắt đầu viết</Link>
                </Button>
              </div>
            )}
          </div>

          <button
            type="button"
            aria-label={mobileOpen ? "Đóng menu" : "Mở menu"}
            className="inline-flex items-center justify-center rounded-md border p-2 lg:hidden"
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="border-t hairline bg-paper px-4 py-3 lg:hidden">
            <nav className="flex flex-col gap-1">
              {NAV_ITEMS.map((item) => {
                const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${
                      active
                        ? "bg-primary/10 text-primary"
                        : "text-foreground hover:bg-secondary/50"
                    }`}
                  >
                    <item.icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
              {(import.meta.env.DEV || user?.role === "admin") && (
                <Link
                  to="/ai-test"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-secondary/50"
                >
                  <FlaskConical className="h-4 w-4" />
                  Kiểm thử AI (AI Lab)
                </Link>
              )}
              {user?.role === "admin" && (
                <Link
                  to="/admin"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-secondary/50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Quản trị hệ thống
                </Link>
              )}
              <div className="mt-2 border-t hairline pt-2 flex items-center justify-between">
                <Link
                  to="/auth"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2 text-sm font-medium text-primary"
                >
                  <User className="h-4 w-4" />
                  {user ? `${user.displayName} (${user.cefrLevel})` : "Đăng nhập / Đăng ký"}
                </Link>
                {user && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      void logout();
                      setMobileOpen(false);
                    }}
                  >
                    Đăng xuất
                  </Button>
                )}
              </div>
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t hairline bg-paper/70 py-8 text-sm text-muted-foreground">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 sm:px-6 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-2 text-foreground font-serif font-semibold">
              <span className="flex h-6 w-6 items-center justify-center rounded-xs bg-primary text-primary-foreground text-xs">
                M
              </span>
              Margin — Essay Atelier
            </div>
            <p className="mt-2 text-xs leading-relaxed">
              Không gian luyện viết tiếng Anh học thuật &amp; IELTS Writing. Điểm số AI dùng cho mục
              đích luyện tập, không thay thế điểm thi IELTS chính thức.
            </p>
          </div>
          <div>
            <p className="eyebrow mb-2">Điều hướng nhanh</p>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <Link to="/write" className="hover:text-foreground">
                Phòng viết bài
              </Link>
              <Link to="/topics" className="hover:text-foreground">
                Thư viện đề bài
              </Link>
              <Link to="/practice" className="hover:text-foreground">
                Lỗi phổ biến &amp; Ngữ pháp
              </Link>
              <Link to="/dashboard" className="hover:text-foreground">
                Tiến độ học tập
              </Link>
            </div>
          </div>
          <div>
            <p className="eyebrow mb-2">Nguồn học liệu &amp; Minh bạch</p>
            <p className="text-xs leading-relaxed">
              Kho đề và lỗi sai kết hợp nội dung tự soạn cùng các bộ dữ liệu mở CC BY 4.0, MIT, CC0
              (LuchoBazz, Elispeak, EnglishCue, martinsr, saugataroy, Linguabase).
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
