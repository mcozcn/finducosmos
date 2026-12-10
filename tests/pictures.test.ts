import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { chooseSlidePictures } from "../src/pictures.js";
import type { NasaClient } from "../src/nasa.js";

beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const big = Buffer.from("big");
const mid = Buffer.from("mid"); // 640 px: fine for a slide, too small for a cover
const small = Buffer.from("small");
const sizeOf = (b: Buffer) => (b === big ? { width: 2000, height: 1500 } : b === mid ? { width: 900, height: 640 } : { width: 453, height: 614 });
const item = (id: string, extra: object = {}) => ({ nasaId: id, title: `title ${id}`, description: `about ${id}`, center: "JPL", assetManifestUrl: `m-${id}`, ...extra });
const source = { text: "Pale Blue Dot source text", sourceUrl: "https://images.nasa.gov/details/MAIN", credit: "NASA/JPL", image: big };
const content = {
  title: "t", caption: "c", hashtags: [],
  slides: [{ body: "Aile portresi", imageQueriesEn: ["family portrait"] }, { body: "Kameralar kapandı", imageQueriesEn: ["voyager spacecraft"] }, { body: "Bir piksel" }],
};

function nasa(results: Record<string, object[]>, images: Record<string, Buffer> = {}): NasaClient {
  return {
    apod: vi.fn(),
    search: vi.fn(async (q: string) => results[q] ?? []) as any,
    assetUrls: vi.fn(async (m: string) => [`https://x/${m}~large.jpg`]),
    download: vi.fn(async (u: string) => images[u.replace("https://x/m-", "").replace("~large.jpg", "")] ?? big),
  } as any;
}

/** askJson fake: query suggestions find nothing; picture choice returns `choices`. */
const asker = (choices: object[]) =>
  vi.fn(async (a: any) => (Object.keys(a.schema.shape).includes("slides") ? { slides: [] } : { choices }));
const choiceCall = (ask: any) => ask.mock.calls.map((c: any) => c[0]).find((a: any) => Object.keys(a.schema.shape).includes("choices"));

describe("chooseSlidePictures", () => {
  it("offers each slide its own candidates (never the cover's item, never twice) and uses the first picks", async () => {
    const n = nasa({
      "family portrait": [item("A"), item("MAIN"), item("B")],
      "voyager spacecraft": [item("B"), item("C"), item("CC", { description: "Image by X (CC BY 2.0)" })],
    });
    const ask = asker([
      { slide: 1, picks: ["A"], reason: "portre" },
      { slide: 2, picks: ["C"], reason: "uzay aracı" },
      { slide: 3, picks: ["cover-whole"], reason: "boş fotoğraf" },
    ]);
    const { pictures } = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content, source });
    const call = choiceCall(ask);
    expect(call.user).not.toContain("candidate MAIN");
    expect(call.user.match(/candidate B:/g)).toHaveLength(2); // offered to both slides, used once
    expect(call.user).not.toContain("candidate CC");
    expect(call.user).toContain("SLIDE 3: Bir piksel\n  (no candidates)");
    expect(call.system).toContain("different object that is merely related is wrong");
    expect(call.system).toContain("artist concept of Voyager 1");
    expect(pictures.map((p) => p.picture.kind)).toEqual(["own", "own", "whole"]);
    expect(pictures[0].meta).toMatchObject({ pick: "A", sourceUrl: "https://images.nasa.gov/details/A", credit: "NASA/JPL" });
  });

  it("uses a candidate offered to two slides only once", async () => {
    const n = nasa({ "family portrait": [item("B")], "voyager spacecraft": [item("B"), item("C")] });
    const ask = asker([{ slide: 1, picks: ["B"], reason: "" }, { slide: 2, picks: ["B", "C"], reason: "" }]);
    const { pictures } = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content, source });
    expect(pictures.map((p) => p.meta.pick)).toEqual(["B", "C", "cover-detail"]);
  });

  it("moves down the ranked list when a pick is unknown, already used or too small", async () => {
    const n = nasa({ "family portrait": [item("A"), item("TINY"), item("B")], "voyager spacecraft": [item("S")] }, { TINY: small });
    const ask = asker([
      { slide: 1, picks: ["NOPE", "TINY", "B"], reason: "" },
      { slide: 2, picks: ["B", "cover-detail"], reason: "" },
    ]);
    const { pictures } = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content, source });
    expect(pictures[0].meta.pick).toBe("B");
    expect(pictures[1].meta.pick).toBe("cover-detail");
  });

  it("shows the whole cover on one slide at most when another option is listed", async () => {
    const n = nasa({ "family portrait": [item("A")], "voyager spacecraft": [item("V")] });
    const ask = asker([
      { slide: 1, picks: ["cover-whole"], reason: "" },
      { slide: 2, picks: ["cover-whole", "V"], reason: "" },
    ]);
    const { pictures } = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content, source });
    expect(pictures.map((p) => p.meta.pick)).toEqual(["cover-whole", "V", "cover-detail"]);
    expect(choiceCall(ask).system).toContain("at most one slide");
  });

  it("accepts a 640 px picture for a slide", async () => {
    const n = nasa({ "family portrait": [item("A")] }, { A: mid });
    const { pictures } = await chooseSlidePictures({ askJson: asker([{ slide: 1, picks: ["A"], reason: "" }]) as any, nasa: n, sizeOf, content, source });
    expect(pictures[0].picture.kind).toBe("own");
  });

  it("uses the whole cover when every listed option fails, and a detail when the editor gave none", async () => {
    const n = nasa({ "family portrait": [item("TINY")] }, { TINY: small });
    const { pictures } = await chooseSlidePictures({ askJson: asker([{ slide: 1, picks: ["TINY"], reason: "" }]) as any, nasa: n, sizeOf, content, source });
    expect(pictures.map((p) => p.picture.kind)).toEqual(["whole", "detail", "detail"]);
  });

  it("replace() gives the next ranked option, then the whole cover", async () => {
    const n = nasa({ "family portrait": [item("A"), item("B")] });
    const chosen = await chooseSlidePictures({ askJson: asker([{ slide: 1, picks: ["A", "B"], reason: "" }]) as any, nasa: n, sizeOf, content, source });
    expect(chosen.pictures[0].meta.pick).toBe("A");
    const second = await chosen.replace(0);
    expect(second.meta).toMatchObject({ pick: "B", replaced: "A" });
    expect((await chosen.replace(0)).picture.kind).toBe("whole");
  });

  it("does not lose the day when the picture choice itself fails", async () => {
    const ask = vi.fn(async () => { throw new Error("Claude failed"); });
    const { pictures } = await chooseSlidePictures({ askJson: ask as any, nasa: nasa({}), sizeOf, content, source });
    expect(pictures.map((p) => p.picture.kind)).toEqual(["detail", "detail", "detail"]);
  });
});

describe("image searches for slides written without them", () => {
  it("asks for searches only when a slide lacks them, then searches with them", async () => {
    const old = { ...content, slides: [{ body: "Aile portresi" }, { body: "Kameralar kapandı" }] };
    const n = nasa({ "voyager family portrait": [item("P")] });
    const ask = vi.fn(async (a: any) => Object.keys(a.schema.shape).includes("slides")
      ? { slides: [{ slide: 1, searches: ["voyager family portrait"] }] }
      : { choices: [{ slide: 1, picks: ["P"], reason: "portre" }] });
    const { pictures } = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content: old, source });
    expect(n.search).toHaveBeenCalledWith("voyager family portrait");
    expect(pictures.map((p) => p.picture.kind)).toEqual(["own", "detail"]);
  });
});

describe("second picture search", () => {
  const asks = (choices: object[], retrySearches: string[], retryPicks: string[]) => vi.fn(async (a: any) => {
    const keys = Object.keys(a.schema.shape);
    if (keys.includes("searches")) return { searches: retrySearches };
    if (keys.includes("slides")) return { slides: [] };
    return a.user.includes("SLIDE 2:") ? { choices } : { choices: [{ slide: 1, picks: retryPicks, reason: "ikinci tur" }] };
  });

  it("searches again for a slide that would show the whole cover a second time", async () => {
    const n = nasa({ "voyager artist concept": [item("VAC")] });
    const ask = asks([{ slide: 1, picks: ["cover-whole"], reason: "" }, { slide: 2, picks: ["cover-whole"], reason: "" }], ["voyager artist concept"], ["VAC"]);
    const { pictures } = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content, source });
    expect(pictures.map((p) => p.meta.pick)).toEqual(["cover-whole", "VAC", "cover-detail"]);
    expect(pictures[1].meta.searches).toEqual(["voyager spacecraft", "voyager artist concept"]);
    expect(pictures[1].meta.offered).toEqual(["VAC"]);
  });

  it("keeps the whole cover when the second search finds nothing", async () => {
    const ask = asks([{ slide: 1, picks: ["cover-whole"], reason: "" }, { slide: 2, picks: ["cover-whole"], reason: "" }], ["nothing here"], []);
    const { pictures } = await chooseSlidePictures({ askJson: ask as any, nasa: nasa({}), sizeOf, content, source });
    expect(pictures.map((p) => p.picture.kind)).toEqual(["whole", "whole", "detail"]);
  });

  it("is also tried when the reviewer rejects a slide's last listed picture", async () => {
    const n = nasa({ "family portrait": [item("A")], "voyager artist concept": [item("VAC")] });
    const ask = asks([{ slide: 1, picks: ["A"], reason: "" }, { slide: 2, picks: ["cover-whole"], reason: "" }], ["voyager artist concept"], ["VAC"]);
    const chosen = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content, source });
    expect(chosen.pictures[0].meta.pick).toBe("A");
    expect((await chosen.replace(0)).meta).toMatchObject({ pick: "VAC", replaced: "A" });
  });
});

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
