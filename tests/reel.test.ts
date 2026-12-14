import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lineSeconds, reelFrameTimes, reelPlan, reelProjectFiles, renderReel, type ReelInput } from "../src/render/reel.js";
import { emphasize, escapeHtml } from "../src/render/text.js";

const img = Buffer.from("img"); // not a real image: sizes fall back to 16:9
const input = (over: Partial<ReelInput> = {}): ReelInput => ({
  content: {
    title: "Title *x*",
    subject: "Crab Nebula · M1",
    scenes: [{ label: "Same mirror", lines: ["One two three four five six seven"] }, { label: "Short", lines: ["Short"] }],
    caption: "c", hashtags: [],
  },
  category: "stars_galaxies",
  credit: "NASA",
  image: img,
  slidePictures: [{ kind: "own", image: img, credit: "ESA" }, { kind: "detail" }],
  ...over,
});

/** Content with one scene per list of lines; labels are "S1", "S2", … */
const withScenes = (...lines: string[][]): ReelInput["content"] =>
  ({ title: "t", subject: "s", scenes: lines.map((l, i) => ({ label: `S${i + 1}`, lines: l })), caption: "c", hashtags: [] });

describe("text helpers", () => {
  it("escapes HTML and turns *word* into <em>", () => {
    expect(escapeHtml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
    expect(emphasize("bir *iki* üç")).toBe("bir <em>iki</em> üç");
    expect(emphasize("<b>*x*</b>")).toBe("&lt;b&gt;<em>x</em>&lt;/b&gt;");
  });
});

describe("reelPlan", () => {
  it("times every line from its word count", () => {
    expect(lineSeconds("Short")).toBe(1.6);
    expect(lineSeconds("One two three four five six seven")).toBeCloseTo(2.7);
    expect(lineSeconds("*vurgu* var")).toBe(1.6);
  });

  it("lays out cover, one scene per content scene and closing", () => {
    const p = reelPlan(input());
    expect(p.cover.duration).toBe(3.5);
    expect(p.scenes.map((s) => [s.start, s.duration])).toEqual([[3.5, 3.2], [6.7, 2.1]]);
    expect(p.scenes[0].lines).toEqual([{ text: "One two three four five six seven", start: 0.5, duration: 2.7 }]);
    expect(p.closing).toEqual({ start: 8.8, duration: 3.5, credit: "NASA · ESA" });
    expect(p.duration).toBe(12.3);
  });

  it("uses each scene's own picture, else the cover", () => {
    const p = reelPlan(input());
    expect(p.scenes[0]).toMatchObject({ picture: "scene-1.jpg", motion: "fit", credit: "ESA", enter: "rise", label: "Same mirror" });
    expect(p.scenes[1]).toMatchObject({ picture: "cover.jpg", motion: "pullback", credit: "NASA", enter: "none", label: "Short" });
    expect(Object.keys(p.pictures).sort()).toEqual(["cover.jpg", "scene-1.jpg"]);
    const whole = reelPlan(input({ slidePictures: [{ kind: "whole" }, { kind: "whole" }] }));
    expect(whole.scenes.map((s) => [s.motion, s.enter])).toEqual([["push", "rise"], ["push", "wipe"]]);
  });

  it("shows each scene's own lines and the subject on the cover", () => {
    const p = reelPlan(input({ content: withScenes(["One.", "Two."]), slidePictures: [] }));
    expect(p.scenes[0].lines.map((l) => l.text)).toEqual(["One.", "Two."]);
    expect(p.cover.subject).toBe("s");
  });

  it("never runs past 45 seconds", () => {
    const long = Array.from({ length: 20 }, (_, i) => `k${i}`).join(" ");
    const p = reelPlan(input({ content: withScenes([long, long, long], [long, long, long], [long, long, long]), slidePictures: [] }));
    expect(p.duration).toBeLessThanOrEqual(45.05);
  });
});

describe("reelFrameTimes", () => {
  it("picks one still for the cover, one per scene inside the scene, and one for the closing", () => {
    const p = reelPlan(input());
    const frames = reelFrameTimes(p);
    expect(frames.map((f) => f.what)).toEqual(["cover", "scene", "scene", "closing"]);
    expect(frames[0].time).toBeLessThanOrEqual(1);
    expect(frames[0].text).toBe("Title x");
    frames.slice(1, -1).forEach((f, i) => {
      const s = p.scenes[i];
      expect(f.scene).toBe(i + 1);
      expect(f.time).toBeGreaterThan(s.start);
      expect(f.time).toBeLessThan(s.start + s.duration);
    });
    // Line starts are scene-relative: scene 1 starts at 3.5, its line at 0.5, plus 0.6 for the line to settle.
    expect(frames[1]).toEqual({ time: 4.6, what: "scene", scene: 1, text: "One two three four five six seven" });
    const closing = frames.at(-1)!;
    expect(closing.time).toBeGreaterThan(p.closing.start);
    expect(closing.time).toBeLessThan(p.closing.start + p.closing.duration);
    expect(closing.text).toBe("closing card");
  });

  it("shows each scene's longest line and stays inside a short scene", () => {
    const p = reelPlan(input({
      content: withScenes(["Short", "This line is the longest one here"]), slidePictures: [],
    }));
    const [, scene] = reelFrameTimes(p);
    expect(scene.text).toBe("This line is the longest one here");
    const s = p.scenes[0];
    expect(scene.time).toBeCloseTo(Math.min(s.start + s.lines[1].start + 0.6, s.start + s.duration - 0.1), 5);
    // A line that starts near the scene end is capped 0.1 s before it.
    const short = { ...p, scenes: [{ ...s, duration: 1, lines: [{ text: "x", start: 0.8, duration: 0.2 }] }] };
    expect(reelFrameTimes(short)[1].time).toBeCloseTo(s.start + 0.9, 5);
  });
});

describe("reelProjectFiles", () => {
  it("sets the text at the bottom, ending just above the credit, sized by the scene's tallest line", () => {
    const files = reelProjectFiles(reelPlan(input({
      content: withScenes(["Short", "This line is long enough to wrap twice"], ["Short"]),
      slidePictures: [],
    })));
    // Tallest line wraps to 2 rows of 76px: ceil(2 × 82.08) + 6 = 171 → top 1690 − 171; the label sits 64px above.
    expect(files["compositions/sahne1.html"]).toContain(".satir { top: 1519px; }");
    expect(files["compositions/sahne1.html"]).toContain(".baslik { top: 1455px; }");
    // One row: ceil(82.08) + 6 = 89 → top 1601.
    expect(files["compositions/sahne2.html"]).toContain(".satir { top: 1601px; }");
    // The cover title's bottom edge is at y 1660.
    expect(files["compositions/kapak.html"]).toContain(".kapak-baslik { position: absolute; left: 120px; bottom: 260px;");
  });

  it("writes a root, one file per scene and the pictures", () => {
    const files = reelProjectFiles(reelPlan(input()));
    expect(Object.keys(files).sort()).toEqual([
      "assets/img/cover.jpg", "assets/img/scene-1.jpg",
      "compositions/kapak.html", "compositions/kapanis.html", "compositions/sahne1.html", "compositions/sahne2.html",
      "hyperframes.json", "index.html", "meta.json",
    ]);
    const index = files["index.html"] as string;
    expect(index).toContain('data-duration="12.3"');
    expect(index).toContain('data-composition-src="compositions/sahne2.html" data-start="6.7" data-duration="2.1"');
    expect(files["assets/img/cover.jpg"]).toBe(img);
  });

  it("escapes text, turns *word* into <em> and keeps text in the safe area", () => {
    const files = reelProjectFiles(reelPlan(input({
      content: { ...withScenes(["x & *y*"]), title: "A < *B*" }, slidePictures: [],
    })));
    expect(files["compositions/kapak.html"]).toContain("A &lt; <em>B</em>");
    const s1 = files["compositions/sahne1.html"] as string;
    expect(s1).toContain("x &amp; <em>y</em>");
    expect(s1).toContain("left: 120px");
    expect(s1).toContain('window.__timelines["sahne1"]');
    expect(files["compositions/kapanis.html"]).toContain("Images · NASA");
  });

  it("uses only the approved type design", () => {
    const files = reelProjectFiles(reelPlan(input()));
    const all = Object.values(files).filter((v): v is string => typeof v === "string").join("\n");
    expect(all).toContain('"Archivo"');
    expect(all).toContain('"IBM Plex Mono"');
    for (const banned of ["Instrument Serif", "#f1d7a6", "italic", "uppercase", "Space Grotesk", "Orbitron"]) expect(all).not.toContain(banned);
    expect([...all.matchAll(/letter-spacing:\s*([\d.]+)em/g)].every((m) => Number(m[1]) <= 0.06)).toBe(true);
    expect(all).toContain("Follow for a new piece of the universe every day");
  });

  it("shows the subject above the cover title, the English category, a scene counter and the image credit", () => {
    const files = reelProjectFiles(reelPlan(input()));
    const cover = files["compositions/kapak.html"] as string;
    expect(cover).toContain('<div id="kapak-konu" class="konu">Crab Nebula · M1</div>Title <em>x</em>');
    expect(cover).toContain(">Stars &amp; Galaxies</div>");
    expect(files["index.html"]).toContain('<html lang="en">');
    const s1 = files["compositions/sahne1.html"] as string;
    expect(s1).toContain(">01/02  Same mirror</div>");
    expect(files["compositions/sahne2.html"]).toContain(">02/02  Short</div>");
    expect(s1).toContain('{ opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power2.out" }, 0.2);');
    expect(s1).toContain(">Image · ESA</div>");
    const noSubject = input({ content: { ...input().content, subject: "" } });
    expect(reelProjectFiles(reelPlan(noSubject))["compositions/kapak.html"]).not.toContain("konu\"");
  });

  it("keeps the closing text inside the safe zone (x 120-880)", () => {
    const closing = reelProjectFiles(reelPlan(input()))["compositions/kapanis.html"] as string;
    for (const id of ["kapanis-ad", "kapanis-cta", "kapanis-kredi"]) {
      expect(closing).toMatch(new RegExp(`#${id} \\{ position: absolute; left: 120px; top: \\d+px; width: 840px;`));
    }
  });

  it("sets long lines smaller so they stay above the credit", () => {
    const mid = "Its main mirror is 2.4 metres wide, the same size as Hubble's."; // 63
    const long = "Earlier telescopes needed more than a month to cover a region of the Carina Nebula about 19,000 light-years across."; // 115
    const s1 = reelProjectFiles(reelPlan(input({ content: withScenes(["Short line.", mid, long]), slidePictures: [] })))["compositions/sahne1.html"] as string;
    expect(s1).toContain('id="sahne1-s1" class="satir clip"');
    expect(s1).toMatch(/id="sahne1-s2" class="satir orta clip"/);
    expect(s1).toMatch(/id="sahne1-s3" class="satir kucuk clip"/);
    expect(s1).toContain(".satir.orta > div { font-size: 62px; }");
    expect(s1).toContain(".satir.kucuk > div { font-size: 52px; }");
  });

  it("centres the closing logo over the text (centre 540)", () => {
    const closing = reelProjectFiles(reelPlan(input()))["compositions/kapanis.html"] as string;
    expect(closing).toContain("#kapanis-logo { position: absolute; left: 270px; top: 330px; width: 540px;");
  });

  it("fits the pull-back zoom inside a short scene", () => {
    const s2 = reelProjectFiles(reelPlan(input()))["compositions/sahne2.html"] as string; // 2.1 s pull-back
    expect(s2).toContain('{ scale: 3.2 }, { scale: 1, duration: 1.7, ease: "power2.inOut" }, 0.2);');
    expect(s2).not.toContain("scale: 1.06");
    const long = reelProjectFiles(reelPlan(input({
      content: withScenes(["a b c d e f g h i j", "a b c d e f g h i j"]),
      slidePictures: [{ kind: "detail" }],
    })))["compositions/sahne1.html"] as string; // 0.5 + 3.6 + 3.6 = 7.7 s
    expect(long).toContain('{ scale: 3.2 }, { scale: 1, duration: 2.2, ease: "power2.inOut" }, 0.2);');
    expect(long).toContain('tl.to("#sahne1-foto", { scale: 1.06, duration: 5.3, ease: "none" }, 2.4);');
  });
});

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))); });

describe("renderReel", () => {
  it("writes the project with fonts and logo, then runs hyperframes render into reel.mp4", async () => {
    const out = await mkdtemp(join(tmpdir(), "fc-reel-"));
    dirs.push(out);
    const run = vi.fn(async (_cmd: string, args: string[]) => { await writeFile(args[args.indexOf("-o") + 1], "mp4"); });
    const file = await renderReel(input(), out, run);
    expect(file).toBe(join(out, "reel.mp4"));
    const [cmd, args, opts] = run.mock.calls[0] as any;
    expect(cmd).toMatch(/node_modules[\\/]\.bin[\\/]hyperframes$/);
    expect(args).toEqual(["render", "--quality", "looks", "--crf", "26", "--max-bitrate", "8M", "-o", join(out, "reel.mp4")]);
    expect(opts).toEqual({ cwd: join(out, "reel"), timeoutMs: 120_000 });
    expect(await readFile(join(out, "reel/index.html"), "utf8")).toContain('data-composition-id="main"');
    for (const f of ["archivo-latin-wdth-normal.woff2", "archivo-latin-ext-wdth-normal.woff2", "ibm-plex-mono-latin-400-normal.woff2", "ibm-plex-mono-latin-500-normal.woff2"]) {
      await stat(join(out, "reel/assets/fonts", f));
    }
    await stat(join(out, "reel/assets/img/logo.png"));
  });

  it("fails when the render produced no file", async () => {
    const out = await mkdtemp(join(tmpdir(), "fc-reel-"));
    dirs.push(out);
    await expect(renderReel(input(), out, vi.fn(async () => {}))).rejects.toThrow(/no video/);
  });
});

describe("scene pictures in the Reel", () => {
  it("shows a picture chosen for the scene whole, over a blurred fill, and never pans it", () => {
    const p = reelPlan(input());
    const own = p.scenes.find((s) => s.motion === "fit")!;
    const html = reelProjectFiles(p)[`compositions/${own.id}.html`] as string;
    expect(html).toContain(`class="sigdir"`);
    expect(html).toContain("object-fit: contain");
    expect(html).toContain(`class="dolgu"`);
    expect(html).toContain("blur(40px)");
    expect(html).not.toMatch(new RegExp(`#${own.id}-foto", \\{ scale: 1\\.08, x:`));
  });
});
