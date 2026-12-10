import { describe, it, expect, vi } from "vitest";
import { verifyCarousel } from "../src/verify.js";
import type { CarouselContent } from "../src/types.js";

const content: CarouselContent = {
  title: "Satürn'ün *halkaları*",
  slides: [{ heading: "Buz", body: "Halkalar buzdan oluşur." }, { body: "Halkalar ince." }],
  caption: "Satürn hakkında kısa bir yazı.",
  hashtags: ["uzay"],
};

describe("verifyCarousel", () => {
  it("sends the source and every text (title, heading — body, caption) to the checker", async () => {
    const ask = vi.fn(async (_a: any) => ({ supported: true, unsupported: [] }));
    await verifyCarousel({ askJson: ask as any, content, sourceText: "Saturn's rings are made of ice." });
    const { system, user } = ask.mock.calls[0][0];
    expect(system).toContain("fact checker");
    expect(user).toContain("SOURCE TEXT:\nSaturn's rings are made of ice.");
    expect(user).toContain("- Satürn'ün *halkaları*");
    expect(user).toContain("- Buz — Halkalar buzdan oluşur.");
    expect(user).toContain("- Halkalar ince.");
    expect(user).toContain("- Satürn hakkında kısa bir yazı.");
  });

  it("tells the checker that Turkish number formatting is not a mismatch", async () => {
    const ask = vi.fn(async (_a: any) => ({ supported: true, unsupported: [] }));
    await verifyCarousel({ askJson: ask as any, content, sourceText: "s" });
    expect(ask.mock.calls[0][0].system).toContain("43,2 = 43.2");
  });

  it("passes when the checker says supported with no sentences listed", async () => {
    const ask = vi.fn(async () => ({ supported: true, unsupported: [] }));
    expect(await verifyCarousel({ askJson: ask as any, content, sourceText: "s" })).toEqual({ supported: true, unsupported: [] });
  });

  it("fails when the checker lists sentences, even if it also says supported", async () => {
    const ask = vi.fn(async () => ({ supported: true, unsupported: ["Halkalar ince."] }));
    expect(await verifyCarousel({ askJson: ask as any, content, sourceText: "s" })).toEqual({ supported: false, unsupported: ["Halkalar ince."] });
  });

  it("fails when the checker says unsupported", async () => {
    const ask = vi.fn(async () => ({ supported: false, unsupported: [] }));
    expect((await verifyCarousel({ askJson: ask as any, content, sourceText: "s" })).supported).toBe(false);
  });

  it("checks the Reel lines too", async () => {
    const ask = vi.fn(async (_a: any) => ({ supported: true, unsupported: [] }));
    const withReel = { ...content, slides: [{ body: "Halkalar ince.", reel: ["Halkalar *ince*", "Çok ince"] }] };
    await verifyCarousel({ askJson: ask as any, content: withReel, sourceText: "s" });
    const { user } = ask.mock.calls[0][0];
    expect(user).toContain("- Halkalar *ince*");
    expect(user).toContain("- Çok ince");
  });
});
