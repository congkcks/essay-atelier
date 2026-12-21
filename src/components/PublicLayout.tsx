import { navigateTrace } from "@/lib/auth-trace";
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { Brand } from "@/components/Brand";
import { IconButton, ThemeButton } from "@/components/IconButton";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

const sections = [
  { id: "tinh-nang", name: "Tính năng" },
  { id: "thu-vien", name: "Thư viện đề" },
  { id: "cong-cu", name: "Công cụ" },
  { id: "cach-hoat-dong", name: "Cách hoạt động" },
];

export function PublicLayout({ children, home = false }: { children: ReactNode; home?: boolean }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const sectionLinks = sections.map(({ id, name }) =>
    home ? (
      <a key={id} href={`#${id}`} onClick={() => setOpen(false)}>
        {name}
      </a>
    ) : (
      <Link key={id} to="/" hash={id} onClick={() => setOpen(false)}>
        {name}
      </Link>
    ),
  );

  const account = user ? (
    <Link to="/dashboard" onClick={() => setOpen(false)}>
      Tiến độ học tập
    </Link>
  ) : (
    <Link
      to="/auth"
      search={{ mode: "login" }}
      onClick={() => {
        navigateTrace("login.click");
        setOpen(false);
      }}
    >
      Đăng nhập
    </Link>
  );

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b hairline bg-background/95 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 flex min-h-16 items-center justify-between gap-2">
          <Brand />
          <nav
            aria-label="Giới thiệu EasyWrite"
            className="site-nav hidden items-center gap-6 lg:flex"
          >
            {sectionLinks}
          </nav>
          <div className="flex items-center gap-1 sm:gap-3">
            <ThemeButton />
            <div className="site-nav hidden lg:block">{account}</div>
            <Button asChild className="hidden sm:inline-flex">
              <Link to="/write">Bắt đầu miễn phí</Link>
            </Button>
            <div className="lg:hidden">
              <IconButton
                icon={open ? X : Menu}
                label={open ? "Đóng menu" : "Mở menu"}
                expanded={open}
                onClick={() => setOpen(!open)}
              />
            </div>
          </div>
        </div>
        {open && (
          <nav
            aria-label="Menu di động"
            className="mx-auto max-w-7xl px-4 sm:px-6 site-nav grid gap-1 border-t hairline bg-paper py-3 lg:hidden"
            onKeyDown={(event) => {
              if (event.key === "Escape") setOpen(false);
            }}
          >
            {sectionLinks}
            {account}
            <Button asChild className="mt-2 sm:hidden">
              <Link to="/write">Bắt đầu miễn phí</Link>
            </Button>
          </nav>
        )}
      </header>
      <main id="main-content" tabIndex={-1}>
        {children}
      </main>
      <footer className="border-t hairline bg-paper/70">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 grid gap-6 py-8 sm:grid-cols-3">
          <div>
            <Brand />
            <p className="mt-3 max-w-56 text-sm leading-relaxed text-muted-foreground">
              Luyện viết thông minh. Tiến bộ mỗi ngày.
            </p>
            <p className="mt-3 text-xs text-muted-foreground">Developed by Hà Công</p>
          </div>
          <nav className="site-footer-links" aria-label="Luyện viết">
            <h2>Luyện viết</h2>
            <Link to="/write">Phòng luyện viết</Link>
            <a href="/thu-vien-de">Thư viện đề bài</a>
            <a href="/cham-ielts-writing">Chấm IELTS Writing bằng AI</a>
            <a href="/hoc-writing">Cẩm nang luyện viết</a>
            <Link to="/grammar-checker">Kiểm tra ngữ pháp</Link>
            {!user && (
              <Link to="/auth" search={{ mode: "register" }}>
                Tạo tài khoản
              </Link>
            )}
          </nav>
          <nav className="site-footer-links" aria-label="Thông tin về EasyWrite">
            <h2>Thông tin</h2>
            <Link to="/tools">Công cụ Writing</Link>
            <Link to="/guide">Hướng dẫn sử dụng</Link>
            <Link to="/support">Liên hệ và hỗ trợ</Link>
            <Link to="/privacy">Chính sách bảo mật</Link>
            <Link to="/terms">Điều khoản sử dụng</Link>
            <Link to="/policies" hash="nguon-de">
              Nguồn đề bài
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
