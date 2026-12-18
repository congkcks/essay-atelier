import type { WritingPromptItem } from "@/lib/api";

export function promptHeading({ title, topic }: Pick<WritingPromptItem, "title" | "topic">) {
  const stripped = title?.replace(/^Task [12] (?:—|–|-) /i, "");
  const heading = stripped || topic;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(heading)) return heading;
  return heading.charAt(0).toUpperCase() + heading.slice(1).replaceAll("-", " ");
}
