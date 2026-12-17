import fs from "node:fs";
import path from "node:path";

/**
 * Streams top-level JSON objects from a UTF-8 JSON array file (`[ {...}, {...} ]`)
 * using a 64KB chunk reader so large datasets (e.g. 26k+ dictionary entries) never
 * require loading the whole file into memory at once.
 */
export async function* streamJsonArrayObjects<T = Record<string, unknown>>(
  filePath: string,
): AsyncGenerator<T> {
  const stream = fs.createReadStream(filePath, {
    encoding: "utf8",
    highWaterMark: 64 * 1024,
  });

  let inArray = false;
  let inString = false;
  let escaped = false;
  let depth = 0;
  let current = "";

  for await (const chunk of stream as AsyncIterable<string>) {
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i]!;

      if (!inArray) {
        if (ch === "[") inArray = true;
        continue;
      }

      if (depth === 0) {
        if (ch === "{") {
          depth = 1;
          current = "{";
          inString = false;
          escaped = false;
        } else if (ch === "]") {
          return;
        }
        continue;
      }

      current += ch;

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else {
        if (ch === '"') {
          inString = true;
        } else if (ch === "{") {
          depth++;
        } else if (ch === "}") {
          depth--;
          if (depth === 0) {
            yield JSON.parse(current) as T;
            current = "";
          }
        }
      }
    }
  }
}

const EMAIL_PII_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

function stripControlChars(str: string): string {
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127
    ) {
      continue;
    }
    out += str[i];
  }
  return out;
}

export function sanitizeDatasetText(input: unknown): string {
  if (typeof input !== "string") return "";
  return stripControlChars(input).replace(EMAIL_PII_RE, "[redacted-email]").trim();
}

export function normalizeLookupText(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

export function mapErrorCategoryToGroup(category: string): "G" | "V" | "C" | "T" {
  const c = category.toLowerCase();
  if (
    c.includes("vocab") ||
    c.includes("collocation") ||
    c.includes("word choice") ||
    c.includes("confus") ||
    c.includes("idiom") ||
    c.includes("phrasal") ||
    c.includes("preposition")
  ) {
    return "V";
  }
  if (
    c.includes("coher") ||
    c.includes("cohes") ||
    c.includes("connector") ||
    c.includes("transition") ||
    c.includes("sentence") ||
    c.includes("linking")
  ) {
    return "C";
  }
  if (c.includes("task") || c.includes("register") || c.includes("relevance")) {
    return "T";
  }
  return "G";
}

export function inferPromptDifficulty(record: Record<string, unknown>): {
  cefrLevel: string;
  difficulty: "foundation" | "standard" | "advanced";
} {
  const task = Number(record["task"] ?? 2);
  const examModule = String(record["exam_module"] ?? "academic");
  const questionType = String(record["question_type"] ?? "");
  const sourceId = String(record["source_id"] ?? "");

  if (task === 1 && (examModule === "general" || questionType === "letter")) {
    return { cefrLevel: "B1", difficulty: "foundation" };
  }
  if (task === 1 && (questionType === "process" || questionType === "pie")) {
    return { cefrLevel: "B2", difficulty: "standard" };
  }
  if (task === 2 && sourceId === "synessay") {
    return { cefrLevel: "C1", difficulty: "advanced" };
  }
  return { cefrLevel: "B2", difficulty: "standard" };
}

export function resolveDatasetDir(cliDir?: string, envDir?: string): string | null {
  const candidates = [
    cliDir,
    envDir ? path.resolve(process.cwd(), envDir) : undefined,
    envDir,
    path.resolve(process.cwd(), "ielts-writing-dataset"),
    path.resolve(process.cwd(), "dataset"),
    "C:\\Users\\ACER\\Downloads\\ielts-writing-dataset",
  ].filter((v): v is string => Boolean(v && v.trim()));

  for (const dir of candidates) {
    const manifestPath = path.join(dir, "manifest.json");
    if (fs.existsSync(manifestPath)) return dir;
  }
  return null;
}
