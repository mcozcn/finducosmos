import { describe, it, expect, vi } from "vitest";
import { reelLines, REEL_MAX_CHARS, shapeProblems, stripEmoji, writeCarousel, writeVerifiedCarousel } from "../src/write.js";
import type { CarouselContent, SourceMaterial, TopicChoice } from "../src/types.js";

const topic: TopicChoice = { category: "solar_system", titleTr: "Satürn'ün halkaları", searchQueryEn: "saturn rings", useApod: false };
const source: SourceMaterial = { text: "Saturn's rings are made of ice.", sourceUrl: "u", credit: "NASA", image: Buffer.from("img") };
const good: CarouselContent = {
  title: "Satürn'ün halkaları *yavaşça* yok oluyor",
  slides: [{ body: "Halkalar buzdan oluşur." }, { body: "Buz Satürn'e yağıyor." }],
  caption: "Satürn hakkında.", hashtags: ["uzay", "saturn", "halka", "gezegen", "nasa", "cassini", "buz", "evren"],
};

// writeCarousel always adds reel lines; with none from the writer they come from the body.
const goodWithReel = { ...good, slides: good.slides.map((s) => ({ ...s, reel: [s.body] })) };

describe("writeCarousel", () => {
  it("sends source text and grounding rule; passes feedback on rewrite", async () => {
    const ask = vi.fn(async (_args: any) => good);
    await writeCarousel({ askJson: ask as any, topic, source, feedback: ["Buz Satürn'e yağıyor."] });
    const { system, user } = ask.mock.calls[0][0] as any;
    expect(system).toContain("ONLY");
    expect(system).toContain("the slides alone must carry one complete story");
    expect(user).toContain("Saturn's rings are made of ice.");
    expect(user).toContain("Buz Satürn'e yağıyor.");
  });

  it("rejects slide counts outside 2-3 and bodies over 180 chars after one rewrite", async () => {
    const one = vi.fn(async (_args: any) => ({ ...good, slides: [{ body: "a" }] }));
    await expect(writeCarousel({ askJson: one as any, topic, source })).rejects.toThrow("2-3 slides");
    expect(one).toHaveBeenCalledTimes(2);
    const long = vi.fn(async (_args: any) => ({ ...good, slides: [{ body: "a".repeat(181) }, { body: "b" }] }));
    await expect(writeCarousel({ askJson: long as any, topic, source })).rejects.toThrow("180");
    expect(long).toHaveBeenCalledTimes(2);
  });

  it("asks for one rewrite naming the broken rule, and accepts a fixed draft", async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce({ ...good, slides: [{ body: "a".repeat(200) }, { body: "b" }] })
      .mockResolvedValueOnce(good);
    await expect(writeCarousel({ askJson: ask as any, topic, source })).resolves.toEqual(goodWithReel);
    expect((ask.mock.calls[1][0] as any).user).toContain("exceeds 180 characters");
  });

  it("asks once for 8-12 hashtags, then trims extras instead of failing", async () => {
    const many = Array.from({ length: 20 }, (_, i) => `t${i}`);
    const ask = vi.fn(async (_args: any) => ({ ...good, hashtags: many }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const c = await writeCarousel({ askJson: ask as any, topic, source });
    expect(ask).toHaveBeenCalledTimes(2);
    expect((ask.mock.calls[1][0] as any).user).toContain("Hashtags must be 8-12");
    expect(c.hashtags).toHaveLength(12);
    warn.mockRestore();
  });

  it("accepts too few hashtags after the rewrite (core tags are added by the caption)", async () => {
    const ask = vi.fn(async (_args: any) => ({ ...good, hashtags: ["uzay"] }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(writeCarousel({ askJson: ask as any, topic, source })).resolves.toMatchObject({ hashtags: ["uzay"] });
    warn.mockRestore();
  });
});

describe("writeVerifiedCarousel", () => {
  it("returns content when verification passes first time", async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: true, unsupported: [] });
    await expect(writeVerifiedCarousel({ askJson: ask as any, topic, source })).resolves.toEqual({
      content: goodWithReel, verification: { supported: true, unsupported: [], attempts: 1 },
    });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("rewrites once with feedback, then succeeds", async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: false, unsupported: ["Buz Satürn'e yağıyor."] })
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: true, unsupported: [] });
    const r = await writeVerifiedCarousel({ askJson: ask as any, topic, source });
    expect(r.verification).toEqual({ supported: true, unsupported: [], attempts: 2 });
    expect((ask.mock.calls[2][0] as any).user).toContain("Buz Satürn'e yağıyor.");
  });

  it("throws after three failed verifications, keeping every rejected sentence in the feedback", async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: false, unsupported: ["x"] })
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: false, unsupported: ["y"] })
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: false, unsupported: ["z"] });
    await expect(writeVerifiedCarousel({ askJson: ask as any, topic, source })).rejects.toThrow("failed fact verification 3 times: z");
    const third = (ask.mock.calls[4][0] as any).user;
    expect(third).toContain("- x");
    expect(third).toContain("- y");
    expect(third).toContain("do not restate");
  });
});

describe("emoji on slides", () => {
  it("stripEmoji removes emoji, variation selectors and joiners and tidies spacing", () => {
    expect(stripEmoji("Cassini karanlıkta bile seçti 🟣")).toBe("Cassini karanlıkta bile seçti");
    expect(stripEmoji("İlk kez Voyager gördü 🔭!")).toBe("İlk kez Voyager gördü!");
    expect(stripEmoji("Uzay 👩‍🚀 ve ❤️ yıldız 🇹🇷")).toBe("Uzay ve yıldız");
    expect(stripEmoji("Şişli, ığdır: 1980'ler — %50")).toBe("Şişli, ığdır: 1980'ler — %50");
  });

  it("keeps each slide's image searches and tells the writer not to say 'this image'", async () => {
    const ask = vi.fn(async (_a: any) => ({ ...good, slides: [{ body: "a", imageQueriesEn: ["voyager 1"] }, { body: "b" }] }));
    const c = await writeCarousel({ askJson: ask as any, topic, source });
    expect(c.slides[0].imageQueriesEn).toEqual(["voyager 1"]);
    expect(c.slides[1]).toEqual({ body: "b", reel: ["b"] });
    expect((ask.mock.calls[0][0] as any).system).toContain("bu görüntüde");
  });

  it("writeCarousel removes emoji from title, headings and bodies but keeps the caption", async () => {
    const ask = vi.fn(async (_a: any) => ({
      ...good,
      title: "Satürn'ün *altıgeni* 🪐",
      slides: [{ heading: "Kalıbı kıran akım 🪐", body: "Altıgen bir akım var 🌀." }, { body: "Voyager gördü 🔭" }],
      caption: "Satürn çok ilginç 🪐",
    }));
    const c = await writeCarousel({ askJson: ask as any, topic, source });
    expect(c.title).toBe("Satürn'ün *altıgeni*");
    expect(c.slides).toEqual([{ heading: "Kalıbı kıran akım", body: "Altıgen bir akım var.", reel: ["Altıgen bir akım var."] }, { body: "Voyager gördü", reel: ["Voyager gördü"] }]);
    expect(c.caption).toContain("🪐");
    expect((ask.mock.calls[0][0] as any).system).toContain("No emoji");
  });
});

describe("reel lines", () => {
  const base = { title: "t", caption: "c", hashtags: ["a","b","c","d","e","f","g","h"] };

  it("keeps the writer's lines when they follow the rules", () => {
    expect(reelLines({ body: "Uzun gövde. İkinci cümle.", reel: ["Kısa bir *satır*", "İkincisi"] })).toEqual(["Kısa bir *satır*", "İkincisi"]);
  });

  it("falls back to the body's sentences (max 3) when lines are missing or too long", () => {
    const body = "Bir. Karina 19.000 ışık yılı. Üç! Dört?";
    expect(reelLines({ body })).toEqual(["Bir.", "Karina 19.000 ışık yılı.", "Üç!"]);
    expect(reelLines({ body, reel: ["x".repeat(REEL_MAX_CHARS + 1)] })).toEqual(["Bir.", "Karina 19.000 ışık yılı.", "Üç!"]);
    expect(reelLines({ body, reel: ["a", "b", "c", "d"] })).toEqual(["Bir.", "Karina 19.000 ışık yılı.", "Üç!"]);
  });

  it("does not count asterisks and strips emoji", () => {
    const line = `*${"y".repeat(REEL_MAX_CHARS)}*`;
    expect(reelLines({ body: "b", reel: [line] })).toEqual([line]);
    expect(reelLines({ body: "b", reel: ["Roman 🔭 uçtu"] })).toEqual(["Roman uçtu"]);
  });

  it("flags bad reel lines as non-fatal and ignores a missing reel", () => {
    const bad = shapeProblems({ ...base, slides: [{ body: "a", reel: ["x".repeat(60)] }, { body: "b", reel: [] }] });
    expect(bad.map((p) => p.fatal)).toEqual([false, false]);
    expect(bad[0].message).toContain("reel line exceeds 50");
    expect(bad[1].message).toContain("reel must have 1-3 lines");
    expect(shapeProblems({ ...base, slides: [{ body: "a" }, { body: "b" }] })).toEqual([]);
  });

  it("writeCarousel always returns reel lines and the prompt asks for them", async () => {
    const ask = vi.fn(async (_a: any) => ({ ...base, slides: [{ body: "Bir. İki." }, { body: "Üç.", reel: ["Üç"] }] }));
    const c = await writeCarousel({ askJson: ask as any, topic: { titleTr: "T" } as any, source: { text: "s" } as any });
    expect(c.slides.map((s) => s.reel)).toEqual([["Bir.", "İki."], ["Üç"]]);
    expect(ask.mock.calls[0][0].system).toContain("THE REEL");
  });
});
