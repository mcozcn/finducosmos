import { ACCOUNT_HANDLE } from "./config.js";
import type { ReelContent } from "./types.js";

/** Always in the caption, after the Reel's own tags. */
export const CORE_HASHTAGS = ["space", "nasa"];
const MAX_CAPTION = 2200;
const FOLLOW_LINE = `Follow for a new piece of the universe every day → ${ACCOUNT_HANDLE}`;
const SUBSCRIBE_LINE = "Subscribe for a new piece of the universe every day";
const MAX_YOUTUBE_TITLE = 100;
/** Instagram allows at most 5 hashtags per post. */
export const MAX_TAGS = 5;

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
  // Instagram's 5-tag limit counts every #tag in the caption, including any the model left in the body.
  const bodyTags = content.caption.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
  const room = Math.max(0, MAX_TAGS - bodyTags);
  const core = CORE_HASHTAGS.map((t) => t.toLocaleLowerCase("en"));
  // The Reel's own tags fill the slots the core tags leave; the core tags close the list.
  const own = dedupeTags(content.hashtags.map(normTag)).filter((t) => !core.includes(t.toLocaleLowerCase("en")));
  const tags = [...own.slice(0, Math.max(0, room - CORE_HASHTAGS.length)), ...CORE_HASHTAGS].slice(0, room);
  const footer = [
    "",
    `📷 ${meta.credit}`,
    `Source: ${meta.sourceUrl}`,
    FOLLOW_LINE,
    ...(tags.length ? ["", tags.map((t) => `#${t}`).join(" ")] : []),
  ].join("\n");
  const space = MAX_CAPTION - footer.length;
  const body = content.caption.length > space ? content.caption.slice(0, space - 1).trimEnd() + "…" : content.caption;
  return body + footer;
}

/** The Reel title for a YouTube Short: no emphasis marks, within YouTube's 100-character limit. */
export function youtubeTitle(content: ReelContent): string {
  const t = content.title.replace(/\*/g, "").trim();
  return t.length > MAX_YOUTUBE_TITLE ? t.slice(0, MAX_YOUTUBE_TITLE - 1).trimEnd() + "…" : t;
}

/** The Instagram caption reworded for YouTube: a subscribe line instead of the @handle, and #Shorts with the tags. */
export function youtubeDescription(caption: string): string {
  const lines = caption.replace(FOLLOW_LINE, SUBSCRIBE_LINE).split("\n");
  const last = lines[lines.length - 1];
  const isTagLine = /^#[\p{L}\p{N}_]+(\s+#[\p{L}\p{N}_]+)*$/u.test(last);
  return isTagLine ? `${lines.join("\n")} #Shorts` : `${lines.join("\n")}\n\n#Shorts`;
}
