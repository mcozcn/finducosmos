import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { cleanCredit, findSource, hasThirdPartyRights, imageCandidates, newsFigures, newsText, stripHtml } from "../src/sources.js";
import { parseFeed } from "../src/news.js";
import { createNasaClient, type Apod, type NasaClient } from "../src/nasa.js";
import type { TopicChoice } from "../src/types.js";

const apod = JSON.parse(readFileSync("tests/fixtures/apod.json", "utf8")) as Apod;
const searchJson = JSON.parse(readFileSync("tests/fixtures/search.json", "utf8"));

// Minimal valid JPEG headers of a given size are awkward to hand-build, so fake image bytes via imageSize injection:
const bigJpeg = Buffer.from("big");
const smallJpeg = Buffer.from("small");
const sizeOf = (b: Buffer) => (b === bigJpeg ? { width: 2000, height: 1500 } : { width: 800, height: 600 });

function fakeNasa(over: Partial<NasaClient> = {}): NasaClient {
  return {
    apod: vi.fn(async () => apod),
    search: vi.fn(async () => createNasaClient("k", async () => new Response(JSON.stringify(searchJson))).search("x")),
    assetUrls: vi.fn(async () => ["https://x/a~orig.jpg", "https://x/a~large.jpg", "https://x/a~thumb.jpg"]),
    download: vi.fn(async () => bigJpeg),
    ...over,
  } as NasaClient;
}

const topic = (o: Partial<TopicChoice> = {}): TopicChoice =>
  ({ category: "solar_system", titleTr: "Satürn", searchQueryEn: "saturn rings", useApod: false, ...o });

beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe("stripHtml", () => {
  it("removes tags and collapses whitespace", () => {
    expect(stripHtml("<p>Hello <b>world</b></p>\n\n x")).toBe("Hello world x");
  });

  it("decodes named and numeric HTML entities, leaving unknown ones", () => {
    expect(stripHtml("Rock &amp; ice&#39;s &quot;rings&quot;&nbsp;&#x2013; &#8212; &copy;")).toBe(`Rock & ice's "rings" – — &copy;`);
  });

  it("keeps an escaped tag as text instead of stripping it", () => {
    expect(stripHtml("a &lt;b&gt; c")).toBe("a <b> c");
  });
});

describe("imageCandidates", () => {
  it("tries ~large before ~orig, case-insensitively, and ignores other sizes", () => {
    expect(imageCandidates(["https://x/a~thumb.jpg", "https://x/a~ORIG.JPG", "https://x/a~large.jpeg", "https://x/a~orig.tif"]))
      .toEqual(["https://x/a~large.jpeg", "https://x/a~ORIG.JPG"]);
  });
});

describe("findSource", () => {
  it("uses APOD when the topic says so", async () => {
    const nasa = fakeNasa();
    const s = await findSource(topic({ useApod: true, category: "apod" }), { nasa, apod, sizeOf });
    expect(s?.text).toContain("stellar nursery");
    expect(s?.credit).toBe("© Jane Astro");
    expect(s?.sourceUrl).toBe("https://apod.nasa.gov/apod/ap261120.html");
    expect(nasa.download).toHaveBeenCalledWith(apod.hdurl);
  });

  it("skips results whose description is under 200 chars and takes ~large when it is big enough", async () => {
    const nasa = fakeNasa();
    const s = await findSource(topic(), { nasa, apod: null, sizeOf });
    expect(s?.text.startsWith("Saturn's rings are made")).toBe(true);
    expect(s?.credit).toBe("NASA/JPL-Caltech/Space Science Institute");
    expect(s?.sourceUrl).toBe("https://images.nasa.gov/details/PIA21046");
    expect(nasa.download).toHaveBeenCalledTimes(1);
    expect(nasa.download).toHaveBeenCalledWith("https://x/a~large.jpg");
    expect(s?.image).toBe(bigJpeg);
  });

  it("falls back to ~orig when ~large is too small", async () => {
    const download = vi.fn(async (u: string) => (u.includes("~large") ? smallJpeg : bigJpeg));
    const nasa = fakeNasa({ download });
    const s = await findSource(topic(), { nasa, apod: null, sizeOf });
    expect(download.mock.calls.map((c) => c[0])).toEqual(["https://x/a~large.jpg", "https://x/a~orig.jpg"]);
    expect(s?.image).toBe(bigJpeg);
  });

  it("warns about each skipped candidate", async () => {
    const nasa = fakeNasa({ download: vi.fn(async () => smallJpeg) });
    await findSource(topic(), { nasa, apod: null, sizeOf });
    const warned = (console.warn as any).mock.calls.map((c: any) => String(c[0])).join("\n");
    expect(warned).toContain("PIA21046");
    expect(warned).toContain("trying another topic");
  });

  it("returns null when every image is too small, so the pipeline picks another topic", async () => {
    const nasa = fakeNasa({ download: vi.fn(async () => smallJpeg) });
    expect(await findSource(topic(), { nasa, apod: null, sizeOf })).toBeNull();
  });

  it("accepts an image with a 720px short edge", async () => {
    const nasa = fakeNasa();
    const s = await findSource(topic(), { nasa, apod: null, sizeOf: () => ({ width: 1280, height: 720 }) });
    expect(s?.image).toBe(bigJpeg);
  });

  it("returns null when no result has enough text", async () => {
    const nasa = fakeNasa({ search: vi.fn(async () => []) });
    expect(await findSource(topic(), { nasa, apod: null, sizeOf })).toBeNull();
  });
});

describe("findSource resilience", () => {
  const longDesc = "Saturn's rings are made mostly of water ice particles. ".repeat(5);
  const item = (id: string) => ({
    nasaId: id, title: id, description: longDesc, center: "JPL",
    credit: `credit ${id}`, assetManifestUrl: `https://x/${id}.json`,
  });
  const twoItems = vi.fn(async () => [item("A"), item("B")]);
  const assets = vi.fn(async (m: string) => [m.includes("/A.") ? "https://x/A~orig.jpg" : "https://x/B~orig.jpg"]);

  it("moves on to the next candidate when one download throws", async () => {
    const download = vi.fn(async (u: string) => {
      if (u.includes("A~")) throw new Error("HTTP 404");
      return bigJpeg;
    });
    const nasa = fakeNasa({ search: twoItems, assetUrls: assets, download });
    const s = await findSource(topic(), { nasa, apod: null, sizeOf });
    expect(s?.sourceUrl).toBe("https://images.nasa.gov/details/B");
    expect(s?.image).toBe(bigJpeg);
  });

  it("returns null when every download throws", async () => {
    const download = vi.fn(async () => { throw new Error("truncated body"); });
    const nasa = fakeNasa({ search: twoItems, assetUrls: assets, download });
    expect(await findSource(topic(), { nasa, apod: null, sizeOf })).toBeNull();
  });

  it("treats a sizeOf that throws as not big enough and moves on", async () => {
    const throwingSize = (b: Buffer) => {
      if (b === smallJpeg) throw new Error("unrecognised image");
      return sizeOf(b);
    };
    const download = vi.fn(async (u: string) => (u.includes("A~") ? smallJpeg : bigJpeg));
    const nasa = fakeNasa({ search: twoItems, assetUrls: assets, download });
    const s = await findSource(topic(), { nasa, apod: null, sizeOf: throwingSize });
    expect(s?.sourceUrl).toBe("https://images.nasa.gov/details/B");
    expect(s?.image).toBe(bigJpeg);
  });

  it("drops APOD (returns null) when its download throws", async () => {
    const nasa = fakeNasa({ download: vi.fn(async () => { throw new Error("HTTP 500"); }) });
    expect(await findSource(topic({ useApod: true, category: "apod" }), { nasa, apod, sizeOf })).toBeNull();
  });

  it("drops APOD (returns null) instead of falling back to AI when its image is small", async () => {
    const nasa = fakeNasa({ download: vi.fn(async () => smallJpeg) });
    expect(await findSource(topic({ useApod: true, category: "apod" }), { nasa, apod, sizeOf })).toBeNull();
    expect(nasa.search).not.toHaveBeenCalled();
  });

  it("returns null for an APOD topic when today's APOD is a video", async () => {
    const nasa = fakeNasa();
    const videoApod = { ...apod, media_type: "video" };
    expect(await findSource(topic({ useApod: true, category: "apod" }), { nasa, apod: videoApod, sizeOf })).toBeNull();
    expect(nasa.download).not.toHaveBeenCalled();
  });
});

describe("third-party rights", () => {
  it("flags CC BY, copyright and (c) notices but not plain NASA credits", () => {
    expect(hasThirdPartyRights("Enhanced image by Roman Tkachenko (CC-BY) based on images courtesy of NASA/JPL-Caltech")).toBe(true);
    expect(hasThirdPartyRights("Image processing: Kevin Gill, CC BY 2.0")).toBe(true);
    expect(hasThirdPartyRights("Licensed under Creative Commons")).toBe(true);
    expect(hasThirdPartyRights("Photo © Jane Doe")).toBe(true);
    expect(hasThirdPartyRights("Copyright: ESA")).toBe(true);
    expect(hasThirdPartyRights("(c) 2016 Someone")).toBe(true);
    expect(hasThirdPartyRights("Image credit: NASA/JPL-Caltech/SwRI/MSSS. The spacecraft (Juno) was 3,000 miles away.")).toBe(false);
  });

  it("skips a CC BY candidate and uses the next public-domain one", async () => {
    const longDesc = "Saturn's rings are made mostly of water ice particles. ".repeat(5);
    const items = [
      { nasaId: "CC", title: "cc", description: longDesc + " Enhanced image by Roman Tkachenko (CC-BY).", center: "JPL", assetManifestUrl: "https://x/CC.json" },
      { nasaId: "PD", title: "pd", description: longDesc, center: "JPL", assetManifestUrl: "https://x/PD.json" },
    ];
    const nasa = fakeNasa({ search: vi.fn(async () => items), assetUrls: vi.fn(async (m: string) => [m.replace(".json", "~large.jpg")]) });
    const s = await findSource(topic(), { nasa, apod: null, sizeOf });
    expect(s?.sourceUrl).toBe("https://images.nasa.gov/details/PD");
    expect(nasa.assetUrls).not.toHaveBeenCalledWith("https://x/CC.json");
  });
});

describe("one item per post", () => {
  const desc = "Saturn's rings are made mostly of water ice particles. ".repeat(5);
  const item = (id: string) => ({ nasaId: id, title: id, description: desc, center: "JPL", assetManifestUrl: `https://x/${id}.json` });

  it("takes text and picture from the same result and stops there", async () => {
    const nasa = fakeNasa({ search: vi.fn(async () => [item("A"), item("B")]), assetUrls: vi.fn(async (m: string) => [m.replace(".json", "~large.jpg")]) });
    const s = await findSource(topic(), { nasa, apod: null, sizeOf });
    expect(s?.sourceUrl).toBe("https://images.nasa.gov/details/A");
    expect(nasa.assetUrls).toHaveBeenCalledTimes(1);
  });

  it("cleans HTML line breaks out of credits", () => {
    expect(cleanCredit("IRAC Image: NASA/JPL-Caltech<br />Visible Light Image: NASA/DSS")).toBe("IRAC Image: NASA/JPL-Caltech · Visible Light Image: NASA/DSS");
    expect(cleanCredit("<br>NASA/JPL<br/>")).toBe("NASA/JPL");
    expect(cleanCredit("NASA/JPL-Caltech/Space Science Institute")).toBe("NASA/JPL-Caltech/Space Science Institute");
    expect(cleanCredit("NASA/JPL-Caltech/STScI/ Institut dAstrophysique Spatiale")).toBe("NASA/JPL-Caltech/STScI/Institut d'Astrophysique Spatiale");
    expect(cleanCredit("NASA/ESA/Hubble Heritage")).toBe("NASA/ESA/Hubble Heritage");
  });

  it("uses the cleaned credit for the source", async () => {
    const it = { ...item("A"), credit: "NASA/ESA<br />STScI" };
    const nasa = fakeNasa({ search: vi.fn(async () => [it]), assetUrls: vi.fn(async () => ["https://x/A~large.jpg"]) });
    expect((await findSource(topic(), { nasa, apod: null, sizeOf }))?.credit).toBe("NASA/ESA · STScI");
  });
});

describe("excludeUrls", () => {
  it("skips an item already rejected for this topic", async () => {
    const desc = "Saturn's rings are made mostly of water ice particles. ".repeat(5);
    const items = ["A", "B"].map((id) => ({ nasaId: id, title: id, description: desc, center: "JPL", assetManifestUrl: `https://x/${id}.json` }));
    const nasa = fakeNasa({ search: vi.fn(async () => items), assetUrls: vi.fn(async (m: string) => [m.replace(".json", "~large.jpg")]) });
    const s = await findSource(topic(), { nasa, apod: null, sizeOf, excludeUrls: ["https://images.nasa.gov/details/A"] });
    expect(s?.sourceUrl).toBe("https://images.nasa.gov/details/B");
  });

  it("drops APOD once its page was rejected", async () => {
    const nasa = fakeNasa();
    expect(await findSource(topic({ useApod: true, category: "apod" }), { nasa, apod, sizeOf, excludeUrls: ["https://apod.nasa.gov/apod/ap261120.html"] })).toBeNull();
  });
});

const [newsArticle] = parseFeed(readFileSync("tests/fixtures/news-feed.xml", "utf8"));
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
