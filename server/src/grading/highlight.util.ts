export interface VerifiedErrorItem {
  id: string;
  code: "G" | "V" | "C" | "T";
  category: "grammar" | "vocabulary" | "coherence" | "structure";
  original: string;
  correction: string;
  note: string;
  start: number | null;
  end: number | null;
  verifiedInText: boolean;
}

const CODE_TO_CATEGORY: Record<"G" | "V" | "C" | "T", VerifiedErrorItem["category"]> = {
  G: "grammar",
  V: "vocabulary",
  C: "coherence",
  T: "structure",
};

/**
 * Verifies every AI-returned error quote actually exists in the essay text,
 * avoids overlapping ranges, handles repeated occurrences deterministically,
 * and never invents fake character positions.
 */
export function verifyAndLocateErrors(
  essay: string,
  aiErrors: Array<{
    code: "G" | "V" | "C" | "T";
    original: string;
    correction: string;
    note: string;
  }>,
): VerifiedErrorItem[] {
  const occupied: Array<[number, number]> = [];
  const lowerEssay = essay.toLowerCase();
  const result: VerifiedErrorItem[] = [];

  const overlaps = (start: number, end: number) => occupied.some(([s, e]) => start < e && end > s);

  aiErrors.forEach((err, index) => {
    const quote = err.original.trim();
    if (!quote) return;

    let foundStart: number | null = null;
    let foundEnd: number | null = null;

    // 1. Exact case-sensitive scan avoiding already occupied spans
    let searchFrom = 0;
    while (searchFrom < essay.length) {
      const idx = essay.indexOf(quote, searchFrom);
      if (idx === -1) break;
      const end = idx + quote.length;
      if (!overlaps(idx, end)) {
        foundStart = idx;
        foundEnd = end;
        break;
      }
      searchFrom = idx + 1;
    }

    // 2. Fallback: case-insensitive exact substring scan
    if (foundStart === null) {
      const lowerQuote = quote.toLowerCase();
      searchFrom = 0;
      while (searchFrom < lowerEssay.length) {
        const idx = lowerEssay.indexOf(lowerQuote, searchFrom);
        if (idx === -1) break;
        const end = idx + lowerQuote.length;
        if (!overlaps(idx, end)) {
          foundStart = idx;
          foundEnd = end;
          break;
        }
        searchFrom = idx + 1;
      }
    }

    if (foundStart !== null && foundEnd !== null) {
      occupied.push([foundStart, foundEnd]);
    }

    result.push({
      id: `ai_err_${index}_${foundStart ?? "unlocated"}`,
      code: err.code,
      category: CODE_TO_CATEGORY[err.code],
      original:
        foundStart !== null && foundEnd !== null ? essay.slice(foundStart, foundEnd) : quote,
      correction: err.correction.trim(),
      note: err.note.trim(),
      start: foundStart,
      end: foundEnd,
      verifiedInText: foundStart !== null,
    });
  });

  return result;
}
