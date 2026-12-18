import type { ReactNode } from "react";
import { ERROR_CODE_META } from "@/lib/api";

export interface HighlightSpan {
  id: string;
  code: "G" | "V" | "C" | "T";
  original: string;
  correction: string;
  start: number | null;
  end: number | null;
}

interface Props {
  content: string;
  spans: HighlightSpan[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/**
 * Safely renders essay text with non-overlapping verified highlight spans.
 * Never injects raw HTML (XSS-safe) and never invents positions for unverified spans.
 */
export function AnnotatedEssay({ content, spans, selectedId, onSelect }: Props) {
  const verified = spans
    .filter(
      (s): s is HighlightSpan & { start: number; end: number } =>
        s.start !== null &&
        s.end !== null &&
        s.start >= 0 &&
        s.end <= content.length &&
        s.start < s.end,
    )
    .sort((a, b) => a.start - b.start);

  // Deduplicate overlaps defensively
  const nonOverlapping: Array<HighlightSpan & { start: number; end: number }> = [];
  let cursor = 0;
  for (const sp of verified) {
    if (sp.start < cursor) continue;
    nonOverlapping.push(sp);
    cursor = sp.end;
  }

  const nodes: ReactNode[] = [];
  let pos = 0;

  for (const sp of nonOverlapping) {
    if (sp.start > pos) {
      nodes.push(<span key={`t_${pos}`}>{content.slice(pos, sp.start)}</span>);
    }
    const meta = ERROR_CODE_META[sp.code] ?? ERROR_CODE_META.G;
    const isSelected = selectedId === sp.id;
    nodes.push(
      <button
        key={sp.id}
        type="button"
        onClick={() => onSelect(sp.id)}
        aria-pressed={isSelected}
        title={`Nhấn để xem sửa lỗi: ${sp.correction}`}
        className={`inline cursor-pointer rounded-xs px-0.5 text-left transition-all ${meta.markClass} ${
          isSelected ? "ring-2 ring-primary ring-offset-1" : "hover:opacity-85"
        }`}
      >
        {content.slice(sp.start, sp.end)}
      </button>,
    );
    pos = sp.end;
  }

  if (pos < content.length) {
    nodes.push(<span key={`t_end_${pos}`}>{content.slice(pos)}</span>);
  }

  return (
    <div className="whitespace-pre-wrap wrap-anywhere font-serif text-[17px] leading-[2.05rem] text-foreground">
      {nodes}
    </div>
  );
}
