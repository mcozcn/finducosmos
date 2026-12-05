import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { chooseSlidePictures } from "../src/pictures.js";
import type { NasaClient } from "../src/nasa.js";

beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const big = Buffer.from("big");
const sizeOf = (b: Buffer) => (b === big ? { width: 2000, height: 1500 } : { width: 300, height: 300 });
const item = (id: string, extra: object = {}) => ({ nasaId: id, title: `title ${id}`, description: `about ${id}`, center: "JPL", assetManifestUrl: `m-${id}`, ...extra });
const source = { text: "Pale Blue Dot source text", sourceUrl: "https://images.nasa.gov/details/MAIN", credit: "NASA/JPL", image: big };
const content = {
  title: "t", caption: "c", hashtags: [],
  slides: [{ body: "Aile portresi", imageQueriesEn: ["family portrait"] }, { body: "Kameralar kapandı", imageQueriesEn: ["voyager spacecraft"] }, { body: "Bir piksel" }],
};

function nasa(results: Record<string, object[]>, download = vi.fn(async () => big)): NasaClient {
  return {
    apod: vi.fn(),
    search: vi.fn(async (q: string) => results[q] ?? []) as any,
    assetUrls: vi.fn(async (m: string) => [`https://x/${m}~large.jpg`]),
    download,
  } as any;
}

describe("chooseSlidePictures", () => {
  it("offers each slide its own candidates (never the cover's item, never twice) and uses the picks", async () => {
    const n = nasa({
      "family portrait": [item("A"), item("MAIN"), item("B")],
      "voyager spacecraft": [item("B"), item("C"), item("CC", { description: "Image by X (CC BY 2.0)" })],
    });
    const ask = vi.fn(async (a: any) => Object.keys(a.schema.shape).includes("slides")
      ? { slides: [] } // slide 3 has no searches; the suggestion finds none either
      : { choices: [
        { slide: 1, pick: "A", reason: "portre" },
        { slide: 2, pick: "C", reason: "uzay aracı" },
        { slide: 3, pick: "cover-whole", reason: "boş fotoğraf" },
      ] });
    const r = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content, source });
    const choiceCall = ask.mock.calls.map((c) => c[0]).find((a: any) => Object.keys(a.schema.shape).includes("choices"));
    const user = choiceCall.user as string;
    expect(user).not.toContain("candidate MAIN");
    expect(user.match(/candidate B:/g)).toHaveLength(1);
    expect(user).not.toContain("candidate CC");
    expect(user).toContain("SLIDE 3: Bir piksel\n  (no candidates)");
    expect(r.map((p) => p.picture.kind)).toEqual(["own", "own", "whole"]);
    expect(r[0].meta).toMatchObject({ pick: "A", sourceUrl: "https://images.nasa.gov/details/A", credit: "NASA/JPL" });
    expect(choiceCall.system).toContain("different object that is merely related is wrong");
  });

  it("falls back to a detail of the cover for an unknown, repeated or unusable pick", async () => {
    const n = nasa({ "family portrait": [item("A")], "voyager spacecraft": [item("S")] }, vi.fn(async () => Buffer.from("small")));
    const ask = vi.fn(async () => ({ choices: [
      { slide: 1, pick: "NOPE", reason: "" },
      { slide: 2, pick: "S", reason: "" },
    ] }));
    const r = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content, source });
    expect(r.map((p) => p.picture.kind)).toEqual(["detail", "detail", "detail"]);
  });

  it("does not lose the day when the picture choice itself fails", async () => {
    const ask = vi.fn(async () => { throw new Error("Claude failed"); });
    const r = await chooseSlidePictures({ askJson: ask as any, nasa: nasa({}), sizeOf, content, source });
    expect(r.map((p) => p.picture.kind)).toEqual(["detail", "detail", "detail"]);
  });
});

describe("image searches for slides written without them", () => {
  it("asks for searches only when a slide lacks them, then searches with them", async () => {
    const old = { ...content, slides: [{ body: "Aile portresi" }, { body: "Kameralar kapandı" }] };
    const n = nasa({ "voyager family portrait": [item("P")] });
    const ask = vi.fn(async (a: any) => Object.keys(a.schema.shape).includes("slides")
      ? { slides: [{ slide: 1, searches: ["voyager family portrait"] }] }
      : { choices: [{ slide: 1, pick: "P", reason: "portre" }] });
    const r = await chooseSlidePictures({ askJson: ask as any, nasa: n, sizeOf, content: old, source });
    expect(n.search).toHaveBeenCalledWith("voyager family portrait");
    expect(r.map((p) => p.picture.kind)).toEqual(["own", "detail"]);
  });
});
