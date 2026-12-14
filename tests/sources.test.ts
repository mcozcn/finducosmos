import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { cleanCredit, findSource, hasThirdPartyRights, imageCandidates, newsFigures, newsText, searchPictures, stripHtml } from "../src/sources.js";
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
  ({ category: "solar_system", title: "Saturn", searchQueryEn: "saturn rings", useApod: false, ...o });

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
    expect(s?.imageUrl).toBe(apod.hdurl);
  });

  it("falls back to the APOD url when there is no hdurl", async () => {
    const nasa = fakeNasa();
    const s = await findSource(topic({ useApod: true, category: "apod" }), { nasa, apod: { ...apod, hdurl: undefined }, sizeOf });
    expect(s?.imageUrl).toBe(apod.url);
    expect(nasa.download).toHaveBeenCalledWith(apod.url);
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
    expect(s?.imageUrl).toBe("https://x/a~large.jpg");
  });

  it("falls back to ~orig when ~large is too small", async () => {
    const download = vi.fn(async (u: string) => (u.includes("~large") ? smallJpeg : bigJpeg));
    const nasa = fakeNasa({ download });
    const s = await findSource(topic(), { nasa, apod: null, sizeOf });
    expect(download.mock.calls.map((c) => c[0])).toEqual(["https://x/a~large.jpg", "https://x/a~orig.jpg"]);
    expect(s?.image).toBe(bigJpeg);
    expect(s?.imageUrl).toBe("https://x/a~orig.jpg"); // the URL that succeeded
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

  it("also reads the credit field, where processed images carry their licence", async () => {
    const longDesc = "Jupiter's Great Red Spot is a storm larger than Earth. ".repeat(5);
    const ccCredit = "Enhanced Image by Gerald Eichstädt and Sean Doran (CC BY-NC-SA) based on images provided Courtesy of NASA/JPL-Caltech/SwRI/MSSS";
    const items = [
      { nasaId: "CC", title: "cc", description: longDesc, credit: ccCredit, center: "JPL", assetManifestUrl: "https://x/CC.json" },
      { nasaId: "PD", title: "pd", description: longDesc, center: "JPL", assetManifestUrl: "https://x/PD.json" },
    ];
    const nasa = fakeNasa({ search: vi.fn(async () => items), assetUrls: vi.fn(async (m: string) => [m.replace(".json", "~large.jpg")]) });
    const s = await findSource(topic(), { nasa, apod: null, sizeOf });
    expect(s?.sourceUrl).toBe("https://images.nasa.gov/details/PD");
    const pics = await searchPictures("jupiter", nasa, 5);
    expect(pics.map((p) => p.id)).toEqual(["PD"]);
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
const CHANDRA = "https://assets.science.nasa.gov/dynamicimage/assets/science/missions/chandra/2026/";
const PAIR = `${CHANDRA}doubleagn.jpg?w=2400`;
const XRAY = `${CHANDRA}doubleagn_xray_infrared.jpg?w=2400`;
const PAIR_CREDIT = "X-ray: NASA/CXC/SAO/D. Schwartz et al.; Infrared: NASA/ESA/STScI/Univ. of Arizona; Illustration: NASA/CXC/SAO/M.Weiss; Image Processing: NASA/CXC/SAO/N. Wolk";
const XRAY_CREDIT = "X-ray: NASA/CXC/SAO/D. Schwartz et al.; Infrared: NASA/ESA/STScI/Univ. of Arizona; Image Processing: NASA/CXC/SAO/N. Wolk";
const IMG = "https://www.nasa.gov/wp-content/uploads/2026/11/";
/** nasa.gov's current markup: the figcaption follows the figure, credits in .hds-credits. */
const hdsFigure = (src: string, credits: string | null, text = "", alt = "") =>
  `<div class="hds-media"><figure class="hds-media-inner"><a href="${src}"><img decoding="async" src="${src}" alt="${alt}"/></a></figure>` +
  `<figcaption class="hds-caption padding-y-2">${text ? `<div class="hds-caption-text p-sm margin-0">${text}</div>` : ""}` +
  `${credits === null ? "" : `<div class="hds-credits">${credits}</div>`}</figcaption></div>`;

describe("newsFigures", () => {
  it("reads credits from .hds-credits of a real nasa.gov article, drops the release date, skips the logo", () => {
    const figs = newsFigures(newsArticle.html);
    // The NASA meatball and the "Explore More" thumbnails of other articles are not pictures of the story.
    expect(figs.map((f) => f.url)).toEqual([PAIR, XRAY]);
    expect(figs.map((f) => f.credit)).toEqual([PAIR_CREDIT, XRAY_CREDIT]);
    expect(figs[0].caption).toBe("");
    expect(figs[0].alt).toMatch(/^The artist’s concept depicts the system called MG B2016\+112/);
    expect(figs[1].alt).toMatch(/^Chandra data \(purple\) along with infrared data/);
  });

  it("takes the caption text and credit of the figcaption after the figure, without a Credit: prefix", () => {
    const html = hdsFigure(`${IMG}a.jpg`, "Credit: NASA/Frank Michaux", "An elevated view of the simulated lunar surface.", "Alt A") +
      hdsFigure(`${IMG}b.jpg`, "NASA/James Blair", "", "Alt B");
    expect(newsFigures(html)).toEqual([
      { url: `${IMG}a.jpg`, caption: "An elevated view of the simulated lunar surface.", alt: "Alt A", credit: "NASA/Frank Michaux" },
      { url: `${IMG}b.jpg`, caption: "", alt: "Alt B", credit: "NASA/James Blair" },
    ]);
  });

  it("does not give a figure the caption of the next figure", () => {
    const html = `<figure><img src="${IMG}a.jpg" alt=""/></figure><p>Text</p>` + hdsFigure(`${IMG}b.jpg`, "NASA/JPL-Caltech");
    expect(newsFigures(html).map((f) => f.credit)).toEqual(["NASA", "NASA/JPL-Caltech"]);
  });

  it("still reads the legacy shape: figcaption inside the figure with a Credit: line", () => {
    const html = `<figure class="wp-block-image"><img src="https://assets.science.nasa.gov/dynamicimage/assets/science/rst/mw.jpg?w=1024&amp;fit=clip" alt=""/>` +
      `<figcaption>The center of the Milky Way. Credit: NASA, STScI, Caltech/IPAC</figcaption></figure>`;
    expect(newsFigures(html)).toEqual([{
      url: "https://assets.science.nasa.gov/dynamicimage/assets/science/rst/mw.jpg?w=2400",
      caption: "The center of the Milky Way. Credit: NASA, STScI, Caltech/IPAC", alt: "", credit: "NASA, STScI, Caltech/IPAC",
    }]);
  });

  it("keeps NASA-hosted images only and skips logos", () => {
    const html = `<figure><img src="https://example.com/x.jpg"/></figure>` +
      hdsFigure("https://assets.science.nasa.gov/dynamicimage/assets/science/esd/eo/images/about/NASA-EO-Logo-mediumBlue2016-stacked-mark.png?w=585", null) +
      hdsFigure("https://www.nasa.gov/wp-content/uploads/2022/02/nasa_meatball_large.jpg?w=2048", "Credit: NASA") +
      hdsFigure(`${IMG}c.jpg`, null);
    expect(newsFigures(html)).toEqual([{ url: `${IMG}c.jpg`, caption: "", alt: "", credit: "NASA" }]);
  });
});

describe("story end", () => {
  it("ignores everything from the author, details or related-articles blocks on; keeps the whole HTML without them", () => {
    const story = `<p>Story.</p>${hdsFigure(`${IMG}a.jpg`, "NASA")}`;
    const related = `<div id="" class="nasa-gb-align-full hds-module wp-block-nasa-blocks-related-articles"><h2>Explore More</h2>` +
      `<figure class="hds-media-background"><img src="${IMG}other.jpg" alt=""/></figure></div>`;
    expect(newsFigures(story + related).map((f) => f.url)).toEqual([`${IMG}a.jpg`]);
    expect(newsText(story + related)).toBe("Story.");
    const details = `<div id="" class="nasa-gb-align-full article_a hds-module wp-block-nasa-blocks-credits-and-details"><h2>Share</h2></div>`;
    expect(newsText(story + details + related)).toBe("Story.");
    expect(newsFigures(`<p>Story.</p><figure><img src="${IMG}other.jpg"/></figure>`).map((f) => f.url)).toEqual([`${IMG}other.jpg`]);
  });
});

describe("story end: Photojournal", () => {
  // A real Photojournal item: no author/credits/related blocks, "Discover More Topics" cards of other images after the Description.
  const html = readFileSync("tests/fixtures/news-photojournal.html", "utf8");

  it("offers only the story's own picture, not the topic-card pictures", () => {
    const urls = newsFigures(html).map((f) => f.url);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((u) => u.includes("PIA26810"))).toBe(true);
    for (const other of ["PIA22567", "PIA25729", "PIA24543", "PIA25691"]) expect(urls.join(" ")).not.toContain(other);
  });

  it("keeps the Description and drops the topic cards from the text", () => {
    const t = newsText(html);
    expect(t).toContain("greatest distance ever driven on another world");
    expect(t).not.toContain("Discover More Topics");
  });
});

describe("newsText", () => {
  it("is the article text without figures, captions, credits and scripts", () => {
    const t = newsText(newsArticle.html);
    expect(t).toContain("570 light-years apart");
    expect(t).toContain("two billion years");
    expect(t).not.toContain("Release Date");
    expect(t).not.toContain("Image Processing");
    expect(t).not.toContain("NASA/CXC/SAO");
    for (const boilerplate of ["About the Author", "Megan Watzke", "Related Terms", "Explore More", "New Album of Baby Star Sounds", "Last Updated"]) {
      expect(t).not.toContain(boilerplate);
    }
    expect(t).toMatch(/separated by just 570 light-years\.$/); // the story ends with its Visual Description
    expect(newsText(`<p>Words.</p><script>var x = 1;</script>${hdsFigure(`${IMG}a.jpg`, "NASA/Luke Delaney", "A caption.")}`)).toBe("Words.");
  });
});

describe("findSource for a news topic", () => {
  const newsTopic = topic({ category: "black_holes", title: "Record black hole pair", newsUrl: newsArticle.link });
  const imgs: Record<string, Buffer> = { [PAIR]: bigJpeg, [XRAY]: Buffer.from("xray") };
  const sizes = (b: Buffer) => (b === bigJpeg ? { width: 2000, height: 1500 } : { width: 900, height: 640 });
  const newsNasa = () => fakeNasa({ download: vi.fn(async (u: string) => imgs[u] ?? smallJpeg) });

  it("uses the article text, its first big enough NASA picture as cover, and the rest as extra pictures", async () => {
    const nasa = newsNasa();
    const s = await findSource(newsTopic, { nasa, apod: null, sizeOf: sizes, news: [newsArticle] });
    expect(s).not.toBeNull();
    expect(s!.sourceUrl).toBe(newsArticle.link);
    expect(s!.text).toContain("570 light-years apart");
    expect(s!.image).toBe(bigJpeg);
    expect(s!.imageUrl).toBe(PAIR);
    expect(s!.credit).toBe(PAIR_CREDIT);
    expect(s!.extraPictures!.map((p) => [p.id, p.url, p.credit])).toEqual([["NEWS-2", XRAY, XRAY_CREDIT]]);
    expect(s!.extraPictures![0].description).toMatch(/^Chandra data \(purple\)/); // no caption text: the alt text
    expect(nasa.search).not.toHaveBeenCalled();
    expect(nasa.download).not.toHaveBeenCalledWith(expect.stringContaining("meatball"));
  });

  it("describes a picture by its caption text when there is one", async () => {
    const article = { ...newsArticle, html: `<p>${"Words. ".repeat(60)}</p>${hdsFigure(PAIR, "NASA", "The pair of black holes.", "Alt text")}` };
    const s = await findSource(newsTopic, { nasa: newsNasa(), apod: null, sizeOf: sizes, news: [article] });
    expect(s!.credit).toBe("NASA");
    const article2 = { ...article, html: article.html + hdsFigure(XRAY, "NASA", "The X-ray view.", "Alt 2") };
    const s2 = await findSource(newsTopic, { nasa: newsNasa(), apod: null, sizeOf: sizes, news: [article2] });
    expect(s2!.extraPictures![0].description).toBe("The X-ray view.");
  });

  it("never downloads a picture whose caption, credit or alt text shows third-party rights", async () => {
    const nasa = newsNasa();
    const article = {
      ...newsArticle,
      html: `<p>${"Words. ".repeat(60)}</p>` +
        hdsFigure(`${IMG}credit.jpg`, "© Jane Doe") +
        hdsFigure(`${IMG}caption.jpg`, "NASA", "Processed by a citizen scientist (CC BY 4.0).") +
        hdsFigure(`${IMG}alt.jpg`, "NASA", "", "Photo copyright 2026 Someone") +
        hdsFigure(PAIR, "NASA/CXC"),
    };
    const s = await findSource(newsTopic, { nasa, apod: null, sizeOf: sizes, news: [article] });
    expect(s!.credit).toBe("NASA/CXC");
    expect((nasa.download as any).mock.calls.map((c: any) => c[0])).toEqual([PAIR]);
  });

  it("returns null when no article picture reaches 720 px", async () => {
    const nasa = fakeNasa({ download: vi.fn(async () => Buffer.from("xray")) });
    expect(await findSource(newsTopic, { nasa, apod: null, sizeOf: sizes, news: [newsArticle] })).toBeNull();
  });

  it("returns null for an excluded article, an unknown link, or too little text", async () => {
    expect(await findSource(newsTopic, { nasa: newsNasa(), apod: null, sizeOf: sizes, news: [newsArticle], excludeUrls: [newsArticle.link] })).toBeNull();
    expect(await findSource(newsTopic, { nasa: newsNasa(), apod: null, sizeOf: sizes, news: [] })).toBeNull();
    const short = { ...newsArticle, html: `<p>Short.</p><figure><img src="${PAIR}"/></figure>` };
    expect(await findSource(newsTopic, { nasa: newsNasa(), apod: null, sizeOf: sizes, news: [short] })).toBeNull();
  });
});
