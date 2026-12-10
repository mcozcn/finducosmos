import { httpError, withRetry } from "./retry.js";
import { stripHtml } from "./sources.js";
import type { NewsItem } from "./types.js";

export const NEWS_FEED = "https://www.nasa.gov/feed/";
const DAY_MS = 86_400_000;
const SUMMARY_MAX = 400;

const unwrapCdata = (s: string) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1");

/** Items of a WordPress RSS feed; an item without a parseable pubDate is dropped. */
export function parseFeed(xml: string): NewsItem[] {
  const items: NewsItem[] = [];
  for (const it of xml.match(/<item>[\s\S]*?<\/item>/g) ?? []) {
    const tag = (name: string) => unwrapCdata(it.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? "");
    const ms = Date.parse(tag("pubDate"));
    if (Number.isNaN(ms)) continue;
    items.push({
      title: stripHtml(tag("title")),
      link: tag("link").trim(),
      published: new Date(ms),
      categories: [...it.matchAll(/<category>([\s\S]*?)<\/category>/g)].map((m) => stripHtml(unwrapCdata(m[1]))),
      summary: stripHtml(tag("description")).slice(0, SUMMARY_MAX),
      html: tag("content:encoded"),
    });
  }
  return items;
}

/**
 * nasa.gov news of the last `days` days (APOD excluded: it has its own path), newest first.
 * A feed that cannot be read gives an empty list: the day then gets a timeless topic.
 */
export async function fetchNews(opts: { now: Date; fetchFn?: typeof fetch; days?: number; maxPages?: number }): Promise<NewsItem[]> {
  const fetchFn = opts.fetchFn ?? fetch;
  const since = opts.now.getTime() - (opts.days ?? 5) * DAY_MS;
  const out: NewsItem[] = [];
  try {
    for (let page = 1; page <= (opts.maxPages ?? 3); page++) {
      const url = page === 1 ? NEWS_FEED : `${NEWS_FEED}?paged=${page}`;
      const xml = await withRetry(async () => {
        const res = await fetchFn(url, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw httpError(`HTTP ${res.status} for ${url}`, res.status);
        return res.text();
      }, { label: "NASA news feed" });
      const items = parseFeed(xml);
      out.push(...items.filter((n) => n.published.getTime() >= since && !/^APOD:/i.test(n.title)));
      if (items.length === 0 || items.some((n) => n.published.getTime() < since)) break;
    }
  } catch (err) {
    console.warn(`NASA news feed unavailable: ${(err as Error).message}`);
  }
  return out;
}
