import { describe, it, expect } from "vitest";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { renderReel } from "../src/render/reel.js";

// Real render (needs FFmpeg; downloads chrome-headless-shell once). Run: REEL_E2E=1 npx vitest run tests/reel.e2e.test.ts
describe.runIf(process.env.REEL_E2E === "1")("renderReel (real)", () => {
  it("renders the 2026-12-10 post into an MP4 under 15 MB", async () => {
    const day = "posts/2026-12-10";
    const saved = JSON.parse(await readFile(join(day, "content.json"), "utf8"));
    const image = await readFile(join(day, "01.jpg"));
    const file = await renderReel({ content: saved.content, category: saved.topic.category, credit: saved.source.credit, image }, "posts/e2e-reel");
    const { size } = await stat(file);
    expect(size).toBeGreaterThan(100_000);
    expect(size).toBeLessThan(15 * 1024 * 1024);
  }, 300_000);
});
