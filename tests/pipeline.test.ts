import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueBody, runDailyPipeline, type PipelineDeps } from "../src/pipeline.js";

const NOW = new Date("2026-11-21T16:00:00Z"); // 19:00 Istanbul
const content = { title: "Başlık *x*", slides: [{ body: "a" }, { body: "b" }], caption: "c", hashtags: ["uzay", "a", "b", "c", "d", "e", "f", "g"] };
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
      return { category: "solar_system", titleTr: `Satürn ${topicCalls}`, searchQueryEn: "saturn", useApod: false };
    }
    if (keys.includes("slides")) return content;
    if (keys.includes("badPictureCards")) return { problems: [], coverPictureBad: false, badPictureCards: [] };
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
    publishMode: "instagram",
    instagram: { publishCarousel: vi.fn(async () => ({ mediaId: "M1", permalink: "https://ig/p" })), refreshToken: vi.fn() },
    issues: { create: vi.fn(async () => ({ url: "https://github.com/mcozcn/finducosmos/issues/7", number: 7 })) },
    render: vi.fn(async (_i: any, dir: string) => [join(dir, "01.jpg"), join(dir, "02.jpg"), join(dir, "03.jpg"), join(dir, "04.jpg")]),
    git: { commitAndPush: vi.fn(() => "abc123"), rawUrl: (r: string, s: string, p: string) => `https://raw/${r}/${s}/${p}`, waitForUrl: vi.fn(async () => {}) },
    repo: "mcozcn/finducosmos",
    now: NOW,
    root,
    dryRun: false,
    news: vi.fn(async () => []),
    ...over,
  } as any;
}

describe("runDailyPipeline", () => {
  it("publishes and records history", async () => {
    const d = await deps();
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("published");
    expect(d.instagram!.publishCarousel).toHaveBeenCalledWith(
      ["https://raw/mcozcn/finducosmos/abc123/posts/2026-11-21/01.jpg", "https://raw/mcozcn/finducosmos/abc123/posts/2026-11-21/02.jpg",
       "https://raw/mcozcn/finducosmos/abc123/posts/2026-11-21/03.jpg", "https://raw/mcozcn/finducosmos/abc123/posts/2026-11-21/04.jpg"],
      expect.stringContaining("#uzay"),
    );
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history).toEqual([{ date: "2026-11-21", category: "solar_system", title: "Satürn 1", status: "published", mediaId: "M1", permalink: "https://ig/p" }]);
    expect(d.git.commitAndPush).toHaveBeenCalledTimes(2); // images, then history
    const contentJson = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(contentJson.source.sourceUrl).toBe("https://images.nasa.gov/details/N1");
    expect(contentJson.verification).toEqual({ supported: true, unsupported: [], attempts: 1 });
    const wait = (d.git.waitForUrl as any).mock;
    expect(wait.calls).toHaveLength(4);
    const publishOrder = (d.instagram!.publishCarousel as any).mock.invocationCallOrder[0];
    for (const o of wait.invocationCallOrder) expect(o).toBeLessThan(publishOrder);
  });

  it("logs a ::error:: annotation and rethrows when the history push fails after publishing", async () => {
    const d = await deps();
    (d.git.commitAndPush as any).mockReturnValueOnce("abc123").mockImplementationOnce(() => { throw new Error("push rejected"); });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(runDailyPipeline(d)).rejects.toThrow("push rejected");
    expect(d.instagram!.publishCarousel).toHaveBeenCalledTimes(1);
    const logged = errSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(logged).toContain("::error::");
    expect(logged).toContain("M1");
    errSpy.mockRestore();
  });

  it("logs 'Publish outcome unknown' and rethrows when publishCarousel fails at the publish stage", async () => {
    const d = await deps();
    (d.instagram!.publishCarousel as any).mockRejectedValueOnce(Object.assign(new Error("Instagram publish: HTTP 502 (creation car)"), { stage: "publish" }));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(runDailyPipeline(d)).rejects.toThrow("HTTP 502");
    const logged = errSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(logged).toContain("::error::Publish outcome unknown for 2026-11-21");
    errSpy.mockRestore();
  });

  it("does not log publish-unknown for earlier-stage failures", async () => {
    const d = await deps();
    (d.instagram!.publishCarousel as any).mockRejectedValueOnce(new Error("create item failed"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(runDailyPipeline(d)).rejects.toThrow("create item");
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("does not offer an APOD that carries a copyright", async () => {
    const d = await deps();
    (d.nasa.apod as any).mockResolvedValue({ date: "2026-11-21", title: "Owned", explanation: "", url: "u", media_type: "image", copyright: "Some Photographer" });
    await runDailyPipeline(d);
    const prompt = (d.askJson as any).mock.calls.map((c: any) => c[0]).find((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn")).user;
    expect(prompt).not.toContain("Owned");
  });

  it("skips when today is already published", async () => {
    const d = await deps();
    await writeFile(join(d.root, "history.json"), JSON.stringify([{ date: "2026-11-21", category: "apod", title: "x", status: "published", mediaId: "M0" }]));
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("skipped");
    expect(d.git.commitAndPush).not.toHaveBeenCalled();
    expect(d.instagram!.publishCarousel).not.toHaveBeenCalled();
  });

  it("dry run still renders when today is already done", async () => {
    const d = await deps({ dryRun: true });
    const done = JSON.stringify([{ date: "2026-11-21", category: "apod", title: "x", status: "prepared", issueUrl: "u" }]);
    await writeFile(join(d.root, "history.json"), done);
    expect((await runDailyPipeline(d)).status).toBe("dry_run");
    expect(await readFile(join(d.root, "history.json"), "utf8")).toBe(done);
  });

  it("dry run renders but never pushes or publishes", async () => {
    const d = await deps({ dryRun: true });
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("dry_run");
    expect(r.files).toHaveLength(4);
    expect(d.git.commitAndPush).not.toHaveBeenCalled();
    expect(d.instagram!.publishCarousel).not.toHaveBeenCalled();
    expect(await readFile(join(d.root, "history.json"), "utf8")).toBe("[]");
  });

  it("tries another topic when NASA has text but no big enough image", async () => {
    const d = await deps({ sizeOf: () => ({ width: 500, height: 500 }) } as any);
    const err = await runDailyPipeline(d).catch((e) => e);
    expect(err.message).toContain("no NASA text or image");
    expect(d.nasa.search).toHaveBeenCalledTimes(3);
    expect(d.render).not.toHaveBeenCalled();
  });

  it("tries a new topic when NASA has no source text, up to 3 times", async () => {
    const d = await deps();
    (d.nasa.search as any).mockResolvedValue([]);
    await expect(runDailyPipeline(d)).rejects.toThrow("No usable topic after 3 tries");
    expect(d.nasa.search).toHaveBeenCalledTimes(3);
    const topicPrompts = (d.askJson as any).mock.calls.map((c: any) => c[0]).filter((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn")).map((a: any) => a.user);
    expect(topicPrompts[1]).toContain("Satürn 1");
  });
});

describe("runDailyPipeline topic retries", () => {
  const topicCalls = (d: PipelineDeps) =>
    (d.askJson as any).mock.calls.map((c: any) => c[0]).filter((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn"));

  it("asks for another topic when the model repeats a recent title, and excludes it", async () => {
    const d = await deps();
    await writeFile(join(d.root, "history.json"), JSON.stringify([{ date: "2026-11-20", category: "scale", title: "Satürn 1", status: "published", mediaId: "M0" }]));
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("published");
    const prompts = topicCalls(d);
    expect(prompts).toHaveLength(2);
    expect(JSON.parse(await readFile(join(d.root, "history.json"), "utf8")).at(-1).title).toBe("Satürn 2");
  });

  it("gives up after 3 rule-breaking topics and lists why", async () => {
    const d = await deps();
    await writeFile(join(d.root, "history.json"), JSON.stringify([{ date: "2026-11-20", category: "solar_system", title: "x", status: "published", mediaId: "M0" }]));
    const err = await runDailyPipeline(d).catch((e) => e);
    expect(err.message).toContain("No usable topic after 3 tries");
    expect(err.message).toContain("same category as yesterday");
    expect(topicCalls(d)).toHaveLength(3);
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
          ? { category: "apod", titleTr: "Minik Bulutsu", searchQueryEn: "nebula", useApod: true }
          : { category: "solar_system", titleTr: "Satürn", searchQueryEn: "saturn", useApod: false };
      }
      if (keys.includes("slides")) return content;
      if (keys.includes("badPictureCards")) return { problems: [], coverPictureBad: false, badPictureCards: [] };
    if (keys.includes("choices")) return { choices: [] };
      return { supported: true, unsupported: [] };
    });
    (d as any).sizeOf = (b: Buffer) => (b.toString() === "apod" ? { width: 600, height: 400 } : { width: 2000, height: 2000 });
    (d.nasa.download as any).mockImplementation(async (u: string) => Buffer.from(u.includes("apod") ? "apod" : "img"));
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("published");
    const prompts = topicCalls(d).map((a: any) => a.user);
    expect(prompts[0]).toContain("Tiny Nebula");
    expect(prompts[1]).not.toContain("Tiny Nebula");
    expect(prompts[1]).toContain("useApod must be false");
    expect((d.render as any).mock.calls[0][0].image.toString()).toBe("img");
  });

  it("rethrows errors that are not topic rule breaks without retrying", async () => {
    const d = await deps();
    (d.askJson as any).mockRejectedValueOnce(new Error("Claude refused (cyber)"));
    await expect(runDailyPipeline(d)).rejects.toThrow("Claude refused");
    expect(topicCalls(d)).toHaveLength(1);
  });
});

describe("runDailyPipeline manual mode", () => {
  it("commits the cards and caption, opens an issue, records the day as prepared, never touches Instagram", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    const r = await runDailyPipeline(d);
    expect(r).toMatchObject({ status: "prepared", issueUrl: "https://github.com/mcozcn/finducosmos/issues/7" });
    expect(d.instagram!.publishCarousel).not.toHaveBeenCalled();
    const [paths] = (d.git.commitAndPush as any).mock.calls[0];
    expect(paths).toContain("posts/2026-11-21/caption.txt");
    const [title, body] = (d.issues!.create as any).mock.calls[0];
    expect(title).toContain("2026-11-21");
    expect(title).toContain("Satürn 1");
    expect(body).toContain("![Kart 1](https://raw/mcozcn/finducosmos/abc123/posts/2026-11-21/01.jpg)");
    expect(body).toContain("![Kart 4](https://raw/mcozcn/finducosmos/abc123/posts/2026-11-21/04.jpg)");
    expect(body).toContain("```text");
    expect(body).toContain("#uzay");
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history).toEqual([{ date: "2026-11-21", category: "solar_system", title: "Satürn 1", status: "prepared", issueUrl: "https://github.com/mcozcn/finducosmos/issues/7" }]);
    const order = (d.issues!.create as any).mock.invocationCallOrder[0];
    for (const o of (d.git.waitForUrl as any).mock.invocationCallOrder) expect(o).toBeLessThan(order);
  });

  it("skips a day that is already prepared", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    await writeFile(join(d.root, "history.json"), JSON.stringify([{ date: "2026-11-21", category: "apod", title: "x", status: "prepared", issueUrl: "u" }]));
    expect((await runDailyPipeline(d)).status).toBe("skipped");
    expect(d.issues!.create).not.toHaveBeenCalled();
  });

  it("writes caption.txt in a dry run and opens no issue", async () => {
    const d = await deps({ publishMode: "manual", dryRun: true } as any);
    await runDailyPipeline(d);
    expect(await readFile(join(d.root, "posts/2026-11-21/caption.txt"), "utf8")).toContain("#uzay");
    expect(d.issues!.create).not.toHaveBeenCalled();
  });

  it("shows the plain title and category label in the issue", () => {
    const body = issueBody({ content: { title: "Bir *kara* delik", slides: [], caption: "c", hashtags: [] }, topic: { category: "black_holes", titleTr: "t", searchQueryEn: "q", useApod: false }, caption: "c", urls: ["u1", "u2"], sourceUrl: "s" });
    expect(body).toContain("**Bir kara delik** · Kara Delikler");
    expect(body).toContain("2 kartı sırayla kaydet");
  });
});

describe("runDailyPipeline card review", () => {
  const isReview = (a: any) => Object.keys(a.schema.shape).includes("badPictureCards");

  it("shows the whole picture on an info card whose crop the reviewer rejects, and renders again", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    let reviews = 0;
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      if (!isReview(a)) return base(a);
      reviews++;
      return reviews === 1 ? { problems: [{ card: 3, detail: "Görsel alanı boş" }], badPictureCards: [3, 1, 9] } : { problems: [], badPictureCards: [] };
    });
    await runDailyPipeline(d);
    expect(d.render).toHaveBeenCalledTimes(2);
    expect((d.render as any).mock.calls[1][0].slidePictures.map((p: any) => p.kind)).toEqual(["detail", "whole"]);
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("sorun bulunmadı");
  });

  it("switches to the next NASA item for the same topic when the picture itself is defective", async () => {
    const d = await deps({ publishMode: "manual" } as any);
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
        ? { problems: [{ card: 1, detail: "Görselde siyah blok var" }], coverPictureBad: true, badPictureCards: [2] }
        : { problems: [], coverPictureBad: false, badPictureCards: [] };
    });
    await runDailyPipeline(d);
    expect(d.render).toHaveBeenCalledTimes(2);
    expect((d.render as any).mock.calls[1][0].credit).toBe("NASA/GSFC");
    const json = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(json.source.sourceUrl).toBe("https://images.nasa.gov/details/GOOD");
  });

  it("moves to another topic when no clean picture exists for the first one", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    let reviews = 0;
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      if (!isReview(a)) return base(a);
      reviews++;
      return reviews === 1
        ? { problems: [{ card: 1, detail: "Kapak bir diyagram" }], coverPictureBad: true, badPictureCards: [] }
        : { problems: [], coverPictureBad: false, badPictureCards: [] };
    });
    await runDailyPipeline(d);
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history[0].title).toBe("Satürn 2");
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("sorun bulunmadı");
  });

  it("falls back to the first attempt, re-rendered, with the notes when every topic's picture is flawed", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) =>
      isReview(a) ? { problems: [{ card: 1, detail: "Görselde siyah blok var" }], coverPictureBad: true, badPictureCards: [] } : base(a));
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    expect(JSON.parse(await readFile(join(d.root, "history.json"), "utf8"))[0].title).toBe("Satürn 1");
    expect(d.render).toHaveBeenCalledTimes(4); // 3 topics + the fallback rendered again
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("Kart 1: Görselde siyah blok var");
  });

  it("keeps the first picture and reports it when no other NASA item exists", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) =>
      isReview(a) ? { problems: [{ card: 1, detail: "Görselde siyah blok var" }], coverPictureBad: true, badPictureCards: [] } : base(a));
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("Kart 1: Görselde siyah blok var");
  });

  it("puts the reviewer's notes at the top of the issue", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) =>
      isReview(a) ? { problems: [{ card: 3, detail: "Metin görselin üstüne taşıyor" }], coverPictureBad: false, badPictureCards: [] } : base(a));
    await runDailyPipeline(d);
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("Kart 3: Metin görselin üstüne taşıyor");
    expect(body.indexOf("kontrol notları")).toBeLessThan(body.indexOf("### Kartlar"));
    expect(d.render).toHaveBeenCalledTimes(1);
  });

  it("still prepares the post when the review itself fails, and says so", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      if (isReview(a)) throw new Error("Claude failed (api_error)");
      return base(a);
    });
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    const [, body] = (d.issues!.create as any).mock.calls[0];
    expect(body).toContain("kontrol yapılamadı");
  });

  it("lets the reviewer read only the day's folder", async () => {
    const d = await deps({ dryRun: true } as any);
    await runDailyPipeline(d);
    const call = (d.askJson as any).mock.calls.map((c: any) => c[0]).find(isReview);
    expect(call.readDirs).toEqual([join(d.root, "posts/2026-11-21")]);
    expect(call.user).toContain("01.jpg");
  });
});

describe("runDailyPipeline slide pictures", () => {
  it("gives a slide the NASA picture the editor picked, with its credit on the card and in the caption", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    const withQueries = { ...content, slides: [{ body: "a", imageQueriesEn: ["voyager family portrait"] }, { body: "b" }] };
    (d.nasa.search as any).mockImplementation(async (q: string) =>
      q === "voyager family portrait"
        ? [{ nasaId: "PIA23681", title: "Voyager 1 Perspective for Family Portrait", description: "Simulated view", center: "JPL", credit: "NASA/JPL-Caltech", assetManifestUrl: "m-portrait" }]
        : [{ nasaId: "N1", title: "t", description: "x".repeat(250), center: "JPL", assetManifestUrl: "m" }]);
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      const keys = Object.keys(a.schema.shape);
      if (keys.includes("slides")) return withQueries;
      if (keys.includes("choices")) {
        expect(a.user).toContain("candidate PIA23681: Voyager 1 Perspective for Family Portrait");
        return { choices: [{ slide: 1, picks: ["PIA23681"], reason: "Aile portresi bakış açısı" }, { slide: 2, picks: ["cover-whole"], reason: "boş fotoğraf" }] };
      }
      return base(a);
    });
    await runDailyPipeline(d);
    const pics = (d.render as any).mock.calls[0][0].slidePictures;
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
    const d = await deps({ publishMode: "manual" } as any);
    let topics = 0;
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) => {
      const keys = Object.keys(a.schema.shape);
      if (keys.includes("searchQueryEn")) topics++;
      if (keys.includes("unsupported")) return topics === 1 ? { supported: false, unsupported: ["En ilginç dünya"] } : { supported: true, unsupported: [] };
      return base(a);
    });
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    expect(JSON.parse(await readFile(join(d.root, "history.json"), "utf8"))[0].title).toBe("Satürn 2");
  });

  it("fails the day only when every topic's text fails", async () => {
    const d = await deps({ publishMode: "manual" } as any);
    const base = (d.askJson as any).getMockImplementation();
    (d.askJson as any).mockImplementation(async (a: any) =>
      Object.keys(a.schema.shape).includes("unsupported") ? { supported: false, unsupported: ["x"] } : base(a));
    const err = await runDailyPipeline(d).catch((e) => e);
    expect(err.message).toContain("No usable topic after 3 tries");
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
  const newsTopic = { category: "stars_galaxies", titleTr: "Samanyolu'nun kalbi", searchQueryEn: "milky way", useApod: false, newsUrl: article.link };

  it("makes the day's post from a chosen news article", async () => {
    const d = await deps({ news: vi.fn(async () => [article]) } as any);
    const base = d.askJson as any;
    d.askJson = vi.fn(async (a: any) => (Object.keys(a.schema.shape).includes("searchQueryEn") ? newsTopic : base(a))) as any;
    await runDailyPipeline(d);
    const saved = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(saved.topic.newsUrl).toBe(article.link);
    expect(saved.source.sourceUrl).toBe(article.link);
    expect(saved.source.credit).toBe("NASA, STScI");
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
      return topicCalls === 1 ? newsTopic : { category: "solar_system", titleTr: "Satürn", searchQueryEn: "saturn", useApod: false, newsUrl: null };
    }) as any;
    await runDailyPipeline(d);
    const calls = (d.askJson as any).mock.calls.map((c: any) => c[0]).filter((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn"));
    expect(calls[1].user).toContain("No recent NASA news today");
    const saved = JSON.parse(await readFile(join(d.root, "posts/2026-11-21/content.json"), "utf8"));
    expect(saved.topic.titleTr).toBe("Satürn");
  });

  const newsDeps = async (over: Partial<PipelineDeps> = {}) => {
    const d = await deps({ news: vi.fn(async () => [article]), ...over } as any);
    const base = d.askJson as any;
    d.askJson = vi.fn(async (a: any) => (Object.keys(a.schema.shape).includes("searchQueryEn") ? newsTopic : base(a))) as any;
    return d;
  };

  it("records the news link in a prepared post's history entry", async () => {
    const d = await newsDeps({ publishMode: "manual" } as any);
    expect((await runDailyPipeline(d)).status).toBe("prepared");
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history[0]).toMatchObject({ status: "prepared", newsUrl: article.link });
  });

  it("records the news link in a published post's history entry", async () => {
    const d = await newsDeps();
    expect((await runDailyPipeline(d)).status).toBe("published");
    const history = JSON.parse(await readFile(join(d.root, "history.json"), "utf8"));
    expect(history[0]).toMatchObject({ status: "published", newsUrl: article.link });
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
      { date: "2026-11-20", category: "stars_galaxies", title: "Samanyolu'nun kalbi", status: "published", mediaId: "M0", newsUrl: article.link },
    ]));
    await runDailyPipeline(d);
    const topicCall = (d.askJson as any).mock.calls.map((c: any) => c[0]).find((a: any) => Object.keys(a.schema.shape).includes("searchQueryEn"));
    expect(topicCall.user).not.toContain(article.link);
    expect(topicCall.user).toContain("No recent NASA news today");
  });

  it("goes on with a timeless topic when reading the news fails", async () => {
    const d = await deps({ news: vi.fn(async () => { throw new Error("feed down"); }) } as any);
    expect((await runDailyPipeline(d)).status).toBe("published");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("feed down"));
  });
});

describe("Reel", () => {
  const reelUrl = "https://github.com/mcozcn/finducosmos/releases/download/reels/reel-2026-11-21.mp4";
  const reelDeps = (over: any = {}) => deps({
    publishMode: "manual",
    renderReel: vi.fn(async (_i: any, dir: string) => join(dir, "reel.mp4")),
    releases: { uploadAsset: vi.fn(async () => reelUrl) },
    ...over,
  } as any);

  it("uploads the video and links it in the issue", async () => {
    const d: any = await reelDeps();
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("prepared");
    expect(d.renderReel.mock.calls[0][0]).toMatchObject({ category: "solar_system", content: { title: "Başlık *x*" } });
    expect(d.releases.uploadAsset).toHaveBeenCalledWith("reel-2026-11-21.mp4", expect.stringMatching(/reel\.mp4$/));
    const body = d.issues.create.mock.calls[0][1];
    expect(body).toContain("### Reel");
    expect(body).toContain(`[🎬 Reel videosunu indir](${reelUrl})`);
  });

  it("still prepares the carousel when the Reel fails, with a warning", async () => {
    const d: any = await reelDeps({ renderReel: vi.fn(async () => { throw new Error("ffmpeg missing"); }) });
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("prepared");
    expect(d.releases.uploadAsset).not.toHaveBeenCalled();
    expect(d.issues.create.mock.calls[0][1]).toContain("> ⚠️ Reel üretilemedi: video üretilemedi (ffmpeg missing). Carousel'i her zamanki gibi paylaşabilirsin.");
  });

  it("warns when the upload fails", async () => {
    const d: any = await reelDeps({ releases: { uploadAsset: vi.fn(async () => { throw new Error("HTTP 500"); }) } });
    await runDailyPipeline(d);
    expect(d.issues.create.mock.calls[0][1]).toContain("Reel üretilemedi: video yüklenemedi (HTTP 500)");
  });

  it("survives a render that rejects with a non-Error", async () => {
    const d: any = await reelDeps({ renderReel: vi.fn(async () => { throw "boom plain"; }) });
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("prepared");
    expect(d.issues.create.mock.calls[0][1]).toContain("Reel üretilemedi: video üretilemedi (boom plain)");
  });

  it("survives an upload that rejects with a non-Error", async () => {
    const d: any = await reelDeps({ releases: { uploadAsset: vi.fn(async () => { throw "upload plain"; }) } });
    const r = await runDailyPipeline(d);
    expect(r.status).toBe("prepared");
    expect(d.issues.create.mock.calls[0][1]).toContain("Reel üretilemedi: video yüklenemedi (upload plain)");
  });

  it("gives up on a render that never settles and still prepares the carousel", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const d: any = await reelDeps({ renderReel: vi.fn(() => new Promise<string>(() => {})) });
      let settled = false;
      const run = runDailyPipeline(d).finally(() => { settled = true; });
      // the pipeline does real async work before the render starts; keep advancing until the 180 s timer has fired
      while (!settled) {
        await vi.advanceTimersByTimeAsync(180_000);
        await new Promise((res) => setImmediate(res));
      }
      const r = await run;
      expect(r.status).toBe("prepared");
      expect(d.issues.create.mock.calls[0][1]).toContain("Reel üretilemedi: video üretilemedi (180 sn içinde bitmedi)");
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders but never uploads in a dry run", async () => {
    const d: any = await reelDeps({ dryRun: true });
    await runDailyPipeline(d);
    expect(d.renderReel).toHaveBeenCalled();
    expect(d.releases.uploadAsset).not.toHaveBeenCalled();
  });

  it("skips the Reel in instagram mode", async () => {
    const d: any = await reelDeps({ publishMode: "instagram" });
    await runDailyPipeline(d);
    expect(d.renderReel).not.toHaveBeenCalled();
  });
});
