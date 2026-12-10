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
