import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { redoDay } from "../src/redo.js";

const roots: string[] = [];
beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); vi.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true }))); });

const COVER_URL = "https://images-assets.nasa.gov/image/PIA23645/PIA23645~large.jpg";

const newFormat = {
  date: "2026-12-05",
  topic: { category: "missions_history", title: "Pale Blue Dot", searchQueryEn: "pale blue dot", useApod: false },
  source: { text: "Pale Blue Dot", sourceUrl: "https://images.nasa.gov/details/PIA23645", credit: "NASA/JPL-Caltech", imageUrl: COVER_URL },
  content: {
    title: "Earth as a *pixel*", subject: "Voyager 1",
    scenes: [{ label: "Family portrait", lines: ["Voyager looked back"] }, { label: "One pixel", lines: ["Earth is one pixel"] }],
    caption: "c", hashtags: ["space"],
  },
  verification: { supported: true, unsupported: [], attempts: 1 },
};

async function setup(dryRun: boolean, saved: object = newFormat) {
  const root = await mkdtemp(join(tmpdir(), "fc-redo-"));
  roots.push(root);
  await mkdir(join(root, "posts/2026-12-05"), { recursive: true });
  await writeFile(join(root, "posts/2026-12-05/content.json"), JSON.stringify(saved));
  await writeFile(join(root, "history.json"), JSON.stringify([{ date: "2026-12-05", category: "missions_history", title: "Pale Blue Dot", status: "prepared", issueUrl: "https://github.com/o/r/issues/2" }]));
  const askJson = vi.fn(async (a: any) => {
    const keys = Object.keys(a.schema.shape);
    if (keys.includes("scenes")) return { scenes: [{ scene: 1, searches: ["voyager family portrait"] }] };
    if (keys.includes("choices")) return { choices: [{ scene: 1, picks: ["PIA23681"], reason: "portrait" }, { scene: 2, picks: ["cover-whole"], reason: "empty" }] };
    return { problems: [], coverPictureBad: false, badPictureScenes: [] };
  });
  const d: any = {
    askJson,
    nasa: {
      search: vi.fn(async () => [{ nasaId: "PIA23681", title: "Voyager 1 Perspective for Family Portrait", description: "Simulated view", center: "JPL", credit: "NASA/JPL-Caltech", assetManifestUrl: "m-portrait" }]),
      assetUrls: vi.fn(async (m: string) => [`${m}~large.jpg`]),
      download: vi.fn(async (u: string) => Buffer.from(u === COVER_URL ? "cover" : "img")),
    },
    sizeOf: () => ({ width: 2000, height: 2000 }),
    renderReel: vi.fn(async (_i: any, dir: string) => join(dir, "reel.mp4")),
    extractFrames: vi.fn(async (_v: string, frames: any[], dir: string) => frames.map((f, i) => ({ ...f, file: join(dir, `frame-${i + 1}.jpg`) }))),
    releases: { uploadAsset: vi.fn(async () => "https://x/reel-2026-12-05.mp4") },
    git: { commitAndPush: vi.fn(() => "sha9") },
    issues: { create: vi.fn(), update: vi.fn(async () => {}) },
    root, dryRun, now: new Date(),
  };
  return d;
}

describe("redoDay", () => {
  it("keeps the text, re-picks pictures, re-renders and uploads the Reel, commits content and caption and updates the issue", async () => {
    const d = await setup(false);
    const r = await redoDay(d, "2026-12-05");
    expect(r).toMatchObject({ status: "redone", issueUrl: "https://github.com/o/r/issues/2", files: [join(d.root, "posts/2026-12-05/reel.mp4")] });
    expect(d.nasa.download).toHaveBeenCalledWith(COVER_URL);
    const input = d.renderReel.mock.calls[0][0];
    expect(input.image.toString()).toBe("cover");
    expect(input.slidePictures.map((p: any) => p.kind)).toEqual(["own", "whole"]);
    expect(d.releases.uploadAsset).toHaveBeenCalledWith("reel-2026-12-05.mp4", join(d.root, "posts/2026-12-05/reel.mp4"));
    expect(d.git.commitAndPush.mock.calls[0][0]).toEqual(["posts/2026-12-05/content.json", "posts/2026-12-05/caption.txt"]);
    const [num, body] = d.issues.update.mock.calls[0];
    expect(num).toBe(2);
    expect(body).toContain("[🎬 Reel videosunu indir](https://x/reel-2026-12-05.mp4)");
    const json = JSON.parse(await readFile(join(d.root, "posts/2026-12-05/content.json"), "utf8"));
    expect(json.content.scenes[0].lines).toEqual(["Voyager looked back"]);
    expect(json.slidePictures[0].pick).toBe("PIA23681");
    expect(json.verification.attempts).toBe(1);
  });

  it("re-renders a news-sourced day from its saved cover picture URL", async () => {
    const newsCover = "https://assets.science.nasa.gov/dynamicimage/assets/science/rst/mw.jpg?w=2400";
    const d = await setup(true, {
      ...newFormat,
      topic: { ...newFormat.topic, newsUrl: "https://science.nasa.gov/roman/mw/" },
      source: { text: "Roman stitched 28 fields of view.", sourceUrl: "https://science.nasa.gov/roman/mw/", credit: "NASA, STScI", imageUrl: newsCover },
    });
    expect((await redoDay(d, "2026-12-05")).status).toBe("dry_run");
    expect(d.nasa.download).toHaveBeenCalledWith(newsCover);
    expect(d.renderReel.mock.calls[0][0]).toMatchObject({ credit: "NASA, STScI" });
    expect(d.renderReel.mock.calls[0][0]).not.toHaveProperty("extraPictures");
  });

  it("rejects a day in the old carousel format", async () => {
    const old = {
      date: "2026-12-05",
      topic: { category: "missions_history", titleTr: "Soluk Mavi Nokta", searchQueryEn: "pale blue dot", useApod: false },
      source: { text: "Pale Blue Dot", sourceUrl: "https://images.nasa.gov/details/PIA23645", credit: "NASA/JPL-Caltech" },
      content: { title: "t", slides: [{ body: "Aile portresi" }, { body: "Bir piksel" }], caption: "c", hashtags: ["uzay"] },
    };
    const d = await setup(false, old);
    await expect(redoDay(d, "2026-12-05")).rejects.toThrow("2026-12-05: eski carousel biçimi, redo desteklenmiyor");
    expect(d.nasa.download).not.toHaveBeenCalled();
    expect(d.renderReel).not.toHaveBeenCalled();
  });

  it("a dry run renders but uploads and commits nothing and leaves the issue alone", async () => {
    const d = await setup(true);
    expect((await redoDay(d, "2026-12-05")).status).toBe("dry_run");
    expect(d.renderReel).toHaveBeenCalled();
    expect(d.releases.uploadAsset).not.toHaveBeenCalled();
    expect(d.git.commitAndPush).not.toHaveBeenCalled();
    expect(d.issues.update).not.toHaveBeenCalled();
  });
});
