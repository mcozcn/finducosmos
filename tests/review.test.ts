import { describe, it, expect, vi } from "vitest";
import { join } from "node:path";
import { reviewFrames, ReviewSchema } from "../src/review.js";

describe("reviewFrames", () => {
  it("asks Claude to open every still in the frames folder, each with what it shows", async () => {
    const ask = vi.fn(async (_a: any) => ({ problems: [], coverPictureBad: false, badPictureScenes: [] }));
    const dir = join("posts", "2026-12-05", "frames");
    const frames = [
      { time: 1, what: "cover" as const, text: "Title", file: join(dir, "frame-1.jpg") },
      { time: 4.6, what: "scene" as const, scene: 1, text: "A six-sided jet stream", file: join(dir, "frame-2.jpg") },
      { time: 7.8, what: "scene" as const, scene: 2, text: "The second line", file: join(dir, "frame-3.jpg") },
      { time: 10.3, what: "closing" as const, text: "closing card", file: join(dir, "frame-4.jpg") },
    ];
    await reviewFrames({ askJson: ask as any, frames });
    const a = ask.mock.calls[0][0];
    expect(a.readDirs).toEqual([dir]);
    expect(Object.keys(a.schema.shape)).toEqual(["problems", "coverPictureBad", "badPictureScenes"]);
    const lines = a.user.split("\n").slice(1);
    expect(lines).toEqual([
      `1. ${frames[0].file} (cover)`,
      `2. ${frames[1].file} (scene 1: A six-sided jet stream)`,
      `3. ${frames[2].file} (scene 2: The second line)`,
      `4. ${frames[3].file} (closing card)`,
    ]);
    expect(a.system).toContain("vertical");
    expect(a.system).toContain("Read tool");
    expect(a.system).toContain("broken letters");
    expect(a.system).toContain("different object than the line");
    expect(a.system).toContain("collage");
    expect(a.system).toContain("same picture area");
    expect(a.system).toContain("credit");
    expect(a.system).toContain("The on-screen text is in English.");
    expect(a.system).toContain("Write each problem in Turkish");
    expect(a.system).not.toContain("ş ğ ı");
  });

  it("names problems by frame number", () => {
    expect(ReviewSchema.parse({ problems: [{ frame: 2, detail: "x" }], coverPictureBad: false, badPictureScenes: [1] }))
      .toEqual({ problems: [{ frame: 2, detail: "x" }], coverPictureBad: false, badPictureScenes: [1] });
  });
});
