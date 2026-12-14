import { describe, it, expect, vi } from "vitest";
import { pickTopic, TopicRuleError } from "../src/topic.js";
import type { AskJson } from "../src/claude.js";
import type { NewsItem } from "../src/types.js";

const fakeAsk = (result: unknown) => vi.fn(async () => result) as unknown as AskJson & ReturnType<typeof vi.fn>;

describe("pickTopic", () => {
  it("returns the model's choice when it respects the rules", async () => {
    const ask = fakeAsk({ category: "black_holes", title: "Olay ufku", searchQueryEn: "black hole event horizon", useApod: false });
    const t = await pickTopic({ askJson: ask, recent: ["Satürn"], last: "solar_system", apodTitle: null });
    expect(t.category).toBe("black_holes");
  });

  it("puts recent titles, last category and APOD title into the prompt", async () => {
    const ask = fakeAsk({ category: "apod", title: "Orion", searchQueryEn: "orion nebula", useApod: true });
    await pickTopic({ askJson: ask, recent: ["Satürn", "Mars"], last: "scale", apodTitle: "The Orion Nebula" });
    const { user } = (ask as any).mock.calls[0][0];
    expect(user).toContain("Satürn");
    expect(user).toContain("Mars");
    expect(user).toContain("scale");
    expect(user).toContain("The Orion Nebula");
  });

  it("rejects a repeated category", async () => {
    const ask = fakeAsk({ category: "scale", title: "x", searchQueryEn: "x", useApod: false });
    await expect(pickTopic({ askJson: ask, recent: [], last: "scale", apodTitle: null })).rejects.toThrow("same category");
  });

  it("rejects a repeated title (case-insensitive)", async () => {
    const ask = fakeAsk({ category: "scale", title: "satürn", searchQueryEn: "x", useApod: false });
    await expect(pickTopic({ askJson: ask, recent: ["Satürn"], last: null, apodTitle: null })).rejects.toThrow("repeats");
  });

  it("compares English titles case-insensitively, against old Turkish history titles too", async () => {
    const ask = fakeAsk({ category: "scale", title: "Pale Blue Dot", searchQueryEn: "x", useApod: false });
    await expect(pickTopic({ askJson: ask, recent: ["Soluk Mavi Nokta", "pale blue dot"], last: null, apodTitle: null })).rejects.toThrow("repeats");
    const { user, system } = (ask as any).mock.calls[0][0];
    expect(user).toContain("- Soluk Mavi Nokta");
    expect(system).toContain("English-language Instagram page about space and astronomy");
    expect(system).toContain("Write title in natural English.");
    expect(system).toContain("may contain Turkish titles");
    expect(system).toContain("in any language, counts as a repeat");
  });

  it("rejects useApod when there is no image APOD today", async () => {
    const ask = fakeAsk({ category: "apod", title: "x", searchQueryEn: "x", useApod: true });
    await expect(pickTopic({ askJson: ask, recent: [], last: null, apodTitle: null })).rejects.toThrow("APOD");
  });
});

const newsItem = (o: Partial<NewsItem> = {}): NewsItem => ({
  title: "NASA’s Roman Reveals Milky Way Heart", link: "https://science.nasa.gov/roman/mw/",
  published: new Date("2026-11-20T15:00:00Z"), categories: ["Astrophysics"],
  summary: "300 million stars in one mosaic.", html: "<p>x</p>", ...o,
});

describe("pickTopic with recent news", () => {
  it("lists the news with date, categories, summary and link, and explains when to pick one", async () => {
    const ask = fakeAsk({ category: "stars_galaxies", title: "Samanyolu'nun kalbi", searchQueryEn: "milky way center", useApod: false, newsUrl: null });
    await pickTopic({ askJson: ask, recent: [], last: null, apodTitle: null, news: [newsItem()] });
    const { user, system } = (ask as any).mock.calls[0][0];
    expect(user).toContain("1. [2026-11-20] NASA’s Roman Reveals Milky Way Heart (Astrophysics)");
    expect(user).toContain("300 million stars in one mosaic.");
    expect(user).toContain("link: https://science.nasa.gov/roman/mw/");
    expect(system).toContain("newsUrl");
    expect(system).toContain("contracts");
  });

  it("returns a news topic whose newsUrl is one of the listed links", async () => {
    const ask = fakeAsk({ category: "stars_galaxies", title: "Samanyolu'nun kalbi", searchQueryEn: "milky way center", useApod: false, newsUrl: "https://science.nasa.gov/roman/mw/" });
    const t = await pickTopic({ askJson: ask, recent: [], last: null, apodTitle: null, news: [newsItem()] });
    expect(t.newsUrl).toBe("https://science.nasa.gov/roman/mw/");
  });

  it("rejects a newsUrl that is not in the list", async () => {
    const ask = fakeAsk({ category: "stars_galaxies", title: "x", searchQueryEn: "x", useApod: false, newsUrl: "https://made.up/" });
    await expect(pickTopic({ askJson: ask, recent: [], last: null, apodTitle: null, news: [newsItem()] })).rejects.toThrow("not in the news list");
  });

  it("rejects a choice that wants both APOD and a news story", async () => {
    const ask = fakeAsk({ category: "apod", title: "İkisi birden", searchQueryEn: "x", useApod: true, newsUrl: "https://science.nasa.gov/roman/mw/" });
    const err = await pickTopic({ askJson: ask, recent: [], last: null, apodTitle: "A Galaxy", news: [newsItem()] }).catch((e) => e);
    expect(err).toBeInstanceOf(TopicRuleError);
    expect(err.message).toContain("both APOD and a news story");
  });

  it("treats an empty newsUrl as a timeless topic and says so when there is no news", async () => {
    const ask = fakeAsk({ category: "scale", title: "Ölçek", searchQueryEn: "scale", useApod: false, newsUrl: "" });
    const t = await pickTopic({ askJson: ask, recent: [], last: null, apodTitle: null, news: [] });
    expect(t.newsUrl).toBeNull();
    expect((ask as any).mock.calls[0][0].user).toContain("No recent NASA news today; newsUrl must be null.");
  });
});
