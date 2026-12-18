import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueBody, runDailyPipeline, type PipelineDeps } from "../src/pipeline.js";

const NOW = new Date("2026-11-21T16:00:00Z"); // 19:00 Istanbul
const content = {
  title: "Title *x*", subject: "Saturn",
  scenes: [{ label: "A", lines: ["Line a"] }, { label: "B", lines: ["Line b"] }],
  caption: "c", hashtags: ["saturn", "a", "b", "c", "d", "e", "f", "g"],
};
const REEL_URL = "https://github.com/mcozcn/finducosmos/releases/download/reels/reel-2026-11-21.mp4";
const roots: string[] = [];
beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
});

async function deps(over: Partial<PipelineDeps> = {}): Promise<PipelineDeps & { root: string }> {
  const root = await mkdtemp(join(tmpdir(), "fc-pipe-"));
  roots.push(root);
  await writeFile(join(root, "history.json"), "[]");
  let topicCalls = 0;
  const askJson = vi.fn(async ({ schema }: any) => {
    const keys = Object.keys(schema.shape);
    if (keys.includes("searchQueryEn")) {
      topicCalls++;
      return { category: "solar_system", title: `Saturn ${topicCalls}`, searchQueryEn: "saturn", useApod: false };
    }
    if (keys.includes("subject")) return content;
    if (keys.includes("badPictureScenes")) return { problems: [], coverPictureBad: false, badPictureScenes: [] };
    if (keys.includes("choices")) return { choices: [] };
    return { supported: true, unsupported: [] };
  });
  return {
    askJson: askJson as any,
    nasa: {
      apod: vi.fn(async () => ({ date: "2026-11-21", title: "Vid", explanation: "", url: "u", media_type: "video" })),
      search: vi.fn(async () => [{ nasaId: "N1", title: "t", description: "x".repeat(250), center: "JPL", assetManifestUrl: "m" }]),
      assetUrls: vi.fn(async () => ["https://x/a~orig.jpg"]),
      download: vi.fn(async () => Buffer.from("img")),
    },
    sizeOf: () => ({ width: 2000, height: 2000 }),
    issues: { create: vi.fn(async () => ({ url: "https://github.com/mcozcn/finducosmos/issues/7", number: 7 })) },
    releases: { uploadAsset: vi.fn(async () => REEL_URL) },
    renderReel: vi.fn(async (_i: any, dir: string) => {
      const file = join(dir, "reel.mp4");
      await writeFile(file, "mp4");
      return file;
    }),
    extractFrames: vi.fn(async (_v: string, frames: any[], dir: string) => frames.map((f, i) => ({ ...f, file: join(dir, `frame-${i + 1}.jpg`) }))),
    git: { commitAndPush: vi.fn(() => "abc123") },
    now: NOW,
    root,
    dryRun: false,
    news: vi.fn(async () => []),
    ...over,
  } as any;
}

describe("runDailyPipeline", () => {
  it("uploads the Reel once, commits only the content and caption, opens the issue and records the day", async () => {
    const d = await deps();
    const r = await runDailyPipeline(d);
    expect(r).toMatchObject({ status: "prepared", issueUrl: "https://github.com/mcozcn/finducosmos/issues/7" });
    expect(d.releases!.uploadAsset).toHaveBeenCalledTimes(1);
    expect(d.releases!.uploadAsset).toHaveBeenCalledWith("reel-2026-11-21.mp4", join(d.root, "posts/2026-11-21/reel.mp4"));
    expect((d.git.commitAndPush as any).mock.calls[0][0]).toEqual(["posts/2026-11-21/content.json", "posts/2026-11-21/caption.txt"]);
    expect(d.git.commitAndPush).toHaveBeenCalledTimes(2); // content, then history
    const [title, body] = (d.issues!.create as any).mock.calls[0];
    expect(title).toBe("🎬 2026-11-21 · Saturn 1");
    expect(body).toContain(`[🎬 Reel videosunu indir](${REEL_URL})`);
    expect(body).not.toContain("Kartlar");
    expect(body).toContain("```text");
    expect(body).toContain("#space");
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history).toEqual([{ date: "2026-11-21", category: "solar_system", title: "Saturn 1", status: "prepared", issueUrl: "https://github.com/mcozcn/finducosmos/issues/7" }]);
    const contentJson = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(contentJson.source.sourceUrl).toBe("https://images.nasa.gov/details/N1");
    expect(contentJson.source.imageUrl).toBe("https://x/a~orig.jpg");
    expect(contentJson.content.scenes.map((s: any) => s.label)).toEqual(["A", "B"]);
    expect((d.git.commitAndPush as any).mock.calls[0][1]).toBe("post: 2026-11-21 Saturn 1");
    expect(contentJson.verification).toEqual({ supported: true, unsupported: [], attempts: 1 });
    const uploaded = (d.releases!.uploadAsset as any).mock.invocationCallOrder[0];
    expect(uploaded).toBeLessThan((d.issues!.create as any).mock.invocationCallOrder[0]);
  });

  it("logs a ::error:: annotation and rethrows when the history push fails after the issue is open", async () => {
    const d = await deps();
    (d.git.commitAndPush as any).mockReturnValueOnce("abc123").mockImplementationOnce(() => { throw new Error("push rejected"); });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(runDailyPipeline(d)).rejects.toThrow("push rejected");
    const logged = errSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(logged).toContain("::error::");
    expect(logged).toContain("https://github.com/mcozcn/finducosmos/issues/7");
    errSpy.mockRestore();
  });

  it("fails when a live run has no issue or release client", async () => {
    const d = await deps({ releases: null });
    await expect(runDailyPipeline(d)).rejects.toThrow("issue and release clients");
    expect(d.git.commitAndPush).not.toHaveBeenCalled();
  });

  it("does not offer an APOD that carries a copyright", async () => {
    const d = await deps();
    (d.nasa.apod as any).mockResolvedValue({ date: "2026-11-21", title: "Owned", explanation: "", url: "u", media_type: "image", copyright: "Some Photographer" });
    await runDailyPipeline(d);
    const prompt = (d.askJson as any).mock.calls.map((c: any) => c[0]).find((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn")).user;
    expect(prompt).not.toContain("Owned");
  });

  it("makes the day's second Reel under <date>-2 once the first is done", async () => {
    const d = await deps();
    await writeFile(join(d.root, "history.json"), JSON.stringify([{ date: "2026-11-21", category: "apod", title: "x", status: "prepared", issueUrl: "u" }]));
    const r = await runDailyPipeline(d);
    expect(r).toMatchObject({ status: "prepared", date: "2026-11-21-2" });
    expect(d.releases!.uploadAsset).toHaveBeenCalledWith("reel-2026-11-21-2.mp4", join(d.root, "posts/2026-11-21-2/reel.mp4"));
    expect((d.issues!.create as any).mock.calls[0][0]).toBe("🎬 2026-11-21-2 · Saturn 1");
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history.map((e: any) => e.date)).toEqual(["2026-11-21", "2026-11-21-2"]);
  });

  it("skips when both of today's Reels are already published", async () => {
    const d = await deps();
    await writeFile(join(d.root, "history.json"), JSON.stringify([
      { date: "2026-11-21", category: "apod", title: "x", status: "published", mediaId: "M0" },
      { date: "2026-11-21-2", category: "apod", title: "y", status: "prepared", issueUrl: "u" },
    ]));
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("skipped");
    expect(d.git.commitAndPush).not.toHaveBeenCalled();
    expect(d.issues!.create).not.toHaveBeenCalled();
  });

  it("dry run still renders when today is already done", async () => {
    const d = await deps({ dryRun: true });
    const done = JSON.stringify([{ date: "2026-11-21", category: "apod", title: "x", status: "prepared", issueUrl: "u" }]);
    await writeFile(join(d.root, "history.json"), done);
    expect((await runDailyPipeline(d)).status).toBe("dry_run");
    expect(await readFile(join(d.root, "history.json"), "utf8")).toBe(done);
  });

  it("dry run renders the Reel but never uploads, pushes or opens an issue", async () => {
    const d = await deps({ dryRun: true });
    const r = await runDailyPipeline(d);
    expect(r).toEqual({ status: "dry_run", date: "2026-11-21", files: [join(d.root, "posts/2026-11-21/reel.mp4")] });
    expect(await readFile(join(d.root, "posts/2026-11-21/caption.txt"), "utf8")).toContain("#space");
    expect(d.git.commitAndPush).not.toHaveBeenCalled();
    expect(d.releases!.uploadAsset).not.toHaveBeenCalled();
    expect(d.issues!.create).not.toHaveBeenCalled();
    expect(await readFile(join(d.root, "history.json"), "utf8")).toBe("[]");
  });

  it("tries another topic when NASA has text but no big enough image", async () => {
    const d = await deps({ sizeOf: () => ({ width: 500, height: 500 }) } as any);
    const err = await runDailyPipeline(d).catch((e) => e);
    expect(err.message).toContain("no NASA text or image");
    expect(d.nasa.search).toHaveBeenCalledTimes(5);
    expect(d.renderReel).not.toHaveBeenCalled();
  });

  it("tries a new topic when NASA has no source text, up to 5 times", async () => {
    const d = await deps();
    (d.nasa.search as any).mockResolvedValue([]);
    await expect(runDailyPipeline(d)).rejects.toThrow("No usable topic after 5 tries");
    expect(d.nasa.search).toHaveBeenCalledTimes(5);
    const topicPrompts = (d.askJson as any).mock.calls.map((c: any) => c[0]).filter((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn")).map((a: any) => a.user);
    expect(topicPrompts[1]).toContain("Saturn 1");
  });
});

describe("runDailyPipeline topic retries", () => {
  const topicCalls = (d: PipelineDeps) =>
    (d.askJson as any).mock.calls.map((c: any) => c[0]).filter((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn"));

  it("asks for another topic when the model repeats a recent title, and excludes it", async () => {
    const d = await deps();
    await writeFile(join(d.root, "history.json"), JSON.stringify([{ date: "2026-11-20", category: "scale", title: "Saturn 1", status: "published", mediaId: "M0" }]));
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("prepared");
    const prompts = topicCalls(d);
    expect(prompts).toHaveLength(2);
    expect(JSON.parse(await readFile(join(d.root, "history.json"), "utf8")).at(-1).title).toBe("Saturn 2");
  });

  it("starts the first topic request with the excluded titles, and also skips news items of that title", async () => {
    const article = {
      title: "NASA Roman Reveals Milky Way Heart", link: "https://science.nasa.gov/roman/mw/",
      published: new Date("2026-11-20T15:00:00Z"), categories: [], summary: "s", html: "<p>x</p>",
    };
    const d = await deps({ excludeTopics: ["Saturn's rings", "Mars"], news: vi.fn(async () => [article]) } as any);
    await runDailyPipeline(d);
    const first = topicCalls(d)[0];
    expect(first.user).toContain("Saturn's rings");
    expect(first.user).toContain("Mars");
    const d2 = await deps({ excludeTopics: [article.title], news: vi.fn(async () => [article]) } as any);
    await runDailyPipeline(d2);
    expect(topicCalls(d2)[0].user).not.toContain(article.link);
  });

  it("never repeats a topic already posted only on YouTube (youtube-topics.json), on scheduled runs too", async () => {
    const d = await deps();
    await writeFile(join(d.root, "youtube-topics.json"), JSON.stringify(["Earthrise: The Apollo 8 Photo", "Mimas"]));
    await runDailyPipeline(d);
    const first = topicCalls(d)[0];
    expect(first.user).toContain("Earthrise: The Apollo 8 Photo");
    expect(first.user).toContain("Mimas");
  });

  it("gives up after 5 rule-breaking topics and lists why", async () => {
    const d = await deps();
    await writeFile(join(d.root, "history.json"), JSON.stringify([{ date: "2026-11-20", category: "solar_system", title: "x", status: "published", mediaId: "M0" }]));
    const err = await runDailyPipeline(d).catch((e) => e);
    expect(err.message).toContain("No usable topic after 5 tries");
    expect(err.message).toContain("same category as yesterday");
    expect(topicCalls(d)).toHaveLength(5);
  });

  it("does not offer APOD again after its image turned out too small", async () => {
    const d = await deps();
    (d.nasa.apod as any).mockResolvedValue({ date: "2026-11-21", title: "Tiny Nebula", explanation: "x".repeat(300), url: "https://apod/small.jpg", media_type: "image" });
    let n = 0;
    (d.askJson as any).mockImplementation(async ({ schema }: any) => {
      const keys = Object.keys(schema.shape);
      if (keys.includes("searchQueryEn")) {
        n++;
        return n === 1
          ? { category: "apod", title: "A small nebula", searchQueryEn: "nebula", useApod: true }
          : { category: "solar_system", title: "Saturn", searchQueryEn: "saturn", useApod: false };
      }
      if (keys.includes("subject")) return content;
      if (keys.includes("badPictureScenes")) return { problems: [], coverPictureBad: false, badPictureScenes: [] };
      if (keys.includes("choices")) return { choices: [] };
      return { supported: true, unsupported: [] };
    });
    (d as any).sizeOf = (b: Buffer) => (b.toString() === "apod" ? { width: 600, height: 400 } : { width: 2000, height: 2000 });
    (d.nasa.download as any).mockImplementation(async (u: string) => Buffer.from(u.includes("apod") ? "apod" : "img"));
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("prepared");
    const prompts = topicCalls(d).map((a: any) => a.user);
    expect(prompts[0]).toContain("Tiny Nebula");
    expect(prompts[1]).not.toContain("Tiny Nebula");
    expect(prompts[1]).toContain("useApod must be false");
    expect((d.renderReel as any).mock.calls[0][0].image.toString()).toBe("img");
  });

  it("rethrows errors that are not topic rule breaks without retrying", async () => {
    const d = await deps();
    (d.askJson as any).mockRejectedValueOnce(new Error("Claude refused (cyber)"));
    await expect(runDailyPipeline(d)).rejects.toThrow("Claude refused");
    expect(topicCalls(d)).toHaveLength(1);
  });
});

describe("issueBody", () => {
  it("shows the plain title, the review, how to post, the Reel link, the caption, the Shorts text and the source, in that order", () => {
    const body = issueBody({
      content: { title: "A *black* hole", subject: "Sgr A*", scenes: [], caption: "c", hashtags: [] },
      topic: { category: "black_holes", title: "t", searchQueryEn: "q", useApod: false },
      caption: "cap", reelUrl: "https://x/r.mp4", sourceUrl: "https://s",
      review: { problems: [{ frame: 2, detail: "Metin taşıyor" }], coverPictureBad: false, badPictureScenes: [] },
    });
    expect(body.startsWith("**A black hole** · Kara Delikler")).toBe(true);
    expect(body).toContain("Kare 1 kapak");
    expect(body).toContain("son kare kapanış");
    const order = ["Kare 1 kapak", "Kare 2: Metin taşıyor", "### Nasıl paylaşılır", "1. Aşağıdaki linkten videoyu telefona indir.",
      "2. Instagram → + → Reel → videoyu seç.", "3. İstersen müzik ekle.", "4. Caption'ı kopyalayıp yapıştır → Paylaş.",
      "5. Paylaştıktan sonra bu issue'yu kapat.", "### Reel", "[🎬 Reel videosunu indir](https://x/r.mp4)", "### Caption", "### YouTube Shorts", "Başlık:", "```text\nA black hole\n```", "Açıklama:", "#Shorts", "Kaynak: https://s"];
    const at = order.map((t) => body.indexOf(t));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    expect(body).not.toContain("Kartlar");
  });
});

describe("runDailyPipeline frame review", () => {
  const isReview = (a: any) => Object.keys(a.schema.shape).includes("badPictureScenes");

  it("replaces the picture of a scene the reviewer rejects, renders, extracts and reviews again", async () => {
    const d = await deps();
    let reviews = 0;
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      if (!isReview(a)) return base(a);
      reviews++;
      return reviews === 1
        ? { problems: [{ frame: 3, detail: "Görsel alanı boş" }], coverPictureBad: false, badPictureScenes: [2, 0, 9] }
        : { problems: [], coverPictureBad: false, badPictureScenes: [] };
    });
    await runDailyPipeline(d);
    expect(d.renderReel).toHaveBeenCalledTimes(2);
    expect(d.extractFrames).toHaveBeenCalledTimes(2);
    expect(reviews).toBe(2);
    // Only scene 2 (index 1) gets a replacement: the editor's next option, here the whole cover picture.
    expect((d.renderReel as any).mock.calls[0][0].slidePictures.map((p: any) => p.kind)).toEqual(["detail", "detail"]);
    expect((d.renderReel as any).mock.calls[1][0].slidePictures.map((p: any) => p.kind)).toEqual(["detail", "whole"]);
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("sorun bulunmadı");
  });

  it("switches to the next NASA item for the same topic when the picture itself is defective", async () => {
    const d = await deps();
    (d.nasa.search as any).mockImplementation(async () => [
      { nasaId: "BAD", title: "t", description: "x".repeat(250), center: "JPL", assetManifestUrl: "m1" },
      { nasaId: "GOOD", title: "t", description: "y".repeat(250), center: "GSFC", assetManifestUrl: "m2" },
    ]);
    let reviews = 0;
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      if (!isReview(a)) return base(a);
      reviews++;
      return reviews === 1
        ? { problems: [{ frame: 1, detail: "Görselde siyah blok var" }], coverPictureBad: true, badPictureScenes: [2] }
        : { problems: [], coverPictureBad: false, badPictureScenes: [] };
    });
    await runDailyPipeline(d);
    expect(d.renderReel).toHaveBeenCalledTimes(2);
    expect((d.renderReel as any).mock.calls[1][0].credit).toBe("NASA/GSFC");
    const json = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(json.source.sourceUrl).toBe("https://images.nasa.gov/details/GOOD");
  });

  it("moves to another topic when no clean picture exists for the first one", async () => {
    const d = await deps();
    let reviews = 0;
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      if (!isReview(a)) return base(a);
      reviews++;
      return reviews === 1
        ? { problems: [{ frame: 1, detail: "Kapak bir diyagram" }], coverPictureBad: true, badPictureScenes: [] }
        : { problems: [], coverPictureBad: false, badPictureScenes: [] };
    });
    await runDailyPipeline(d);
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history[0].title).toBe("Saturn 2");
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("sorun bulunmadı");
  });

  it("prepares nothing when every topic's picture is flawed: no issue, no history, so a later run tries again", async () => {
    const d = await deps();
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) =>
      isReview(a) ? { problems: [{ frame: 1, detail: "Kapak neredeyse tamamen siyah" }], coverPictureBad: true, badPictureScenes: [] } : base(a));
    const err = await runDailyPipeline(d).catch((e) => e);
    expect(err.message).toContain("No usable topic after 5 tries");
    expect(err.message).toContain("picture flawed");
    expect(d.renderReel).toHaveBeenCalledTimes(5); // one NASA item per topic here, 5 topics
    expect(d.issues!.create).not.toHaveBeenCalled();
    expect(JSON.parse(await readFile(join(d.root, "history.json"), "utf8"))).toEqual([]);
  });

  it("rejects a Reel whose scenes are still bad after their pictures were replaced, and moves on", async () => {
    const d = await deps();
    let reviews = 0;
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      if (!isReview(a)) return base(a);
      reviews++;
      // Topic 1: two empty scenes, still empty after the replacement round. Topic 2: clean.
      return reviews <= 2
        ? { problems: [{ frame: 2, detail: "Sahne siyah" }, { frame: 3, detail: "Sahne siyah" }], coverPictureBad: false, badPictureScenes: [1, 2] }
        : { problems: [], coverPictureBad: false, badPictureScenes: [] };
    });
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    expect(JSON.parse(await readFile(join(d.root, "history.json"), "utf8"))[0].title).toBe("Saturn 2");
  });

  it("keeps a Reel with one weak scene left, reporting it in the issue", async () => {
    const d = await deps();
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) =>
      isReview(a) ? { problems: [{ frame: 3, detail: "Görsel biraz bulanık" }], coverPictureBad: false, badPictureScenes: [2] } : base(a));
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("Kare 3: Görsel biraz bulanık");
  });

  it("puts the reviewer's notes at the top of the issue", async () => {
    const d = await deps();
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) =>
      isReview(a) ? { problems: [{ frame: 3, detail: "Metin görselin üstüne taşıyor" }], coverPictureBad: false, badPictureScenes: [] } : base(a));
    await runDailyPipeline(d);
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("Kare 3: Metin görselin üstüne taşıyor");
    expect(body.indexOf("kontrol notları")).toBeLessThan(body.indexOf("### Reel"));
    expect(d.renderReel).toHaveBeenCalledTimes(1);
  });

  it("still prepares the post when the review itself fails, and says so", async () => {
    const d = await deps();
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      if (isReview(a)) throw new Error("Claude failed (api_error)");
      return base(a);
    });
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("kontrol yapılamadı");
  });

  it("reviews stills taken at the plan's frame times, and lets the reviewer read only the frames folder", async () => {
    const d = await deps({ dryRun: true } as any);
    await runDailyPipeline(d);
    const [video, frames, dir] = (d.extractFrames as any).mock.calls[0];
    expect(video).toBe(join(d.root, "posts/2026-11-21/reel.mp4"));
    expect(dir).toBe(join(d.root, "posts/2026-11-21/frames"));
    expect(frames.map((f: any) => f.what)).toEqual(["cover", "scene", "scene", "closing"]);
    const call = (d.askJson as any).mock.calls.map((c: any) => c[0]).find(isReview);
    expect(call.readDirs).toEqual([join(d.root, "posts/2026-11-21/frames")]);
    expect(call.user).toContain("frame-1.jpg");
  });
});

describe("runDailyPipeline scene pictures", () => {
  it("gives a scene the NASA picture the editor picked, with its credit in the scene and in the caption", async () => {
    const d = await deps();
    const withQueries = { ...content, scenes: [{ label: "A", lines: ["Line a"], imageQueriesEn: ["voyager family portrait"] }, { label: "B", lines: ["Line b"] }] };
    (d.nasa.search as any).mockImplementation(async (q: string) =>
      q === "voyager family portrait"
        ? [{ nasaId: "PIA23681", title: "Voyager 1 Perspective for Family Portrait", description: "Simulated view", center: "JPL", credit: "NASA/JPL-Caltech", assetManifestUrl: "m-portrait" }]
        : [{ nasaId: "N1", title: "t", description: "x".repeat(250), center: "JPL", assetManifestUrl: "m" }]);
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      const keys = Object.keys(a.schema.shape);
      if (keys.includes("subject")) return withQueries;
      if (keys.includes("choices")) {
        expect(a.user).toContain("candidate PIA23681: Voyager 1 Perspective for Family Portrait");
        return { choices: [{ scene: 1, picks: ["PIA23681"], reason: "Family portrait view" }, { scene: 2, picks: ["cover-whole"], reason: "empty photo" }] };
      }
      return base(a);
    });
    await runDailyPipeline(d);
    const pics = (d.renderReel as any).mock.calls[0][0].slidePictures;
    expect(pics[0]).toMatchObject({ kind: "own", credit: "NASA/JPL-Caltech" });
    expect(pics[1]).toEqual({ kind: "whole" });
    expect(d.nasa.assetUrls).toHaveBeenCalledWith("m-portrait");
    const caption = await readFile(join(d.root, "posts/2026-11-21/caption.txt"), "utf8");
    expect(caption).toContain("📷 NASA/JPL · NASA/JPL-Caltech");
    const json = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(json.slidePictures[0]).toMatchObject({ pick: "PIA23681", sourceUrl: "https://images.nasa.gov/details/PIA23681" });
  });
});

describe("runDailyPipeline text failures", () => {
  it("moves to another topic when the text fails the fact check three times", async () => {
    const d = await deps();
    let topics = 0;
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      const keys = Object.keys(a.schema.shape);
      if (keys.includes("searchQueryEn")) topics++;
      if (keys.includes("unsupported")) return topics === 1 ? { supported: false, unsupported: ["En ilginç dünya"] } : { supported: true, unsupported: [] };
      return base(a);
    });
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    expect(JSON.parse(await readFile(join(d.root, "history.json"), "utf8"))[0].title).toBe("Saturn 2");
  });

  it("fails the day only when every topic's text fails", async () => {
    const d = await deps();
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) =>
      Object.keys(a.schema.shape).includes("unsupported") ? { supported: false, unsupported: ["x"] } : base(a));
    const err = await runDailyPipeline(d).catch((e) => e);
    expect(err.message).toContain("No usable topic after 5 tries");
    expect(err.message).toContain("text failed the checks");
  });
});

describe("runDailyPipeline recent news", () => {
  const article = {
    title: "NASA’s Roman Reveals Milky Way Heart", link: "https://science.nasa.gov/roman/mw/",
    published: new Date("2026-11-20T15:00:00Z"), categories: ["Astrophysics"], summary: "300 million stars.",
    html: `<p>${"Roman stitched 28 fields of view into a mosaic of 300 million stars. ".repeat(5)}</p>
<figure><img src="https://assets.science.nasa.gov/dynamicimage/assets/science/rst/mw.jpg?w=1024"/><figcaption>Credit: NASA, STScI</figcaption></figure>`,
  };
  const newsTopic = { category: "stars_galaxies", title: "The Milky Way's heart", searchQueryEn: "milky way", useApod: false, newsUrl: article.link };

  it("makes the day's post from a chosen news article", async () => {
    const d = await deps({ news: vi.fn(async () => [article]) } as any);
    const base = d.askJson as any;
    d.askJson = vi.fn(async (a: any) => (Object.keys(a.schema.shape).includes("searchQueryEn") ? newsTopic : base(a))) as any;
    await runDailyPipeline(d);
    const saved = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(saved.topic.newsUrl).toBe(article.link);
    expect(saved.source.sourceUrl).toBe(article.link);
    expect(saved.source.credit).toBe("NASA, STScI");
    expect(saved.source.imageUrl).toBe("https://assets.science.nasa.gov/dynamicimage/assets/science/rst/mw.jpg?w=2400");
    expect(d.nasa.download).toHaveBeenCalledWith("https://assets.science.nasa.gov/dynamicimage/assets/science/rst/mw.jpg?w=2400");
    const topicCall = (d.askJson as any).mock.calls.map((c: any) => c[0]).find((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn"));
    expect(topicCall.user).toContain("link: https://science.nasa.gov/roman/mw/");
  });

  it("does not offer a news item again after it failed, and falls back to a timeless topic", async () => {
    const d = await deps({ news: vi.fn(async () => [article]), sizeOf: (b: Buffer) => (b.toString() === "img" ? { width: 2000, height: 2000 } : { width: 100, height: 100 }) } as any);
    d.nasa.download = vi.fn(async (u: string) => (u.includes("mw.jpg") ? Buffer.from("tiny") : Buffer.from("img"))) as any;
    const base = d.askJson as any;
    let topicCalls = 0;
    d.askJson = vi.fn(async (a: any) => {
      if (!Object.keys(a.schema.shape).includes("searchQueryEn")) return base(a);
      topicCalls++;
      return topicCalls === 1 ? newsTopic : { category: "solar_system", title: "Saturn", searchQueryEn: "saturn", useApod: false, newsUrl: null };
    }) as any;
    await runDailyPipeline(d);
    const calls = (d.askJson as any).mock.calls.map((c: any) => c[0]).filter((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn"));
    expect(calls[1].user).toContain("No recent NASA news today");
    const saved = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(saved.topic.title).toBe("Saturn");
  });

  const newsDeps = async (over: Partial<PipelineDeps> = {}) => {
    const d = await deps({ news: vi.fn(async () => [article]), ...over } as any);
    const base = d.askJson as any;
    d.askJson = vi.fn(async (a: any) => (Object.keys(a.schema.shape).includes("searchQueryEn") ? newsTopic : base(a))) as any;
    return d;
  };

  it("records the news link in a prepared post's history entry", async () => {
    const d = await newsDeps();
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history[0]).toMatchObject({ status: "prepared", newsUrl: article.link });
  });

  it("leaves newsUrl out of a timeless post's history entry", async () => {
    const d = await deps();
    await runDailyPipeline(d);
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history[0]).not.toHaveProperty("newsUrl");
  });

  it("does not offer a story already posted on a recent day", async () => {
    const d = await deps({ news: vi.fn(async () => [article]) } as any);
    await writeFile(join(d.root, "history.json"), JSON.stringify([
      { date: "2026-11-20", category: "stars_galaxies", title: "Samanyolu'nun kalbi", status: "prepared", issueUrl: "u", newsUrl: article.link },
    ]));
    await runDailyPipeline(d);
    const topicCall = (d.askJson as any).mock.calls.map((c: any) => c[0]).find((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn"));
    expect(topicCall.user).not.toContain(article.link);
    expect(topicCall.user).toContain("No recent NASA news today");
  });

  it("goes on with a timeless topic when reading the news fails", async () => {
    const d = await deps({ news: vi.fn(async () => { throw new Error("feed down"); }) } as any);
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("feed down"));
  });
});

describe("Reel render failures", () => {
  it("still prepares the post when taking the stills fails, and says the check could not run", async () => {
    const d = await deps({ extractFrames: vi.fn(async () => { throw new Error("ffmpeg: no such file"); }) } as any);
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    expect(d.renderReel).toHaveBeenCalledTimes(1);
    expect(d.releases!.uploadAsset).toHaveBeenCalledTimes(1);
    expect((d.issues!.create as any).mock.calls[0][1]).toContain("kontrol yapılamadı");
  });

  it("fails the day when the Reel cannot be rendered twice", async () => {
    const d = await deps({ renderReel: vi.fn(async () => { throw new Error("ffmpeg missing"); }) } as any);
    await expect(runDailyPipeline(d)).rejects.toThrow(/Reel render failed twice: ffmpeg missing/);
    expect(d.renderReel).toHaveBeenCalledTimes(2);
    expect(d.releases!.uploadAsset).not.toHaveBeenCalled();
    expect(d.issues!.create).not.toHaveBeenCalled();
  });

  it("goes on when the second render attempt works", async () => {
    const d = await deps();
    const ok = (d.renderReel as any).getMockImplementation();
    (d.renderReel as any).mockImplementationOnce(async () => { throw new Error("chrome crashed"); }).mockImplementation(ok);
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    expect(d.renderReel).toHaveBeenCalledTimes(2);
  });
});
