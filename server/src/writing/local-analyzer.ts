import { countWords } from "../common/scoring.util";

export interface LocalIssue {
  id: string;
  code: "G" | "V" | "C" | "T";
  category: string;
  ruleId: string;
  original: string;
  correction: string;
  explanationVi: string;
  start: number;
  end: number;
  source: "rule" | "dataset";
}

export interface LocalAnalysisResult {
  wordCount: number;
  sentenceCount: number;
  paragraphCount: number;
  avgSentenceLength: number;
  lexicalDiversity: number;
  repeatedWords: Array<{ word: string; count: number }>;
  issues: LocalIssue[];
}

export interface InputValidationResult {
  valid: boolean;
  errorCode?: string;
  message?: string;
  wordCount: number;
  languageUncertain?: boolean;
}

const ENGLISH_FUNCTION_WORDS = new Set([
  "the",
  "be",
  "to",
  "of",
  "and",
  "a",
  "in",
  "that",
  "have",
  "i",
  "it",
  "for",
  "not",
  "on",
  "with",
  "he",
  "as",
  "you",
  "do",
  "at",
  "this",
  "but",
  "his",
  "by",
  "from",
  "they",
  "we",
  "say",
  "her",
  "she",
  "or",
  "an",
  "will",
  "my",
  "one",
  "all",
  "would",
  "there",
  "their",
  "is",
  "are",
  "was",
  "were",
  "can",
  "should",
  "people",
  "many",
  "more",
  "some",
]);

const HIGH_CONFIDENCE_RULES: Array<{
  id: string;
  code: "G" | "V" | "C" | "T";
  category: string;
  regex: RegExp;
  replacement: string | ((m: string) => string);
  explanationVi: string;
}> = [
  {
    id: "double_comparative",
    code: "G",
    category: "comparative",
    regex: /\bmore\s+(better|easier|faster|harder|cheaper|bigger|smaller|higher|lower)\b/gi,
    replacement: (m) => m.replace(/^more\s+/i, ""),
    explanationVi:
      "Tính từ so sánh hơn ngắn đã có đuôi -er hoặc dạng bất quy tắc (better), không dùng thêm 'more'.",
  },
  {
    id: "despite_of",
    code: "G",
    category: "preposition",
    regex: /\bdespite\s+of\b/gi,
    replacement: "despite",
    explanationVi: "'Despite' không đi với 'of'. Hãy dùng 'despite + N/V-ing' hoặc 'in spite of'.",
  },
  {
    id: "discuss_about",
    code: "V",
    category: "collocation",
    regex: /\b(discuss|discussing|discussed)\s+about\b/gi,
    replacement: (m) => m.replace(/\s+about$/i, ""),
    explanationVi: "Động từ 'discuss' đi trực tiếp với tân ngữ, không dùng 'discuss about'.",
  },
  {
    id: "uncountable_plural",
    code: "G",
    category: "noun_number",
    regex: /\b(informations|homeworks|advices|equipments|knowledges|researches)\b/gi,
    replacement: (m) => m.slice(0, -1),
    explanationVi:
      "Đây là danh từ không đếm được trong tiếng Anh, không thêm '-s' ở dạng số nhiều.",
  },
  {
    id: "can_able_to",
    code: "G",
    category: "modal_verbs",
    regex: /\bcan\s+able\s+to\b/gi,
    replacement: "can",
    explanationVi:
      "Không kết hợp 'can' và 'able to' cùng lúc; dùng 'can + V' hoặc 'be able to + V'.",
  },
  {
    id: "every_plural",
    code: "G",
    category: "subject_verb_agreement",
    regex: /\bevery\s+(students|people|children|persons|days|years|countries)\b/gi,
    replacement: (m) => {
      const noun = m.split(/\s+/)[1] ?? "";
      const map: Record<string, string> = {
        students: "student",
        people: "person",
        children: "child",
        persons: "person",
        days: "day",
        years: "year",
        countries: "country",
      };
      return `every ${map[noun.toLowerCase()] ?? noun.replace(/s$/i, "")}`;
    },
    explanationVi: "'Every' luôn đi với danh từ đếm được số ít.",
  },
  {
    id: "interested_on",
    code: "V",
    category: "preposition",
    regex: /\binterested\s+on\b/gi,
    replacement: "interested in",
    explanationVi: "Cấu trúc chuẩn là 'interested in + N/V-ing', không dùng 'interested on'.",
  },
  {
    id: "depend_of",
    code: "V",
    category: "preposition",
    regex: /\b(depend|depends|depended|depending)\s+of\b/gi,
    replacement: (m) => m.replace(/\s+of$/i, " on"),
    explanationVi: "Động từ 'depend' đi với giới từ 'on' (depend on).",
  },
  {
    id: "lowercase_i",
    code: "G",
    category: "capitalization",
    regex: /(?:^|[\s(])i(?=[\s.,!?;:)'’])/g,
    replacement: (m) => m.replace("i", "I"),
    explanationVi: "Đại từ nhân xưng ngôi thứ nhất 'I' luôn phải viết hoa trong tiếng Anh.",
  },
  {
    id: "adjacent_duplicate_word",
    code: "C",
    category: "repetition",
    regex: /\b([A-Za-z]{2,})\s+\1\b/gi,
    replacement: "$1",
    explanationVi: "Từ bị lặp liên tiếp hai lần; hãy xóa từ thừa.",
  },
  {
    id: "common_spelling_typos",
    code: "G",
    category: "spelling",
    regex:
      /\b(recieve|seperate|occured|definately|enviroment|goverment|becuase|thier|untill|wich|alot|tommorow|succesful|neccessary|beleive|knowlege|peoples)\b/gi,
    replacement: (m) => {
      const map: Record<string, string> = {
        recieve: "receive",
        seperate: "separate",
        occured: "occurred",
        definately: "definitely",
        enviroment: "environment",
        goverment: "government",
        becuase: "because",
        thier: "their",
        untill: "until",
        wich: "which",
        alot: "a lot",
        tommorow: "tomorrow",
        succesful: "successful",
        neccessary: "necessary",
        beleive: "believe",
        knowlege: "knowledge",
        peoples: "people",
      };
      const fixed = map[m.toLowerCase()] ?? m;
      return m[0] === m[0]?.toUpperCase() ? fixed.charAt(0).toUpperCase() + fixed.slice(1) : fixed;
    },
    explanationVi: "Lỗi chính tả tiếng Anh thường gặp.",
  },
  {
    id: "people_believes_sva",
    code: "G",
    category: "subject_verb_agreement",
    regex: /\b(children|students|teachers)\s+(believes|thinks|needs|wants|makes|has|is)\b/gi,
    replacement: (m) => {
      const [subj, verb] = m.split(/\s+/);
      const vMap: Record<string, string> = {
        believes: "believe",
        thinks: "think",
        needs: "need",
        wants: "want",
        makes: "make",
        has: "have",
        is: "are",
      };
      return `${subj} ${vMap[(verb ?? "").toLowerCase()] ?? verb}`;
    },
    explanationVi: "Chủ ngữ số nhiều phải đi với động từ chia ở dạng số nhiều.",
  },
  {
    id: "article_an_before_vowel",
    code: "G",
    category: "articles",
    regex: /\ba\s+(important|interesting|effective|academic|apple|example|issue|idea|opportunity)\b/gi,
    replacement: (m) => m.replace(/^a\s+/i, (p) => (p[0] === "A" ? "An " : "an ")),
    explanationVi: "Trước danh từ/tính từ bắt đầu bằng nguyên âm (a, e, i, o, u), dùng mạo từ 'an'.",
  },
  {
    id: "space_before_punctuation",
    code: "C",
    category: "punctuation",
    regex: /\s+([,.;!?])/g,
    replacement: "$1",
    explanationVi: "Không đặt khoảng trắng trước dấu câu.",
  },
];

export function validateSubmissionInput(
  content: string,
  minWords: number,
  maxWords: number,
): InputValidationResult {
  if (!content || typeof content !== "string" || !content.trim()) {
    return {
      valid: false,
      errorCode: "EMPTY_CONTENT",
      message: "Bài viết không được để trống.",
      wordCount: 0,
    };
  }

  const trimmed = content.trim();
  const wordCount = countWords(trimmed);

  if (wordCount < minWords) {
    return {
      valid: false,
      errorCode: "TOO_SHORT",
      message: `Bài viết hiện có ${wordCount} từ, cần tối thiểu ${minWords} từ để AI đánh giá chính xác.`,
      wordCount,
    };
  }

  if (wordCount > maxWords) {
    return {
      valid: false,
      errorCode: "TOO_LONG",
      message: `Bài viết vượt quá giới hạn tối đa ${maxWords} từ (hiện tại ${wordCount} từ).`,
      wordCount,
    };
  }

  // Spam / gibberish guards
  const urls = trimmed.match(/https?:\/\/\S+/gi) ?? [];
  if (urls.length >= 3) {
    return {
      valid: false,
      errorCode: "SPAM_URLS",
      message: "Bài viết chứa quá nhiều đường dẫn URL không hợp lệ.",
      wordCount,
    };
  }

  const tokens = trimmed.split(/\s+/);
  if (tokens.some((t) => t.length > 48 && !t.includes("-"))) {
    return {
      valid: false,
      errorCode: "SPAM_LONG_TOKEN",
      message: "Bài viết chứa chuỗi ký tự bất thường quá dài.",
      wordCount,
    };
  }

  // Check consecutive identical word spam (>= 12 times)
  let streak = 1;
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i]!.toLowerCase() === tokens[i - 1]!.toLowerCase()) {
      streak++;
      if (streak >= 12) {
        return {
          valid: false,
          errorCode: "SPAM_REPETITION",
          message: "Phát hiện lặp từ bất thường (spam) trong bài viết.",
          wordCount,
        };
      }
    } else {
      streak = 1;
    }
  }

  // Lightweight English detection (allows short quotes/Vietnamese proper nouns without false rejection)
  const alphaWords = trimmed.match(/[A-Za-zÀ-ỹ]+/g) ?? [];
  const asciiAlphaWords = alphaWords.filter((w) => /^[A-Za-z]+$/.test(w));
  const asciiRatio = alphaWords.length > 0 ? asciiAlphaWords.length / alphaWords.length : 0;
  const englishHits = asciiAlphaWords.filter((w) =>
    ENGLISH_FUNCTION_WORDS.has(w.toLowerCase()),
  ).length;

  if (asciiRatio < 0.5) {
    return {
      valid: false,
      errorCode: "NON_ENGLISH",
      message:
        "Hệ thống chấm bài tiếng Anh cần nội dung chủ yếu bằng tiếng Anh (có thể giữ tên riêng hoặc trích dẫn ngắn).",
      wordCount,
    };
  }

  const languageUncertain = asciiRatio < 0.65 || (wordCount >= 15 && englishHits === 0);
  return { valid: true, wordCount, ...(languageUncertain ? { languageUncertain: true } : {}) };
}

export interface DatasetErrorPatternRef {
  id: string;
  incorrect: string;
  correct: string;
  normalizedIncorrect: string;
  category: string;
  errorGroup: string;
  explanationVi: string | null;
  explanationEn: string | null;
}

export function runLocalAnalysis(
  text: string,
  datasetPatterns: DatasetErrorPatternRef[] = [],
): LocalAnalysisResult {
  const wordCount = countWords(text);
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => /[A-Za-z0-9]/.test(s));

  const words = (text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? []).filter(Boolean);
  const uniqueWords = new Set(words);
  const lexicalDiversity =
    words.length > 0 ? Number((uniqueWords.size / words.length).toFixed(2)) : 0;

  // Content word repetition (>= 4 chars, not stopword, >= 4 occurrences)
  const freq = new Map<string, number>();
  for (const w of words) {
    if (w.length >= 4 && !ENGLISH_FUNCTION_WORDS.has(w)) {
      freq.set(w, (freq.get(w) ?? 0) + 1);
    }
  }
  const repeatedWords = Array.from(freq.entries())
    .filter(([, count]) => count >= 4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([word, count]) => ({ word, count }));

  const issues: LocalIssue[] = [];
  const usedRanges: Array<[number, number]> = [];
  const overlaps = (start: number, end: number) =>
    usedRanges.some(([s, e]) => start < e && end > s);

  for (const rule of HIGH_CONFIDENCE_RULES) {
    rule.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.regex.exec(text)) !== null) {
      let rawMatch = match[0];
      let start = match.index;
      // Trim leading whitespace captured by regex like lowercase_i
      if (/^\s/.test(rawMatch)) {
        rawMatch = rawMatch.slice(1);
        start += 1;
      }
      const end = start + rawMatch.length;
      if (overlaps(start, end)) continue;

      const correction =
        typeof rule.replacement === "function"
          ? rule.replacement(rawMatch)
          : rawMatch.replace(new RegExp(rule.regex.source, "i"), rule.replacement);

      if (correction === rawMatch) continue;
      usedRanges.push([start, end]);
      issues.push({
        id: `local_${rule.id}_${start}`,
        code: rule.code,
        category: rule.category,
        ruleId: rule.id,
        original: rawMatch,
        correction,
        explanationVi: rule.explanationVi,
        start,
        end,
        source: "rule",
      });
      if (issues.length >= 12) break;
    }
  }

  // Match against imported dataset error patterns (sentence/phrase exact normalized match)
  if (datasetPatterns.length > 0 && issues.length < 15) {
    const lowerText = text.toLowerCase();
    for (const pat of datasetPatterns) {
      const target = pat.incorrect.trim();
      if (target.length < 6) continue;
      const idx = lowerText.indexOf(target.toLowerCase());
      if (idx === -1) continue;
      const end = idx + target.length;
      if (overlaps(idx, end)) continue;

      const code = (["G", "V", "C", "T"].includes(pat.errorGroup) ? pat.errorGroup : "G") as
        "G" | "V" | "C" | "T";
      usedRanges.push([idx, end]);
      issues.push({
        id: `ds_${pat.id}_${idx}`,
        code,
        category: pat.category,
        ruleId: pat.id,
        original: text.slice(idx, end),
        correction: pat.correct,
        explanationVi:
          pat.explanationVi ||
          pat.explanationEn ||
          `Nên sửa thành: "${pat.correct}" (${pat.category}).`,
        start: idx,
        end,
        source: "dataset",
      });
      if (issues.length >= 15) break;
    }
  }

  // Spacing check (multiple spaces)
  const doubleSpaceMatch = / {2,}/.exec(text);
  if (
    doubleSpaceMatch &&
    !overlaps(doubleSpaceMatch.index, doubleSpaceMatch.index + doubleSpaceMatch[0].length)
  ) {
    issues.push({
      id: `local_spacing_${doubleSpaceMatch.index}`,
      code: "C",
      category: "formatting",
      ruleId: "double_spaces",
      original: doubleSpaceMatch[0],
      correction: " ",
      explanationVi: "Có nhiều khoảng trắng thừa liên tiếp.",
      start: doubleSpaceMatch.index,
      end: doubleSpaceMatch.index + doubleSpaceMatch[0].length,
      source: "rule",
    });
  }

  return {
    wordCount,
    sentenceCount: sentences.length,
    paragraphCount: Math.max(1, paragraphs.length),
    avgSentenceLength:
      sentences.length > 0 ? Number((wordCount / sentences.length).toFixed(1)) : wordCount,
    lexicalDiversity,
    repeatedWords,
    issues: issues.sort((a, b) => a.start - b.start),
  };
}
