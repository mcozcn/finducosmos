import { describe, it, expect } from "vitest";
import { stat } from "node:fs/promises";
import { renderReel, type ReelInput } from "../src/render/reel.js";

// Real render (needs FFmpeg and the network; downloads chrome-headless-shell once). Run: REEL_E2E=1 npx vitest run tests/reel.e2e.test.ts
const PICTURE = "https://images-assets.nasa.gov/image/PIA03606/PIA03606~large.jpg"; // Crab Nebula, Hubble

describe.runIf(process.env.REEL_E2E === "1")("renderReel (real)", () => {
  it("renders an English Reel with a NASA picture into an MP4 under 15 MB", async () => {
    const res = await fetch(PICTURE);
    expect(res.ok).toBe(true);
    const input: ReelInput = {
      content: {
        title: "The star that was visible at *noon*",
        subject: "Crab Nebula · M1",
        scenes: [
          { label: "A guest star", lines: ["In 1054 a new star appeared", "It shone for 23 days"] },
          { label: "Seen by day", lines: ["Visible even in *daylight*"] },
          { label: "Still growing", lines: ["Its remains still expand", "About 1,500 km every second"] },
        ],
        caption: "c",
        hashtags: [],
      },
      category: "stars_galaxies",
      credit: "NASA, ESA, J. Hester (ASU)",
      image: Buffer.from(await res.arrayBuffer()),
    };
    const file = await renderReel(input, "posts/e2e-reel");
    const { size } = await stat(file);
    expect(size).toBeGreaterThan(100_000);
    expect(size).toBeLessThan(15 * 1024 * 1024);
  }, 300_000);
});
