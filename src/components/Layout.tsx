import { useCommit } from "@/lib/auth-trace";
import { useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  BookOpen,
  Calculator,
  ChevronDown,
  ChevronRight,
  FileCheck2,
  FlaskConical,
  GraduationCap,
  History,
  LayoutDashboard,
  Library,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Settings,
  ShieldCheck,
  User,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Brand } from "@/components/Brand";
import { IconTooltip, ThemeButton } from "@/components/IconButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAuth } from "@/lib/auth";

const pages = {
  "/dashboard": "Tiến độ học tập",
  "/history": "Lịch sử bài viết",
  "/write": "Phòng luyện viết IELTS",
  "/topics": "Thư viện đề bài",
  "/english-practice": "Luyện viết tiếng Anh",
  "/grammar-checker": "Kiểm tra ngữ pháp",
  "/practice": "Kho lỗi thường gặp",
  "/score-calculator": "Tính điểm IELTS",
  "/tools": "Công cụ viết",
  "/settings": "Cài đặt",
  "/guide": "Hướng dẫn",
  "/support": "Liên hệ và hỗ trợ",
  "/auth": "Tài khoản",
  "/admin": "Quản trị hệ thống",
  "/ai-playground": "AI Playground",
  "/ai-test": "AI Lab",
} as const;

type NavItem = {
  to: keyof typeof pages | "/";
  label: string;
  search?: Record<string, string>;
  hash?: string;
};

const groups: { label: string; icon: LucideIcon; links: NavItem[] }[] = [
  {
    label: "Tổng quan",
    icon: LayoutDashboard,
    links: [
      { to: "/", label: "Trang chủ" },
      { to: "/dashboard", label: "Dashboard cá nhân" },
      { to: "/write", label: "Tiếp tục bài đang viết", search: { continue: "1" } },
    ],
  },
  {
    label: "IELTS Writing AI",
    icon: PenLine,
    links: [
      { to: "/write", label: "Phòng luyện viết" },
      { to: "/write", label: "Writing Task 1 Academic", search: { module: "academic", task: "1" } },
      { to: "/write", label: "Writing Task 1 General", search: { module: "general", task: "1" } },
      { to: "/write", label: "Writing Task 2", search: { task: "2" } },
      { to: "/write", label: "Viết tự do", search: { mode: "free" } },
    ],
  },
  {
    label: "IELTS Writing Library",
    icon: Library,
    links: [
      { to: "/topics", label: "Tất cả đề bài" },
      { to: "/topics", label: "Đề Writing Task 1", search: { task: "1" } },
      { to: "/topics", label: "Đề Writing Task 2", search: { task: "2" } },
      { to: "/topics", label: "Đề bài yêu thích", search: { status: "bookmarked" } },
    ],
  },
  {
    label: "English Writing Practice",
    icon: GraduationCap,
    links: [
      { to: "/english-practice", label: "Luyện viết theo trình độ" },
      { to: "/english-practice", label: "Thử thách hằng ngày", search: { tab: "daily" } },
    ],
  },
  {
    label: "Grammar Checker",
    icon: FileCheck2,
    links: [
      { to: "/grammar-checker", label: "Kiểm tra ngữ pháp" },
      { to: "/practice", label: "Kho lỗi thường gặp" },
    ],
  },
  {
    label: "IELTS Score Calculator",
    icon: Calculator,
    links: [
      { to: "/score-calculator", label: "Tính IELTS Overall Band" },
      { to: "/score-calculator", label: "Thang điểm Writing", search: { tab: "band-scale" } },
    ],
  },
  {
    label: "Writing Tools",
    icon: Wrench,
    links: [
      { to: "/tools", label: "Công cụ viết" },
      { to: "/tools", label: "Bài viết mẫu", search: { tool: "samples" } },
    ],
  },
  {
    label: "My Learning",
    icon: BarChart3,
    links: [
      { to: "/history", label: "Lịch sử chấm bài" },
      { to: "/history", label: "Bài viết đã lưu", search: { tab: "drafts" } },
      { to: "/dashboard", label: "Biểu đồ điểm", hash: "charts" },
    ],
  },
  {
    label: "Tài khoản và hỗ trợ",
    icon: Settings,
    links: [
      { to: "/auth", label: "Hồ sơ và mục tiêu" },
      { to: "/settings", label: "Cài đặt" },
      { to: "/guide", label: "Hướng dẫn sử dụng" },
      { to: "/support", label: "Liên hệ và hỗ trợ" },
    ],
  },
];

const navBase =
  "flex min-h-9 items-center gap-2.5 rounded-md px-2.5 text-xs font-medium transition-colors";
const navIdle = "text-muted-foreground hover:bg-secondary/60 hover:text-foreground";

export function getPageTitle(path: string) {
  if (path.startsWith("/results/")) return "Kết quả chấm bài";
  if (path === "/policies") return "Thông tin sử dụng";
  return pages[path as keyof typeof pages] ?? "EasyWrite";
}

export function Layout({ children }: { children: ReactNode }) {
  useCommit("layout");
  const { user, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const location = useRouterState({ select: (state) => state.location });
  const path = location.pathname;

  const isActive = ({ to, search, hash }: NavItem) => {
    if (to === "/history" && !search && path.startsWith("/results/")) return true;
    if (path !== to || (hash ?? "") !== location.hash) return false;
    const actual = new URLSearchParams(location.searchStr);
    return search
      ? Object.entries(search).every(([key, value]) => actual.get(key) === value)
      : actual.size === 0;
  };

  const sidebar = (compact: boolean, onNavigate?: () => void) => (
    <nav aria-label="Điều hướng ứng dụng" className="space-y-1.5">
      {groups.map(({ label, icon: Icon, links }, index) => {
        const primary = links[0]!;
        const active = links.some((link) => link.to === path || isActive(link));
        const open = openGroups[label] ?? (index < 3 || active);
        if (compact)
          return (
            <IconTooltip key={label} label={label}>
              <Link
                to={primary.to}
                aria-label={label}
                className={`${navBase} mx-auto size-10 justify-center px-0 ${active ? "bg-primary/10 text-primary" : navIdle}`}
              >
                <Icon className="size-5 shrink-0" aria-hidden />
              </Link>
            </IconTooltip>
          );
        return (
          <div key={label} className="space-y-0.5">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpenGroups((prev) => ({ ...prev, [label]: !open }))}
              className={`${navBase} w-full justify-between font-semibold ${active ? "bg-primary/8 text-primary" : navIdle}`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon className="size-5 shrink-0" aria-hidden />
                <span className="truncate">{label}</span>
              </span>
              {open ? (
                <ChevronDown className="size-3.5 shrink-0" />
              ) : (
                <ChevronRight className="size-3.5 shrink-0" />
              )}
            </button>
            {open && (
              <div className="ml-4 space-y-0.5 border-l hairline py-0.5 pl-2.5">
                {links.map((link) => {
                  const selected = isActive(link);
                  return (
                    <Link
                      key={link.label}
                      to={link.to}
                      search={link.search}
                      hash={link.hash}
                      onClick={onNavigate}
                      aria-current={selected ? "page" : undefined}
                      className={`block rounded-md px-2.5 py-1.5 text-xs transition-colors ${selected ? "bg-primary/12 font-semibold text-primary" : navIdle}`}
                    >
                      {link.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {(import.meta.env.DEV || user?.role === "admin") && (
        <div className="mt-2 space-y-1 border-t hairline pt-2">
          {!compact && (
            <p className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Phát triển
            </p>
          )}
          {(
            [
              ["/ai-playground", MessageSquare],
              ["/ai-test", FlaskConical],
              ...(user?.role === "admin" ? [["/admin", ShieldCheck] as const] : []),
            ] as const
          ).map(([to, Icon]) => (
            <IconTooltip key={to} label={pages[to]}>
              <Link
                to={to}
                onClick={onNavigate}
                aria-label={pages[to]}
                aria-current={path === to ? "page" : undefined}
                className={`${navBase} ${compact ? "justify-center" : ""} ${path === to ? "bg-primary/12 text-primary" : navIdle}`}
              >
                <Icon className="size-5 shrink-0" aria-hidden />
                {!compact && pages[to]}
              </Link>
            </IconTooltip>
          ))}
        </div>
      )}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside
        aria-label="Thanh điều hướng"
        className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-r hairline bg-sidebar text-sidebar-foreground lg:flex ${collapsed ? "w-16" : "w-64"}`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b hairline px-3">
          <Brand compact={collapsed} subtitle />
          {!collapsed && (
            <IconTooltip label="Thu gọn thanh điều hướng">
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                aria-label="Thu gọn thanh điều hướng"
                onClick={() => setCollapsed(true)}
              >
                <PanelLeftClose />
              </Button>
            </IconTooltip>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">{sidebar(collapsed)}</div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-2 border-b hairline bg-background/95 px-3 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-1.5">
            {collapsed && (
              <IconTooltip label="Mở rộng thanh điều hướng">
                <Button
                  variant="ghost"
                  size="icon"
                  className="hidden shrink-0 lg:inline-flex"
                  aria-label="Mở rộng thanh điều hướng"
                  onClick={() => setCollapsed(false)}
                >
                  <PanelLeftOpen />
                </Button>
              </IconTooltip>
            )}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <IconTooltip label="Mở điều hướng">
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-10 shrink-0 lg:hidden"
                    aria-label="Mở điều hướng"
                  >
                    <Menu />
                  </Button>
                </SheetTrigger>
              </IconTooltip>
              <SheetContent
                side="left"
                className="w-[min(90vw,320px)] gap-0 overflow-y-auto bg-sidebar p-0"
              >
                <SheetTitle className="sr-only">Điều hướng ứng dụng</SheetTitle>
                <div className="flex h-14 items-center border-b hairline px-3">
                  <Brand subtitle />
                </div>
                <div className="p-2.5">{sidebar(false, () => setMobileOpen(false))}</div>
              </SheetContent>
            </Sheet>
            <span className="truncate text-sm font-semibold">{getPageTitle(path)}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <ThemeButton />
            {user ? (
              <>
                <Link
                  to="/auth"
                  className="inline-flex items-center gap-2 rounded-md border bg-paper px-2.5 py-1.5 text-sm font-medium transition-colors hover:bg-secondary/50"
                >
                  <User className="hidden size-3.5 shrink-0 text-primary sm:block" aria-hidden />
                  <span className="max-w-[6rem] truncate sm:max-w-32">{user.displayName}</span>
                  <Badge
                    variant="secondary"
                    className="hidden font-mono text-[10px] sm:inline-flex"
                  >
                    {user.cefrLevel}
                  </Badge>
                </Link>
                <IconTooltip label="Đăng xuất">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="hidden sm:inline-flex"
                    aria-label="Đăng xuất"
                    onClick={() => void logout()}
                  >
                    <LogOut />
                  </Button>
                </IconTooltip>
              </>
            ) : (
              <Button asChild variant="outline" size="sm">
                <Link to="/auth">Đăng nhập</Link>
              </Button>
            )}
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
