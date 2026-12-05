import { describe, it, expect, vi } from "vitest";
import { join } from "node:path";
import { reviewCards } from "../src/review.js";

describe("reviewCards", () => {
  it("asks Claude to open every card in the day's folder, with each info card's text", async () => {
    const ask = vi.fn(async (_a: any) => ({ problems: [], coverPictureBad: false, badPictureCards: [] }));
    const dir = join("posts", "2026-12-05");
    const files = ["01.jpg", "02.jpg", "03.jpg"].map((f) => join(dir, f));
    const content = { title: "t", slides: [{ body: "Altıgen bir akım" }], caption: "c", hashtags: [] };
    await reviewCards({ askJson: ask as any, files, content });
    const a = ask.mock.calls[0][0];
    expect(a.readDirs).toEqual([dir]);
    expect(a.user).toContain(`1. ${files[0]}`);
    expect(a.user).toContain("info card: Altıgen bir akım");
    expect(a.user).toContain("closing card");
    expect(a.system).toContain("stray or meaningless characters");
    expect(a.system).toContain("emoji");
    expect(a.system).toContain("different object than the text describes");
    expect(a.system).toContain("judge whether each fits its own card");
    expect(a.system).toContain("collage");
  });
});
