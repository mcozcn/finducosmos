import { describe, it, expect } from "vitest";
import { lineSeconds, reelPlan, reelProjectFiles, type ReelInput } from "../src/render/reel.js";

const img = Buffer.from("img"); // not a real image: sizes fall back to 16:9
const input = (over: Partial<ReelInput> = {}): ReelInput => ({
  content: {
    title: "Başlık *x*",
    slides: [{ heading: "Aynı ayna", body: "b1", reel: ["Bir iki üç dört beş altı yedi"] }, { body: "b2", reel: ["Kısa"] }],
    caption: "c", hashtags: [],
  },
  category: "stars_galaxies",
  credit: "NASA",
  image: img,
  slidePictures: [{ kind: "own", image: img, credit: "ESA" }, { kind: "detail" }],
  ...over,
});

describe("reelPlan", () => {
  it("times every line from its word count", () => {
    expect(lineSeconds("Kısa")).toBe(1.6);
    expect(lineSeconds("Bir iki üç dört beş altı yedi")).toBeCloseTo(2.7);
    expect(lineSeconds("*vurgu* var")).toBe(1.6);
  });

  it("lays out cover, one scene per slide and closing", () => {
    const p = reelPlan(input());
    expect(p.cover.duration).toBe(3.5);
    expect(p.scenes.map((s) => [s.start, s.duration])).toEqual([[3.5, 3.2], [6.7, 2.1]]);
    expect(p.scenes[0].lines).toEqual([{ text: "Bir iki üç dört beş altı yedi", start: 0.5, duration: 2.7 }]);
    expect(p.closing).toEqual({ start: 8.8, duration: 3.5, credit: "NASA · ESA" });
    expect(p.duration).toBe(12.3);
  });

  it("uses each slide's own picture, else the cover", () => {
    const p = reelPlan(input());
    expect(p.scenes[0]).toMatchObject({ picture: "slide-1.jpg", motion: "pan", credit: "ESA", enter: "rise", heading: "Aynı ayna" });
    expect(p.scenes[1]).toMatchObject({ picture: "cover.jpg", motion: "pullback", credit: "NASA", enter: "none" });
    expect(Object.keys(p.pictures).sort()).toEqual(["cover.jpg", "slide-1.jpg"]);
    const whole = reelPlan(input({ slidePictures: [{ kind: "whole" }, { kind: "whole" }] }));
    expect(whole.scenes.map((s) => [s.motion, s.enter])).toEqual([["push", "rise"], ["push", "wipe"]]);
  });

  it("makes lines from the body when an old post has no reel", () => {
    const p = reelPlan(input({ content: { title: "t", slides: [{ body: "Bir. İki." }], caption: "c", hashtags: [] }, slidePictures: [] }));
    expect(p.scenes[0].lines.map((l) => l.text)).toEqual(["Bir.", "İki."]);
  });

  it("never runs past 45 seconds", () => {
    const long = Array.from({ length: 20 }, (_, i) => `k${i}`).join(" ");
    const slides = [1, 2, 3].map(() => ({ body: "b", reel: [long, long, long] }));
    const p = reelPlan(input({ content: { title: "t", slides, caption: "c", hashtags: [] }, slidePictures: [] }));
    expect(p.duration).toBeLessThanOrEqual(45.05);
  });
});

describe("reelProjectFiles", () => {
  it("writes a root, one file per scene and the pictures", () => {
    const files = reelProjectFiles(reelPlan(input()));
    expect(Object.keys(files).sort()).toEqual([
      "assets/img/cover.jpg", "assets/img/slide-1.jpg",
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
      content: { title: "A < *B*", slides: [{ body: "b", reel: ["x & *y*"] }], caption: "c", hashtags: [] }, slidePictures: [],
    })));
    expect(files["compositions/kapak.html"]).toContain("A &lt; <em>B</em>");
    const s1 = files["compositions/sahne1.html"] as string;
    expect(s1).toContain("x &amp; <em>y</em>");
    expect(s1).toContain("left: 120px");
    expect(s1).toContain('window.__timelines["sahne1"]');
    expect(files["compositions/kapanis.html"]).toContain("@finducosmos");
  });
});
