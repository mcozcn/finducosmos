# News Topics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On days with strong recent NASA news, the daily carousel is about that story. Its text and pictures come from the NASA article itself. On other days the bot falls back to today's timeless topics.

**Architecture:**
- A new `src/news.ts` reads the nasa.gov RSS feed: the last 5 days, at most 3 pages.
- `pickTopic` sees the news list and may answer with a `newsUrl`. This works the way APOD already works through `useApod`.
- `findSource` builds the source from the article's `content:encoded` HTML: the text plus NASA-hosted `<figure>` images. The cover image becomes the source image, and the remaining images become `extraPictures`.
- `chooseSlidePictures` offers `extraPictures` as the first slide candidates, before library search results.

**Tech Stack:**
- Node 24 and TypeScript (ESM, `.js` import suffixes)
- vitest
- zod 4
- No new dependencies. The RSS is parsed with regexes; the feed is a fixed WordPress format.

**Spec:** `docs/superpowers/specs/2026-12-09-news-topics-design.md`

## Global Constraints

- Source is NASA only: `https://www.nasa.gov/feed/`. Pages are fetched as `?paged=2` and `?paged=3`, with 10 items per page and at most 3 pages.
- News window: items whose `pubDate` is within 5 days of `now`. Items whose title starts with `APOD:` are dropped.
- News `summary`: the `description` with HTML removed, at most 400 characters.
- The fetch uses `withRetry`, a 30-second timeout and an injectable `fetchFn`. If the feed cannot be read, the result is an empty list plus a `console.warn`. The day's post must never be lost to the feed.
- Images are kept only from NASA hosts: `assets.science.nasa.gov`, `images-assets.nasa.gov` and `www.nasa.gov/wp-content`. `dynamicimage` URLs get their query replaced with `?w=2400`.
- Image credit comes from the `Credit:` text in the `figcaption`, passed through `cleanCredit`. Without one, the credit is `NASA`.
- A figure whose caption passes `hasThirdPartyRights` is skipped.
- The cover must have a short edge of at least 720 px (`MIN_SHORT_EDGE`). Slide pictures must have at least 600 px (`SLIDE_MIN_SHORT_EDGE`). The article text must be at least `MIN_TEXT` (200) characters.
- The schedule, writer, verifier, renderer, reviewer, publishing, history and `redo` are unchanged. `redo` still supports only NASA Image Library posts; a news post cannot be redone. This is a known limitation and is acceptable.
- Every commit message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Map

| File | Change |
|---|---|
| `src/types.ts` | Add `NewsItem` and `NewsPicture`. Add `newsUrl?` to `TopicChoice` and `extraPictures?` to `SourceMaterial`. |
| `src/news.ts` (new) | `parseFeed`, `fetchNews` and `NEWS_FEED`. |
| `src/schemas.ts` | Add `newsUrl` to `TopicSchema`. |
| `src/topic.ts` | Add the news list to the prompt, the news rule to SYSTEM, and the unknown-`newsUrl` check. |
| `src/sources.ts` | Export `SLIDE_MIN_SHORT_EDGE`. Add `newsFigures`, `newsText` and the `newsUrl` branch in `findSource`. |
| `src/pictures.ts` | Use `SLIDE_MIN_SHORT_EDGE` from sources. `PictureCandidate.image?` lets extras skip the download. Offer extras first. |
| `src/pipeline.ts` | Add `PipelineDeps.news`. Fetch once, pass to `pickTopic` and `findSource`, and do not re-offer tried news. |
| `src/main.ts` | Wire `news: () => fetchNews({ now })`. |
| `tests/fixtures/news-feed.xml` (new) | The RSS fixture. |
| `tests/news.test.ts` (new), `tests/topic.test.ts`, `tests/sources.test.ts`, `tests/pictures.test.ts`, `tests/pipeline.test.ts` | Tests. |

---

### Task 1: News feed reader

**Files:**
- Modify: `src/types.ts`, by appending at the end of the file
- Create: `src/news.ts`
- Create: `tests/fixtures/news-feed.xml`
- Test: `tests/news.test.ts`

**Interfaces:**
- Produces, in `src/types.ts`:
  ```ts
  export interface NewsItem {
    title: string;       // plain text
    link: string;        // article URL; the news item's identity
    published: Date;
    categories: string[];
    summary: string;     // plain text, ≤ 400 chars
    html: string;        // content:encoded, raw article HTML
  }
  ```
- Produces, in `src/news.ts`:
  - `export const NEWS_FEED = "https://www.nasa.gov/feed/"`
  - `export function parseFeed(xml: string): NewsItem[]` (items with an unparseable `pubDate` are dropped)
  - `export async function fetchNews(opts: { now: Date; fetchFn?: typeof fetch; days?: number; maxPages?: number }): Promise<NewsItem[]>`

- [ ] **Step 1: Add the `NewsItem` type**

Append to `src/types.ts`:

```ts
/** One recent nasa.gov news article from the RSS feed. */
export interface NewsItem {
  title: string;
  /** Article URL; also the news item's identity (TopicChoice.newsUrl). */
  link: string;
  published: Date;
  categories: string[];
  /** Plain-text teaser, at most 400 characters. */
  summary: string;
  /** content:encoded: the article's full HTML, figures included. */
  html: string;
}
```

- [ ] **Step 2: Write the fixture**

Create `tests/fixtures/news-feed.xml`. Its three items are:
- a fresh article with four figures: NASA-hosted with credit, a YouTube embed, CC BY, and wp-content without a caption
- a fresh APOD
- an article 10 days old

```xml
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
<title>NASA</title>
<item>
  <title>NASA&#8217;s Roman Reveals Milky Way Heart</title>
  <link>https://science.nasa.gov/missions/roman/milky-way-heart/</link>
  <pubDate>Fri, 20 Nov 2026 15:00:00 +0000</pubDate>
  <category><![CDATA[Astrophysics]]></category>
  <category><![CDATA[Nancy Grace Roman Space Telescope]]></category>
  <description><![CDATA[<p>Roman stitched 28 fields of view into a mosaic of 300 million stars. […]</p>]]></description>
  <content:encoded><![CDATA[<p>This mosaic from NASA&#8217;s Nancy Grace Roman Space Telescope contains a staggering 300 million stars. It stitches together 28 Roman fields of view to showcase the crowded core of our galaxy. Roman will revisit part of this region repeatedly to reveal planets, isolated black holes and more.</p>
<figure class="wp-block-image"><img src="https://assets.science.nasa.gov/dynamicimage/assets/science/missions/rst/releases/2026/12/STScI-MW.jpg?w=1024&amp;fit=clip" alt=""/><figcaption>The center of the Milky Way. Credit: NASA, STScI, Caltech/IPAC</figcaption></figure>
<figure class="wp-block-embed"><iframe src="https://www.youtube.com/embed/AZx"></iframe><figcaption>Video. Credit: NASA Goddard</figcaption></figure>
<figure><img src="https://assets.science.nasa.gov/dynamicimage/assets/science/missions/rst/partner.jpg" alt=""/><figcaption>Partner photo (CC BY 4.0)</figcaption></figure>
<figure><img src="https://www.nasa.gov/wp-content/uploads/2026/11/roman-team.jpg" alt=""/></figure>
<script>var x = 1;</script>
<p>No other telescope has both a large enough view and sharp enough infrared vision to monitor this many stars.</p>]]></content:encoded>
</item>
<item>
  <title>APOD: 2026 November 20 &#8211; A Galaxy</title>
  <link>https://apod.nasa.gov/apod/ap261120.html</link>
  <pubDate>Fri, 20 Nov 2026 05:00:00 +0000</pubDate>
  <description><![CDATA[<p>APOD</p>]]></description>
  <content:encoded><![CDATA[<p>APOD</p>]]></content:encoded>
</item>
<item>
  <title>Old News</title>
  <link>https://www.nasa.gov/old-news/</link>
  <pubDate>Wed, 11 Nov 2026 12:00:00 +0000</pubDate>
  <description><![CDATA[<p>Old</p>]]></description>
  <content:encoded><![CDATA[<p>Old</p>]]></content:encoded>
</item>
</channel>
</rss>
```

- [ ] **Step 3: Write the failing tests**

Create `tests/news.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { fetchNews, NEWS_FEED, parseFeed } from "../src/news.js";

const xml = readFileSync("tests/fixtures/news-feed.xml", "utf8");
const NOW = new Date("2026-11-21T16:00:00Z");
const ok = (body: string) => new Response(body, { status: 200 });

beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe("parseFeed", () => {
  it("reads title, link, date, categories, plain summary and raw HTML of each item", () => {
    const [first] = parseFeed(xml);
    expect(first.title).toBe("NASA’s Roman Reveals Milky Way Heart");
    expect(first.link).toBe("https://science.nasa.gov/missions/roman/milky-way-heart/");
    expect(first.published.toISOString()).toBe("2026-11-20T15:00:00.000Z");
    expect(first.categories).toEqual(["Astrophysics", "Nancy Grace Roman Space Telescope"]);
    expect(first.summary).toBe("Roman stitched 28 fields of view into a mosaic of 300 million stars. […]");
    expect(first.html).toContain("<figure");
    expect(first.html).not.toContain("CDATA");
  });

  it("caps the summary at 400 characters and drops items without a valid date", () => {
    const long = `<rss><channel><item><title>A</title><link>https://x/a</link><pubDate>Fri, 20 Nov 2026 15:00:00 +0000</pubDate><description>${"y".repeat(900)}</description></item><item><title>B</title><link>https://x/b</link><pubDate>not a date</pubDate></item></channel></rss>`;
    const items = parseFeed(long);
    expect(items).toHaveLength(1);
    expect(items[0].summary).toHaveLength(400);
  });
});

describe("fetchNews", () => {
  it("keeps the last 5 days, drops APOD, and stops paging once an older item appears", async () => {
    const fetchFn = vi.fn(async () => ok(xml));
    const news = await fetchNews({ now: NOW, fetchFn: fetchFn as any });
    expect(news.map((n) => n.title)).toEqual(["NASA’s Roman Reveals Milky Way Heart"]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect((fetchFn.mock.calls[0] as any)[0]).toBe(NEWS_FEED);
  });

  it("pages on while every item is recent, up to maxPages", async () => {
    const recentOnly = xml.replace(/<item>\s*<title>Old News[\s\S]*?<\/item>/, "");
    const fetchFn = vi.fn(async () => ok(recentOnly));
    await fetchNews({ now: NOW, fetchFn: fetchFn as any, maxPages: 3 });
    expect(fetchFn.mock.calls.map((c: any) => c[0])).toEqual([NEWS_FEED, `${NEWS_FEED}?paged=2`, `${NEWS_FEED}?paged=3`]);
  });

  it("returns an empty list and warns when the feed cannot be read", async () => {
    const fetchFn = vi.fn(async () => new Response("nope", { status: 404 }));
    expect(await fetchNews({ now: NOW, fetchFn: fetchFn as any })).toEqual([]);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("NASA news feed unavailable"));
  });

  it("keeps the items of earlier pages when a later page fails", async () => {
    const recentOnly = xml.replace(/<item>\s*<title>Old News[\s\S]*?<\/item>/, "");
    const fetchFn = vi.fn(async (u: string) => (u === NEWS_FEED ? ok(recentOnly) : new Response("", { status: 404 })));
    const news = await fetchNews({ now: NOW, fetchFn: fetchFn as any });
    expect(news).toHaveLength(1);
  });
});
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `npx vitest run tests/news.test.ts`
Expected: FAIL. `Cannot find module '../src/news.js'`

- [ ] **Step 5: Implement `src/news.ts`**

```ts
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
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run tests/news.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 7: Commit**

```bash
git add src/types.ts src/news.ts tests/news.test.ts tests/fixtures/news-feed.xml
git commit -m "feat: read recent NASA news from the nasa.gov RSS feed

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Topic picker offers recent news

**Files:**
- Modify: `src/types.ts` (`TopicChoice`)
- Modify: `src/schemas.ts:4-9` (`TopicSchema`)
- Modify: `src/topic.ts`
- Test: `tests/topic.test.ts`

**Interfaces:**
- Consumes: `NewsItem` (Task 1)
- Produces:
  - `TopicChoice.newsUrl?: string | null`. It is optional so that old `content.json` files and existing call sites stay valid.
  - `pickTopic(args: { askJson; recent; last; apodTitle; exclude?; news?: NewsItem[] })`. When `newsUrl` is set, it equals the `link` of one item in `news`. An empty string counts as `null`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/topic.test.ts` (inside the file, after the existing `describe`):

```ts
import type { NewsItem } from "../src/types.js";

const newsItem = (o: Partial<NewsItem> = {}): NewsItem => ({
  title: "NASA’s Roman Reveals Milky Way Heart", link: "https://science.nasa.gov/roman/mw/",
  published: new Date("2026-11-20T15:00:00Z"), categories: ["Astrophysics"],
  summary: "300 million stars in one mosaic.", html: "<p>x</p>", ...o,
});

describe("pickTopic with recent news", () => {
  it("lists the news with date, categories, summary and link, and explains when to pick one", async () => {
    const ask = fakeAsk({ category: "stars_galaxies", titleTr: "Samanyolu'nun kalbi", searchQueryEn: "milky way center", useApod: false, newsUrl: null });
    await pickTopic({ askJson: ask, recent: [], last: null, apodTitle: null, news: [newsItem()] });
    const { user, system } = (ask as any).mock.calls[0][0];
    expect(user).toContain("1. [2026-11-20] NASA’s Roman Reveals Milky Way Heart (Astrophysics)");
    expect(user).toContain("300 million stars in one mosaic.");
    expect(user).toContain("link: https://science.nasa.gov/roman/mw/");
    expect(system).toContain("newsUrl");
    expect(system).toContain("contracts");
  });

  it("returns a news topic whose newsUrl is one of the listed links", async () => {
    const ask = fakeAsk({ category: "stars_galaxies", titleTr: "Samanyolu'nun kalbi", searchQueryEn: "milky way center", useApod: false, newsUrl: "https://science.nasa.gov/roman/mw/" });
    const t = await pickTopic({ askJson: ask, recent: [], last: null, apodTitle: null, news: [newsItem()] });
    expect(t.newsUrl).toBe("https://science.nasa.gov/roman/mw/");
  });

  it("rejects a newsUrl that is not in the list", async () => {
    const ask = fakeAsk({ category: "stars_galaxies", titleTr: "x", searchQueryEn: "x", useApod: false, newsUrl: "https://made.up/" });
    await expect(pickTopic({ askJson: ask, recent: [], last: null, apodTitle: null, news: [newsItem()] })).rejects.toThrow("not in the news list");
  });

  it("treats an empty newsUrl as a timeless topic and says so when there is no news", async () => {
    const ask = fakeAsk({ category: "scale", titleTr: "Ölçek", searchQueryEn: "scale", useApod: false, newsUrl: "" });
    const t = await pickTopic({ askJson: ask, recent: [], last: null, apodTitle: null, news: [] });
    expect(t.newsUrl).toBeNull();
    expect((ask as any).mock.calls[0][0].user).toContain("No recent NASA news today; newsUrl must be null.");
  });
});
```

Move the new `import type { NewsItem }` line to the top of the file, next to the other imports.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/topic.test.ts`
Expected: FAIL. The prompt has no news list, and there is no "not in the news list" error.

- [ ] **Step 3: Add `newsUrl` to the type and schema**

In `src/types.ts`, inside `TopicChoice`, after `useApod: boolean;`:

```ts
  /** Link of the chosen nasa.gov news item; null/absent for a timeless (or APOD) topic. */
  newsUrl?: string | null;
```

In `src/schemas.ts`, inside `TopicSchema`, after the `useApod` line:

```ts
  newsUrl: z.string().nullable().describe("link of the chosen item from the recent NASA news list, or null for a timeless topic"),
```

- [ ] **Step 4: Implement it in `src/topic.ts`**

Replace the `SYSTEM` constant with the following:

```ts
const SYSTEM = `You choose one topic per day for a Turkish-language Instagram page about space and astronomy.
Audience: curious general public in Turkey. Topics must be things NASA has published images and descriptions about.
Prefer surprising, concrete, visual topics. Write titleTr in natural Turkish.
Recent NASA news: if the list holds a story that is genuinely interesting and visual for this audience (a new image, a discovery, a launch or landing, a record), choose it and set newsUrl to its link; the topic is then that story.
Never choose contracts, vendor selections, seminars, event announcements, puzzles, staff news or policy news without a picture.
If no news item qualifies, set newsUrl to null and choose a timeless topic.`;
```

Change the `pickTopic` signature and body:

```ts
export async function pickTopic(args: {
  askJson: AskJson;
  recent: string[];
  last: Category | null;
  apodTitle: string | null;
  exclude?: string[];
  news?: NewsItem[];
}): Promise<TopicChoice> {
  const banned = [...args.recent, ...(args.exclude ?? [])];
  const news = args.news ?? [];
  const allowed = CATEGORIES.filter((c) => c !== args.last && (c !== "apod" || args.apodTitle !== null));
  const newsList = news.length
    ? `Recent NASA news (newest first):\n${news.map((n, i) => [
        `${i + 1}. [${n.published.toISOString().slice(0, 10)}] ${n.title}${n.categories.length ? ` (${n.categories.join(", ")})` : ""}`,
        `   ${n.summary}`,
        `   link: ${n.link}`,
      ].join("\n")).join("\n")}`
    : "No recent NASA news today; newsUrl must be null.";
  const user = [
    `Allowed categories: ${allowed.join(", ")}`,
    `Yesterday's category (do not use): ${args.last ?? "none"}`,
    args.apodTitle
      ? `Today's NASA APOD image is "${args.apodTitle}". You may pick it (category "apod", useApod true) if it is interesting.`
      : `There is no usable APOD image today; useApod must be false.`,
    newsList,
    `Do NOT repeat or closely paraphrase any of these recent topics:\n${banned.map((t) => `- ${t}`).join("\n") || "- (none)"}`,
  ].join("\n\n");

  const raw = await args.askJson({ schema: TopicSchema, system: SYSTEM, user });
  const t: TopicChoice = { ...raw, newsUrl: raw.newsUrl?.trim() || null };

  if (t.category === args.last) throw new TopicRuleError(`Topic uses the same category as yesterday: ${t.category}`, t);
  if (t.useApod && !args.apodTitle) throw new TopicRuleError("Topic wants APOD but there is no image APOD today", t);
  if (t.newsUrl && !news.some((n) => n.link === t.newsUrl)) throw new TopicRuleError(`Topic newsUrl is not in the news list: ${t.newsUrl}`, t);
  const norm = (s: string) => s.trim().toLocaleLowerCase("tr");
  if (banned.some((b) => norm(b) === norm(t.titleTr))) throw new TopicRuleError(`Topic repeats a recent title: ${t.titleTr}`, t);
  return t;
}
```

Change the type import line at the top to the following:

```ts
import { CATEGORIES, type Category, type NewsItem, type TopicChoice } from "./types.js";
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/topic.test.ts`
Expected: PASS. All tests pass, the old ones included; their fake answers lack `newsUrl`, and `raw.newsUrl?.trim()` handles that.

- [ ] **Step 6: Typecheck**

Run: `npm run typecheck`
Expected: no errors

- [ ] **Step 7: Commit**

```bash
git add src/types.ts src/schemas.ts src/topic.ts tests/topic.test.ts
git commit -m "feat: let the topic picker choose a strong recent NASA news story

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Source from a news article

**Files:**
- Modify: `src/types.ts` (add `NewsPicture`, add `SourceMaterial.extraPictures?`)
- Modify: `src/sources.ts`
- Test: `tests/sources.test.ts`

**Interfaces:**
- Consumes: `NewsItem` (Task 1) and `TopicChoice.newsUrl` (Task 2)
- Produces:
  - `export interface NewsPicture { id: string; title: string; description: string; credit: string; url: string; image: Buffer }` in `src/types.ts`. Ids are `NEWS-1`, `NEWS-2`, and so on, in article order among the usable pictures.
  - `SourceMaterial.extraPictures?: NewsPicture[]`, which holds the usable article pictures other than the cover.
  - `export const SLIDE_MIN_SHORT_EDGE = 600` in `src/sources.ts`
  - `export function newsFigures(html: string): { url: string; caption: string; credit: string }[]`
  - `export function newsText(html: string): string`
  - `findSource(topic, deps: { nasa; apod; sizeOf?; excludeUrls?; news?: NewsItem[] })`. With `topic.newsUrl` set, it uses only the article. It returns `null` when the article is unknown or excluded, its text is shorter than 200 characters, or no picture reaches 720 px.

- [ ] **Step 1: Write the failing tests**

Append to `tests/sources.test.ts`. Add `newsFigures` and `newsText` to the existing `../src/sources.js` import, and add the new imports at the top:

```ts
import { readFileSync as readFixture } from "node:fs";
import { parseFeed } from "../src/news.js";

const [newsArticle] = parseFeed(readFixture("tests/fixtures/news-feed.xml", "utf8"));
const MW = "https://assets.science.nasa.gov/dynamicimage/assets/science/missions/rst/releases/2026/12/STScI-MW.jpg?w=2400";
const TEAM = "https://www.nasa.gov/wp-content/uploads/2026/11/roman-team.jpg";

describe("newsFigures", () => {
  it("keeps NASA-hosted images only, asks for 2400 px, reads the credit, defaults to NASA", () => {
    const figs = newsFigures(newsArticle.html);
    expect(figs.map((f) => f.url)).toEqual([MW, "https://assets.science.nasa.gov/dynamicimage/assets/science/missions/rst/partner.jpg?w=2400", TEAM]);
    expect(figs[0]).toMatchObject({ caption: "The center of the Milky Way. Credit: NASA, STScI, Caltech/IPAC", credit: "NASA, STScI, Caltech/IPAC" });
    expect(figs[2]).toMatchObject({ caption: "", credit: "NASA" });
  });
});

describe("newsText", () => {
  it("is the article text without figures, captions and scripts", () => {
    const t = newsText(newsArticle.html);
    expect(t).toContain("300 million stars");
    expect(t).toContain("No other telescope");
    expect(t).not.toContain("Credit:");
    expect(t).not.toContain("var x");
  });
});

describe("findSource for a news topic", () => {
  const newsTopic = topic({ category: "stars_galaxies", titleTr: "Samanyolu'nun kalbi", newsUrl: newsArticle.link });
  const imgs: Record<string, Buffer> = { [MW]: bigJpeg, [TEAM]: Buffer.from("team") };
  const sizes = (b: Buffer) => (b === bigJpeg ? { width: 2000, height: 1500 } : { width: 900, height: 640 });
  const newsNasa = () => fakeNasa({ download: vi.fn(async (u: string) => imgs[u] ?? smallJpeg) });

  it("uses the article text, its first big enough NASA picture as cover, and the rest as extra pictures", async () => {
    const nasa = newsNasa();
    const s = await findSource(newsTopic, { nasa, apod: null, sizeOf: sizes, news: [newsArticle] });
    expect(s).not.toBeNull();
    expect(s!.sourceUrl).toBe(newsArticle.link);
    expect(s!.text).toContain("300 million stars");
    expect(s!.image).toBe(bigJpeg);
    expect(s!.credit).toBe("NASA, STScI, Caltech/IPAC");
    expect(s!.extraPictures!.map((p) => [p.id, p.url, p.credit])).toEqual([["NEWS-2", TEAM, "NASA"]]);
    expect(nasa.search).not.toHaveBeenCalled();
    expect(nasa.download).not.toHaveBeenCalledWith(expect.stringContaining("partner.jpg")); // CC BY caption: never downloaded
  });

  it("returns null when no article picture reaches 720 px", async () => {
    const nasa = fakeNasa({ download: vi.fn(async () => Buffer.from("team")) });
    expect(await findSource(newsTopic, { nasa, apod: null, sizeOf: sizes, news: [newsArticle] })).toBeNull();
  });

  it("returns null for an excluded article, an unknown link, or too little text", async () => {
    expect(await findSource(newsTopic, { nasa: newsNasa(), apod: null, sizeOf: sizes, news: [newsArticle], excludeUrls: [newsArticle.link] })).toBeNull();
    expect(await findSource(newsTopic, { nasa: newsNasa(), apod: null, sizeOf: sizes, news: [] })).toBeNull();
    const short = { ...newsArticle, html: `<p>Short.</p><figure><img src="${MW}"/></figure>` };
    expect(await findSource(newsTopic, { nasa: newsNasa(), apod: null, sizeOf: sizes, news: [short] })).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/sources.test.ts`
Expected: FAIL. `newsFigures`/`newsText` are not exported, and `findSource` ignores `newsUrl`.

- [ ] **Step 3: Add the types**

Append to `src/types.ts`:

```ts
/** A usable picture from a news article (NASA-hosted, no third-party rights, already downloaded). */
export interface NewsPicture {
  id: string; // NEWS-1, NEWS-2, … in article order
  title: string; // the article title
  description: string; // the figure caption ("" when none)
  credit: string;
  url: string;
  image: Buffer;
}
```

In `SourceMaterial`, after `image: Buffer;`:

```ts
  /** News topics only: the article's other usable pictures, offered first for the info slides. */
  extraPictures?: NewsPicture[];
```

- [ ] **Step 4: Implement it in `src/sources.ts`**

Change the type import to the following:

```ts
import type { NewsItem, NewsPicture, SourceMaterial, TopicChoice } from "./types.js";
```

Below `const MIN_SHORT_EDGE = 720;`, add:

```ts
/** The slide strip is smaller than the cover, so slide pictures may be smaller too. */
export const SLIDE_MIN_SHORT_EDGE = 600;
/** Pictures taken from one article; more would only slow the day down. */
const MAX_NEWS_PICTURES = 6;
/** Only NASA's own servers: their images are NASA's, so a missing credit line can safely default to "NASA". */
const NASA_IMAGE_HOST = /^https:\/\/(assets\.science\.nasa\.gov|images-assets\.nasa\.gov|www\.nasa\.gov\/wp-content)\//;
```

Add these functions after `cleanCredit`:

```ts
/** NASA-hosted pictures of an article, in order, with caption and credit ("NASA" when the caption has none). */
export function newsFigures(html: string): { url: string; caption: string; credit: string }[] {
  const out: { url: string; caption: string; credit: string }[] = [];
  const seen = new Set<string>();
  for (const fig of html.match(/<figure\b[\s\S]*?<\/figure>/gi) ?? []) {
    const src = fig.match(/<img\b[^>]*\bsrc="([^"]+)"/i)?.[1];
    if (!src) continue;
    const raw = decodeEntities(src);
    if (!NASA_IMAGE_HOST.test(raw)) continue;
    const url = raw.includes("/dynamicimage/") ? `${raw.split("?")[0]}?w=2400` : raw;
    if (seen.has(url)) continue;
    seen.add(url);
    const caption = stripHtml(fig.match(/<figcaption\b[\s\S]*?<\/figcaption>/i)?.[0] ?? "");
    const credit = caption.match(/\bCredit:\s*(.+)$/i)?.[1];
    out.push({ url, caption, credit: credit ? cleanCredit(credit) : "NASA" });
  }
  return out;
}

/** The article's own words: figures (with their captions), embeds, scripts and styles removed. */
export function newsText(html: string): string {
  return stripHtml(html.replace(/<(figure|script|style|iframe)\b[\s\S]*?<\/\1>/gi, " "));
}

async function newsSource(
  url: string,
  deps: { news: NewsItem[]; nasa: NasaClient; sizeOf: SizeOf; excluded: Set<string> },
): Promise<SourceMaterial | null> {
  if (deps.excluded.has(url)) return null;
  const item = deps.news.find((n) => n.link === url);
  if (!item) {
    console.warn(`News ${url} is not in today's list`);
    return null;
  }
  const text = newsText(item.html);
  if (text.length < MIN_TEXT) {
    console.warn(`News ${url}: article text too short`);
    return null;
  }
  const pictures: NewsPicture[] = [];
  for (const f of newsFigures(item.html)) {
    if (pictures.length >= MAX_NEWS_PICTURES) break;
    if (hasThirdPartyRights(f.caption)) {
      console.warn(`News picture ${f.url}: licensed or copyrighted by a third party; skipping`);
      continue;
    }
    let image: Buffer;
    try {
      image = await deps.nasa.download(f.url);
    } catch (err) {
      console.warn(`News picture ${f.url}: download failed (${(err as Error).message})`);
      continue;
    }
    if (!bigEnough(image, deps.sizeOf, SLIDE_MIN_SHORT_EDGE)) continue;
    pictures.push({ id: `NEWS-${pictures.length + 1}`, title: item.title, description: f.caption, credit: f.credit, url: f.url, image });
  }
  const coverAt = pictures.findIndex((p) => bigEnough(p.image, deps.sizeOf));
  if (coverAt < 0) {
    console.warn(`News ${url}: no NASA picture of ${MIN_SHORT_EDGE}px+; trying another topic`);
    return null;
  }
  const [cover] = pictures.splice(coverAt, 1);
  return { text, sourceUrl: item.link, credit: cover.credit, image: cover.image, extraPictures: pictures };
}
```

In `findSource`, add `news?: NewsItem[]` to the `deps` parameter type. Then add the news branch right after `const sizeOf = …` and before `if (topic.useApod)`:

```ts
  if (topic.newsUrl) return newsSource(topic.newsUrl, { news: deps.news ?? [], nasa: deps.nasa, sizeOf, excluded });
```

Note the id numbering in the first test. The partner figure is skipped before numbering, so MW is `NEWS-1` (the cover) and TEAM is `NEWS-2`.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/sources.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/types.ts src/sources.ts tests/sources.test.ts
git commit -m "feat: build the source from a NASA news article's text and pictures

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Article pictures first for the info slides

**Files:**
- Modify: `src/sources.ts` (`PictureCandidate`)
- Modify: `src/pictures.ts`
- Test: `tests/pictures.test.ts`

**Interfaces:**
- Consumes: `SourceMaterial.extraPictures` and `SLIDE_MIN_SHORT_EDGE` (Task 3)
- Produces: `PictureCandidate.image?: Buffer`. When it is set, the picture is used without a download. `chooseSlidePictures` offers every extra picture to every slide, ahead of search results.

- [ ] **Step 1: Write the failing test**

Append to `tests/pictures.test.ts`:

```ts
describe("news article pictures", () => {
  it("offers the article's pictures to every slide before search results, and uses them without downloading", async () => {
    const team = Buffer.from("team");
    const newsSource = {
      ...source, sourceUrl: "https://science.nasa.gov/roman/mw/",
      extraPictures: [{ id: "NEWS-2", title: "Roman news", description: "The Roman team. Credit: NASA", credit: "NASA", url: "https://www.nasa.gov/wp-content/uploads/team.jpg", image: team }],
    };
    const n = nasa({ "family portrait": [item("A")] });
    const ask = asker([{ slide: 1, picks: ["NEWS-2"], reason: "ekip" }]);
    const { pictures } = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf: () => ({ width: 900, height: 640 }), content, source: newsSource });
    const user = choiceCall(ask).user as string;
    expect(user.indexOf("candidate NEWS-2")).toBeLessThan(user.indexOf("candidate A"));
    expect(user.match(/candidate NEWS-2:/g)).toHaveLength(3);
    expect(pictures[0].picture).toEqual({ kind: "own", image: team, credit: "NASA" });
    expect(pictures[0].meta).toMatchObject({ pick: "NEWS-2", sourceUrl: "https://www.nasa.gov/wp-content/uploads/team.jpg", credit: "NASA" });
    expect(n.assetUrls).not.toHaveBeenCalledWith("NEWS-2");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/pictures.test.ts`
Expected: FAIL. `candidate NEWS-2` does not appear in the prompt.

- [ ] **Step 3: Implement it**

In `src/sources.ts`, add the following to `PictureCandidate` after `manifestUrl: string;`:

```ts
  /** Already downloaded (a news article picture): used as is, no manifest lookup. */
  image?: Buffer;
```

In `src/pictures.ts`:
- Delete the local `const SLIDE_MIN_SHORT_EDGE = 600;` along with its comment.
- Import it instead: `import { downloadPicture, searchPictures, SLIDE_MIN_SHORT_EDGE, type PictureCandidate, type SizeOf } from "./sources.js";`

Replace `for (const q of searched) perSlide.push(await search(q));` with the following:

```ts
  // A news article's own pictures show exactly what the story is about: offer them to every slide, first.
  const extras: PictureCandidate[] = (args.source.extraPictures ?? []).map((p) => ({
    id: p.id, title: p.title, description: p.description || p.title, credit: p.credit, sourceUrl: p.url, manifestUrl: "", image: p.image,
  }));
  for (const q of searched) perSlide.push([...extras, ...(await search(q, extras))]);
```

In `next()`, replace this line:

```ts
      const image = await downloadPicture(cand.id, cand.manifestUrl, args.nasa, args.sizeOf, SLIDE_MIN_SHORT_EDGE);
```

with:

```ts
      const image = cand.image ?? await downloadPicture(cand.id, cand.manifestUrl, args.nasa, args.sizeOf, SLIDE_MIN_SHORT_EDGE);
```

(`search(q, extras)` puts the extras' URLs into `seen`, so a library result can never repeat one.)

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/pictures.test.ts`
Expected: PASS. The old tests still pass, because without `extraPictures` the candidate lists are unchanged.

- [ ] **Step 5: Commit**

```bash
git add src/sources.ts src/pictures.ts tests/pictures.test.ts
git commit -m "feat: offer a news article's own pictures first for the info slides

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Pipeline and main wiring

**Files:**
- Modify: `src/pipeline.ts` (`PipelineDeps`, `runDailyPipeline` topic loop)
- Modify: `src/main.ts`
- Test: `tests/pipeline.test.ts`

**Interfaces:**
- Consumes: `fetchNews` (Task 1), `pickTopic({…, news})` (Task 2) and `findSource(…, {…, news})` (Task 3)
- Produces: `PipelineDeps.news: () => Promise<NewsItem[]>`, called once per run. A news item that has been tried is not offered again that day.

- [ ] **Step 1: Write the failing tests**

In `tests/pipeline.test.ts`, inside the object that the `deps()` helper returns, add this before `...over`:

```ts
    news: vi.fn(async () => []),
```

Then append:

```ts
describe("runDailyPipeline recent news", () => {
  const article = {
    title: "NASA’s Roman Reveals Milky Way Heart", link: "https://science.nasa.gov/roman/mw/",
    published: new Date("2026-11-20T15:00:00Z"), categories: ["Astrophysics"], summary: "300 million stars.",
    html: `<p>${"Roman stitched 28 fields of view into a mosaic of 300 million stars. ".repeat(5)}</p>
<figure><img src="https://assets.science.nasa.gov/dynamicimage/assets/science/rst/mw.jpg?w=1024"/><figcaption>Credit: NASA, STScI</figcaption></figure>`,
  };
  const newsTopic = { category: "stars_galaxies", titleTr: "Samanyolu'nun kalbi", searchQueryEn: "milky way", useApod: false, newsUrl: article.link };

  it("makes the day's post from a chosen news article", async () => {
    const d = await deps({ news: vi.fn(async () => [article]) } as any);
    const base = d.askJson as any;
    d.askJson = vi.fn(async (a: any) => (Object.keys(a.schema.shape).includes("searchQueryEn") ? newsTopic : base(a))) as any;
    await runDailyPipeline(d);
    const saved = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(saved.topic.newsUrl).toBe(article.link);
    expect(saved.source.sourceUrl).toBe(article.link);
    expect(saved.source.credit).toBe("NASA, STScI");
    expect(d.nasa.download).toHaveBeenCalledWith("https://assets.science.nasa.gov/dynamicimage/assets/science/rst/mw.jpg?w=2400");
    const topicCall = (d.askJson as any).mock.calls.map((c: any) => c[0]).find((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn"));
    expect(topicCall.user).toContain("link: https://science.nasa.gov/roman/mw/");
  });

  it("does not offer a news item again after it failed, and falls back to a timeless topic", async () => {
    const d = await deps({ news: vi.fn(async () => [article]), sizeOf: (b: Buffer) => (b.toString() === "img" ? { width: 2000, height: 2000 } : { width: 100, height: 100 }) } as any);
    d.nasa.download = vi.fn(async (u: string) => (u.includes("mw.jpg") ? Buffer.from("tiny") : Buffer.from("img"))) as any;
    const base = d.askJson as any;
    let topicCalls = 0;
    d.askJson = vi.fn(async (a: any) => {
      if (!Object.keys(a.schema.shape).includes("searchQueryEn")) return base(a);
      topicCalls++;
      return topicCalls === 1 ? newsTopic : { category: "solar_system", titleTr: "Satürn", searchQueryEn: "saturn", useApod: false, newsUrl: null };
    }) as any;
    await runDailyPipeline(d);
    const calls = (d.askJson as any).mock.calls.map((c: any) => c[0]).filter((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn"));
    expect(calls[1].user).toContain("No recent NASA news today");
    const saved = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(saved.topic.titleTr).toBe("Satürn");
  });
});
```

`readFile` is already imported in this file, from `node:fs/promises`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/pipeline.test.ts`
Expected: FAIL. The news is never passed to the topic picker, and `saved.topic.newsUrl` is undefined.

- [ ] **Step 3: Implement it in `src/pipeline.ts`**

Change the types import to the following:

```ts
import { CATEGORY_LABEL_TR, type CarouselContent, type NewsItem, type SourceMaterial, type TopicChoice } from "./types.js";
```

Add this to `PipelineDeps`, after `nasa: NasaClient;`:

```ts
  /** Recent nasa.gov news; an empty list (also on feed errors) means a timeless topic. */
  news: () => Promise<NewsItem[]>;
```

In `runDailyPipeline`, right after the `let imageApod = …` line, add:

```ts
  const news = await d.news();
  const triedNews: string[] = []; // a news item whose post failed is not offered again today
```

In the `pickTopic` call, add:

```ts
        news: news.filter((n) => !triedNews.includes(n.link)),
```

In the `TopicRuleError` catch block, after `tried.push(err.topic.titleTr);`, add:

```ts
      if (err.topic.newsUrl) triedNews.push(err.topic.newsUrl);
```

After the existing `tried.push(pick.titleTr);` (the one after the try/catch), add:

```ts
    if (pick.newsUrl) triedNews.push(pick.newsUrl);
```

In the `findSource` call, add `news` to the deps object:

```ts
      const source = await findSource(pick, { nasa: d.nasa, apod: imageApod, sizeOf: d.sizeOf, excludeUrls: rejectedUrls, news });
```

- [ ] **Step 4: Wire `src/main.ts`**

Add the import:

```ts
import { fetchNews } from "./news.js";
```

In the `deps` object, after `nasa: …,`, add:

```ts
  news: () => fetchNews({ now: new Date() }),
```

- [ ] **Step 5: Run the full suite and typecheck**

Run: `npx vitest run && npm run typecheck`
Expected:
- All tests PASS.
- No type errors. `redo.test.ts` builds its own deps; if typecheck complains that `news` is missing there, add `news: vi.fn(async () => [])` to that test's deps object.

- [ ] **Step 6: Commit**

```bash
git add src/pipeline.ts src/main.ts tests/pipeline.test.ts
git commit -m "feat: pick the day's topic from recent NASA news when a strong story exists

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Live dry run

**Files:** none. This task is verification only.

- [ ] **Step 1: Push and run a dry run on GitHub Actions**

```bash
git push
gh workflow run daily-post -R mcozcn/finducosmos -f dry_run=true
```

- [ ] **Step 2: Inspect the result**

Wait for the run to finish:

```bash
gh run list -R mcozcn/finducosmos -w daily-post -L 1
gh run view <id> -R mcozcn/finducosmos --log | grep -iE "news|topic|warn"
```

Then download the `carousel-<run id>` artifact and check:
- `content.json` → `topic.newsUrl`. A link means a news day; `null` means no strong news.
- On a news day, `source.sourceUrl` is the article and the cards show the article's pictures.
- Every slide picture fits its text.

Report what the run chose and why. Do not publish anything.
