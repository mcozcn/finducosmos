import { describe, it, expect, vi } from "vitest";
import { verifyReel } from "../src/verify.js";
import type { ReelContent } from "../src/types.js";

const content: ReelContent = {
  title: "Saturn's *rings*",
  subject: "Saturn",
  scenes: [{ label: "Ice", lines: ["The rings are made of ice", "Mostly water ice"] }, { label: "Thin", lines: ["The rings are thin"] }],
  caption: "A short note about Saturn.",
  hashtags: ["space"],
};

describe("verifyReel", () => {
  it("sends the source and every sentence: title, subject, label — line for each line, caption", async () => {
    const ask = vi.fn(async (_a: any) => ({ supported: true, unsupported: [] }));
    await verifyReel({ askJson: ask as any, content, sourceText: "Saturn's rings are made of ice." });
    const { system, user } = ask.mock.calls[0][0];
    expect(system).toContain("fact checker");
    expect(system).toContain("English Instagram Reel text against an English NASA source text");
    expect(user).toContain("SOURCE TEXT:\nSaturn's rings are made of ice.");
    const listed = user.split("\n").filter((l: string) => l.startsWith("- "));
    expect(listed).toEqual([
      "- Saturn's *rings*",
      "- subject: Saturn",
      "- Ice — The rings are made of ice",
      "- Ice — Mostly water ice",
      "- Thin — The rings are thin",
      "- A short note about Saturn.",
    ]);
  });

  it("allows unit conversion and rounding, with no Turkish number-format note", async () => {
    const ask = vi.fn(async (_a: any) => ({ supported: true, unsupported: [] }));
    await verifyReel({ askJson: ask as any, content, sourceText: "s" });
    const { system } = ask.mock.calls[0][0];
    expect(system).toContain("Unit conversions or rounding");
    expect(system).not.toContain("43,2 = 43.2");
    expect(system).not.toContain("Turkish");
  });

  it("passes when the checker says supported with no sentences listed", async () => {
    const ask = vi.fn(async () => ({ supported: true, unsupported: [] }));
    expect(await verifyReel({ askJson: ask as any, content, sourceText: "s" })).toEqual({ supported: true, unsupported: [] });
  });

  it("fails when the checker lists sentences, even if it also says supported", async () => {
    const ask = vi.fn(async () => ({ supported: true, unsupported: ["Thin — The rings are thin"] }));
    expect(await verifyReel({ askJson: ask as any, content, sourceText: "s" })).toEqual({ supported: false, unsupported: ["Thin — The rings are thin"] });
  });

  it("fails when the checker says unsupported", async () => {
    const ask = vi.fn(async () => ({ supported: false, unsupported: [] }));
    expect((await verifyReel({ askJson: ask as any, content, sourceText: "s" })).supported).toBe(false);
  });
});
