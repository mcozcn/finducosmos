import { ACCOUNT_HANDLE } from "./config.js";
import type { ReelContent } from "./types.js";

export const CORE_HASHTAGS = ["space", "astronomy", "nasa", "universe", "astrophotography"];
const MAX_CAPTION = 2200;
const MAX_TAGS = 30;

const normTag = (t: string) => t.replace(/[^\p{L}\p{N}_]/gu, "");

function dedupeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  return tags.filter((t) => {
    const key = t.toLocaleLowerCase("en");
    if (!t || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildCaption(
  content: ReelContent,
  meta: { credit: string; sourceUrl: string },
): string {
  // Instagram's 30-tag limit counts every #tag in the caption, including any the model left in the body.
  const bodyTags = content.caption.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
  const tags = dedupeTags([...CORE_HASHTAGS, ...content.hashtags].map(normTag)).slice(0, Math.max(0, MAX_TAGS - bodyTags));
  const footer = [
    "",
    `📷 ${meta.credit}`,
    `Source: ${meta.sourceUrl}`,
    `Follow for a new piece of the universe every day → ${ACCOUNT_HANDLE}`,
    ...(tags.length ? ["", tags.map((t) => `#${t}`).join(" ")] : []),
  ].join("\n");
  const room = MAX_CAPTION - footer.length;
  const body = content.caption.length > room ? content.caption.slice(0, room - 1).trimEnd() + "…" : content.caption;
  return body + footer;
}
