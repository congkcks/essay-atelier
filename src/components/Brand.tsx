import { Link } from "@tanstack/react-router";

export function Brand({
  compact = false,
  subtitle = false,
}: {
  compact?: boolean;
  subtitle?: boolean;
}) {
  return (
    <Link
      to="/"
      aria-label="Margin · Trang chủ"
      className="inline-flex min-h-9 shrink-0 items-center gap-2.5 rounded-md"
    >
      <img src="/margin.svg" alt="" width="32" height="32" className="dark:hidden" />
      <img src="/margin-dark.svg" alt="" width="32" height="32" className="hidden dark:block" />
      {!compact && (
        <span className="block leading-tight">
          <span className="block font-serif font-semibold tracking-tight text-foreground">
            {subtitle ? "Margin" : <span className="text-lg">Margin</span>}
          </span>
          {subtitle && (
            <span className="block text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Writing Atelier
            </span>
          )}
        </span>
      )}
    </Link>
  );
}
