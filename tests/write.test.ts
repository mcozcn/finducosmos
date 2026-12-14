import { describe, it, expect, vi } from "vitest";
import { shapeProblems, stripEmoji, writeReel, writeVerifiedReel, WriteError } from "../src/write.js";
import type { ReelContent, SourceMaterial, TopicChoice } from "../src/types.js";

const topic: TopicChoice = { category: "solar_system", title: "Saturn's rings", searchQueryEn: "saturn rings", useApod: false };
const source: SourceMaterial = { text: "Saturn's rings are made of ice.", sourceUrl: "u", credit: "NASA", image: Buffer.from("img"), imageUrl: "https://x/img.jpg" };
const good: ReelContent = {
  title: "Saturn's rings are *slowly* vanishing",
  subject: "Saturn",
  scenes: [
    { label: "Made of ice", lines: ["The rings are made of *ice*"], imageQueriesEn: ["saturn rings"] },
    { label: "Falling", lines: ["The ice falls onto Saturn", "A little every day"] },
  ],
  caption: "About Saturn. What would you ask Cassini?",
  hashtags: ["space", "saturn", "rings", "planet", "nasa", "cassini", "ice", "universe"],
};

/** A writer that returns `bad` first and `second` (default: the same) on the rewrite. */
const writer = (bad: ReelContent, second: ReelContent = bad) => vi.fn().mockResolvedValueOnce(bad).mockResolvedValueOnce(second);
const withScene = (i: number, over: Partial<ReelContent["scenes"][number]>): ReelContent =>
  ({ ...good, scenes: good.scenes.map((s, j) => (j === i ? { ...s, ...over } : s)) });

describe("writeReel", () => {
  it("passes valid content through with one call, sending the source, topic and grounding rule", async () => {
    const ask = vi.fn(async (_args: any) => good);
    await expect(writeReel({ askJson: ask as any, topic, source })).resolves.toEqual(good);
    expect(ask).toHaveBeenCalledTimes(1);
    const { system, user } = ask.mock.calls[0][0] as any;
    expect(system).toContain("Use ONLY facts stated in the provided NASA source text");
    expect(system).toContain("English-language space and astronomy page");
    expect(user).toContain("TOPIC: Saturn's rings");
    expect(user).toContain("Saturn's rings are made of ice.");
  });

  it("states the Reel story rules, the banned phrases and the emoji rule", async () => {
    const ask = vi.fn(async (_args: any) => good);
    await writeReel({ askJson: ask as any, topic, source });
    const { system } = ask.mock.calls[0][0] as any;
    expect(system).toContain("You write short vertical videos (Instagram Reels) for an English-language space and astronomy page.");
    expect(system).toContain("each line is read in about two seconds, carries one idea and never ends mid-sentence");
    expect(system).toContain("keep the source's concrete numbers and names in the lines");
    expect(system).toContain("subject: the official name as the source gives it; never invent a catalogue number");
    for (const phrase of ["mysteries of the universe", "mind-blowing", "incredible journey", "you won't believe"]) expect(system).toContain(phrase);
    expect(system).toContain("setup");
    expect(system).toContain("payoff");
    expect(system).toContain("No emoji");
    expect(system).toContain("ends with one specific question");
  });

  it("passes fact-check feedback on a rewrite", async () => {
    const ask = vi.fn(async (_args: any) => good);
    await writeReel({ askJson: ask as any, topic, source, feedback: ["The ice falls onto Saturn"] });
    expect((ask.mock.calls[0][0] as any).user).toContain("- The ice falls onto Saturn");
    expect((ask.mock.calls[0][0] as any).user).toContain("do not restate");
  });

  const rules: [string, ReelContent, string][] = [
    ["one scene", { ...good, scenes: [good.scenes[0]] }, "2-3 scenes"],
    ["four scenes", { ...good, scenes: [...good.scenes, ...good.scenes] }, "2-3 scenes"],
    ["a scene without lines", withScene(0, { lines: [] }), "1-3 lines"],
    ["a scene with four lines", withScene(1, { lines: ["a", "b", "c", "d"] }), "1-3 lines"],
    ["a line over 50 characters", withScene(1, { lines: ["x".repeat(51)] }), "exceeds 50 characters"],
    ["two emphasised words in a scene", withScene(0, { lines: ["The *rings*", "are *ice*"] }), "at most one *word*"],
    ["an empty scene label", withScene(0, { label: "  " }), "Scene 1 label is empty"],
    ["a title without an emphasised word", { ...good, title: "Saturn's rings are vanishing" }, "exactly one *word*"],
    ["a title with two emphasised words", { ...good, title: "Saturn's *rings* are *vanishing*" }, "exactly one *word*"],
    ["a title over 60 characters", { ...good, title: `A *very* ${"long ".repeat(12)}title` }, "Title exceeds 60 characters"],
    ["a subject over 32 characters", { ...good, subject: "x".repeat(33) }, "Subject must be 1-32 characters"],
    ["an empty subject", { ...good, subject: "  " }, "Subject must be 1-32 characters"],
  ];

  for (const [name, bad, message] of rules) {
    it(`asks for one rewrite naming the rule for ${name}, and accepts a fixed draft`, async () => {
      const ask = writer(bad, good);
      await expect(writeReel({ askJson: ask as any, topic, source })).resolves.toEqual(good);
      expect(ask).toHaveBeenCalledTimes(2);
      expect((ask.mock.calls[1][0] as any).user).toContain(message);
    });

    it(`throws WriteError when ${name} survives the rewrite`, async () => {
      const ask = writer(bad);
      const err = await writeReel({ askJson: ask as any, topic, source }).catch((e) => e);
      expect(err).toBeInstanceOf(WriteError);
      expect(err.message).toContain(message);
      expect(ask).toHaveBeenCalledTimes(2);
    });
  }

  it("does not count asterisks toward the 50 characters", () => {
    expect(shapeProblems(withScene(0, { lines: [`*${"y".repeat(50)}*`] }))).toEqual([]);
  });

  it("asks once for 8-12 hashtags, then trims extras instead of failing", async () => {
    const many = Array.from({ length: 20 }, (_, i) => `t${i}`);
    const ask = vi.fn(async (_args: any) => ({ ...good, hashtags: many }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const c = await writeReel({ askJson: ask as any, topic, source });
    expect(ask).toHaveBeenCalledTimes(2);
    expect((ask.mock.calls[1][0] as any).user).toContain("Hashtags must be 8-12");
    expect(c.hashtags).toHaveLength(12);
    warn.mockRestore();
  });

  it("accepts too few hashtags after the rewrite (core tags are added by the caption)", async () => {
    const ask = vi.fn(async (_args: any) => ({ ...good, hashtags: ["space"] }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(writeReel({ askJson: ask as any, topic, source })).resolves.toMatchObject({ hashtags: ["space"] });
    warn.mockRestore();
  });

  it("removes emoji from title, subject, labels and lines but keeps the caption's", async () => {
    const ask = vi.fn(async (_a: any) => ({
      ...good,
      title: "Saturn's *hexagon* 🪐",
      subject: "Saturn 🪐",
      scenes: [{ label: "A jet stream 🌀", lines: ["A six-sided jet stream 🌀."] }, { label: "Seen", lines: ["Voyager saw it 🔭"] }],
      caption: "Saturn is strange 🪐",
    }));
    const c = await writeReel({ askJson: ask as any, topic, source });
    expect(c.title).toBe("Saturn's *hexagon*");
    expect(c.subject).toBe("Saturn");
    expect(c.scenes).toEqual([{ label: "A jet stream", lines: ["A six-sided jet stream."] }, { label: "Seen", lines: ["Voyager saw it"] }]);
    expect(c.caption).toContain("🪐");
  });

  it("keeps each scene's image searches", async () => {
    const ask = vi.fn(async (_a: any) => good);
    const c = await writeReel({ askJson: ask as any, topic, source });
    expect(c.scenes[0].imageQueriesEn).toEqual(["saturn rings"]);
    expect(c.scenes[1]).not.toHaveProperty("imageQueriesEn");
  });
});

describe("writeVerifiedReel", () => {
  it("returns content when verification passes first time", async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: true, unsupported: [] });
    await expect(writeVerifiedReel({ askJson: ask as any, topic, source })).resolves.toEqual({
      content: good, verification: { supported: true, unsupported: [], attempts: 1 },
    });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("rewrites once with feedback, then succeeds", async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: false, unsupported: ["The ice falls onto Saturn"] })
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: true, unsupported: [] });
    const r = await writeVerifiedReel({ askJson: ask as any, topic, source });
    expect(r.verification).toEqual({ supported: true, unsupported: [], attempts: 2 });
    expect((ask.mock.calls[2][0] as any).user).toContain("The ice falls onto Saturn");
  });

  it("throws after three failed verifications, keeping every rejected sentence in the feedback", async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: false, unsupported: ["x"] })
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: false, unsupported: ["y"] })
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce({ supported: false, unsupported: ["z"] });
    await expect(writeVerifiedReel({ askJson: ask as any, topic, source })).rejects.toThrow("failed fact verification 3 times: z");
    const third = (ask.mock.calls[4][0] as any).user;
    expect(third).toContain("- x");
    expect(third).toContain("- y");
  });
});

describe("stripEmoji", () => {
  it("removes emoji, variation selectors and joiners and tidies spacing", () => {
    expect(stripEmoji("Cassini saw it even in the dark 🟣")).toBe("Cassini saw it even in the dark");
    expect(stripEmoji("Voyager saw it first 🔭!")).toBe("Voyager saw it first!");
    expect(stripEmoji("Space 👩‍🚀 and ❤️ stars 🇹🇷")).toBe("Space and stars");
    expect(stripEmoji("Crab Nebula · M1 — 1,500 km/s, 50%")).toBe("Crab Nebula · M1 — 1,500 km/s, 50%");
  });
});
