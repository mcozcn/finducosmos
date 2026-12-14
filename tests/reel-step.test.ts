import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { reelSection, renderWithRetry, uploadReel } from "../src/reel-step.js";

const input: any = { content: { title: "t", subject: "s", scenes: [], caption: "c", hashtags: [] }, category: "solar_system", credit: "NASA", image: Buffer.from("x") };
beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe("renderWithRetry", () => {
  it("tries again after a failed render", async () => {
    const render = vi.fn().mockRejectedValueOnce(new Error("chrome crashed")).mockResolvedValueOnce("/o/reel.mp4");
    expect(await renderWithRetry(render, input, "/o")).toBe("/o/reel.mp4");
    expect(render).toHaveBeenCalledTimes(2);
    expect(render).toHaveBeenCalledWith(input, "/o");
  });

  it("gives up after two failures with the last error", async () => {
    const render = vi.fn().mockRejectedValueOnce(new Error("first")).mockRejectedValueOnce(new Error("ffmpeg missing"));
    await expect(renderWithRetry(render, input, "/o")).rejects.toThrow(/Reel render failed twice: ffmpeg missing/);
  });

  it("times out a render that never finishes", async () => {
    const render = vi.fn(() => new Promise<string>(() => {}));
    await expect(renderWithRetry(render, input, "/o", 20)).rejects.toThrow(/Reel render failed twice/);
    expect(render).toHaveBeenCalledTimes(2);
  });
});

describe("uploadReel", () => {
  it("uploads the video as the day's release asset", async () => {
    const releases = { uploadAsset: vi.fn(async () => "https://x/reel-2026-12-15.mp4") };
    expect(await uploadReel(releases as any, "2026-12-15", "/o/reel.mp4")).toBe("https://x/reel-2026-12-15.mp4");
    expect(releases.uploadAsset).toHaveBeenCalledWith("reel-2026-12-15.mp4", "/o/reel.mp4");
  });
});

describe("reelSection", () => {
  it("explains how to post, then links the video", () => {
    const s = reelSection("https://x/r.mp4").join("\n");
    expect(s).toContain("### Nasıl paylaşılır");
    expect(s).toContain("1. Aşağıdaki linkten videoyu telefona indir.");
    expect(s).toContain("5. Paylaştıktan sonra bu issue'yu kapat.");
    expect(s).toContain("### Reel\n\n[🎬 Reel videosunu indir](https://x/r.mp4)");
    expect(s.indexOf("### Nasıl paylaşılır")).toBeLessThan(s.indexOf("### Reel"));
  });
});
