# Günlük Reel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every day the bot also renders a vertical Reel video of the carousel, uploads it to a `reels` GitHub release and links it in the day's issue.

**Architecture:** The writer adds 1–3 short `reel` lines per slide (fact-checked with the rest). A new `src/render/reel.ts` turns the day's content and the carousel's chosen pictures into a HyperFrames project (as `editorial.ts` does for the cards) and renders it with the pinned `hyperframes` CLI. A new `src/release.ts` uploads the MP4; `src/reel-step.ts` ties render + upload together and never throws, so a failed Reel never costs the carousel.

**Tech Stack:** TypeScript (Node ≥24, ESM, tsx), vitest, zod, image-size, `hyperframes@0.10.30` (Apache-2.0, needs FFmpeg + its own chrome-headless-shell), GitHub REST API.

**Spec:** `docs/superpowers/specs/2026-12-10-daily-reel-design.md`

## Global Constraints

- Reel: 1080×1920, 30 fps, silent; total ≤ 45 s; text only inside x 120–880, y 288–1248.
- Reel lines: 1–3 per slide, ≤ 50 visible characters each (asterisks not counted), no emoji, one `*word*` may be emphasised.
- Line time `max(1.6, 0.6 + 0.3 × words)` s; cover `max(3.5, 0.6 + 0.3 × words)` s; closing 3.5 s; 0.5 s lead per scene.
- Look copied from the sample: ground `#0b0c14`, accent `#f1d7a6`, Instrument Serif 400 (+italic) and Inter Tight 400/500 from `@fontsource`.
- Render command: `hyperframes render --quality looks --crf 26 --max-bitrate 8M -o <out>`, timeout 120 s.
- Release tag `reels` (prerelease), asset name `reel-<YYYY-MM-DD>.mp4`.
- A Reel failure never fails the day: the issue gets a warning instead.
- Only `manual` publish mode uploads; `instagram` mode skips the Reel; dry runs render but never upload.
- Turkish user-facing strings exactly as written in this plan.

## File Structure

| File | Responsibility |
| --- | --- |
| `src/types.ts` (modify) | `Slide.reel?: string[]` |
| `src/schemas.ts` (modify) | `reel` in `CarouselSchema` |
| `src/write.ts` (modify) | REEL prompt section, reel shape rules, `reelLines()` |
| `src/verify.ts` (modify) | reel lines are fact-checked |
| `src/render/reel.ts` (create) | `reelPlan`, `reelProjectFiles`, `renderReel` |
| `src/release.ts` (create) | `createReleaseClient` → `uploadAsset` |
| `src/reel-step.ts` (create) | `makeReel`, `reelSection` |
| `src/pipeline.ts`, `src/redo.ts`, `src/main.ts` (modify) | wiring + issue section |
| `.github/workflows/daily.yml`, `.gitignore`, `package.json` (modify) | FFmpeg, timeout, ignore render output, dependency |
| `assets/logo-cosmos.png` (add to git) | closing-card logo |

---

### Task 1: Reel lines from the writer

**Files:**
- Modify: `src/types.ts` (interface `Slide`)
- Modify: `src/schemas.ts` (slide object in `CarouselSchema`)
- Modify: `src/write.ts` (SYSTEM, `shapeProblems`, return mapping in `writeCarousel`, new `reelLines`)
- Test: `tests/write.test.ts`

**Interfaces:**
- Produces: `Slide.reel?: string[]`; `export const REEL_MAX_LINES = 3`, `REEL_MAX_CHARS = 50`; `export function reelLines(slide: Slide): string[]` (always 1–3 lines; falls back to the body's sentences).

- [ ] **Step 1: Write the failing tests** (append to `tests/write.test.ts`; add `reelLines`, `REEL_MAX_CHARS` to its import from `../src/write.js`)

```ts
describe("reel lines", () => {
  const base = { title: "t", caption: "c", hashtags: ["a","b","c","d","e","f","g","h"] };

  it("keeps the writer's lines when they follow the rules", () => {
    expect(reelLines({ body: "Uzun gövde. İkinci cümle.", reel: ["Kısa bir *satır*", "İkincisi"] })).toEqual(["Kısa bir *satır*", "İkincisi"]);
  });

  it("falls back to the body's sentences (max 3) when lines are missing or too long", () => {
    const body = "Bir. Karina 19.000 ışık yılı. Üç! Dört?";
    expect(reelLines({ body })).toEqual(["Bir.", "Karina 19.000 ışık yılı.", "Üç!"]);
    expect(reelLines({ body, reel: ["x".repeat(REEL_MAX_CHARS + 1)] })).toEqual(["Bir.", "Karina 19.000 ışık yılı.", "Üç!"]);
    expect(reelLines({ body, reel: ["a", "b", "c", "d"] })).toEqual(["Bir.", "Karina 19.000 ışık yılı.", "Üç!"]);
  });

  it("does not count asterisks and strips emoji", () => {
    const line = `*${"y".repeat(REEL_MAX_CHARS)}*`;
    expect(reelLines({ body: "b", reel: [line] })).toEqual([line]);
    expect(reelLines({ body: "b", reel: ["Roman 🔭 uçtu"] })).toEqual(["Roman uçtu"]);
  });

  it("flags bad reel lines as non-fatal and ignores a missing reel", () => {
    const bad = shapeProblems({ ...base, slides: [{ body: "a", reel: ["x".repeat(60)] }, { body: "b", reel: [] }] });
    expect(bad.map((p) => p.fatal)).toEqual([false, false]);
    expect(bad[0].message).toContain("reel line exceeds 50");
    expect(bad[1].message).toContain("reel must have 1-3 lines");
    expect(shapeProblems({ ...base, slides: [{ body: "a" }, { body: "b" }] })).toEqual([]);
  });

  it("writeCarousel always returns reel lines and the prompt asks for them", async () => {
    const ask = vi.fn(async (_a: any) => ({ ...base, slides: [{ body: "Bir. İki." }, { body: "Üç.", reel: ["Üç"] }] }));
    const c = await writeCarousel({ askJson: ask as any, topic: { titleTr: "T" } as any, source: { text: "s" } as any });
    expect(c.slides.map((s) => s.reel)).toEqual([["Bir.", "İki."], ["Üç"]]);
    expect(ask.mock.calls[0][0].system).toContain("THE REEL");
  });
});
```

(`shapeProblems` and `writeCarousel` are already imported in this test file; if not, add them to the import.)

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/write.test.ts`
Expected: FAIL — `reelLines` is not exported.

- [ ] **Step 3: Implement**

`src/types.ts`, inside `interface Slide` after `imageQueriesEn`:

```ts
  /** 1–3 short lines that tell this slide in the Reel; missing in posts made before the Reel existed. */
  reel?: string[];
```

`src/schemas.ts`, inside the slide `z.object({ ... })` after `imageQueriesEn`:

```ts
      reel: z
        .array(z.string())
        .describe("1-3 short Turkish lines (max 50 characters each) that tell this slide's body in order for a vertical video, one line on screen at a time; shorten and split the body, add nothing it does not say; one word may be wrapped in *asterisks*"),
```

`src/write.ts`:

1. Append to the end of the `SYSTEM` template string (before the closing backtick), after the "Each info slide gets its own picture…" paragraph:

```text

THE REEL
The same story also becomes a short vertical video. For each slide write "reel": 1-3 short lines (max 50 characters each) that tell that slide's body in order, one line on screen at a time. Shorten and split the body; add no fact that the body does not state. One word per slide may be wrapped in *asterisks* for emphasis. No emoji.
```

2. Below `HASHTAGS_MAX`:

```ts
export const REEL_MAX_LINES = 3;
export const REEL_MAX_CHARS = 50;
const visibleLength = (s: string) => s.replace(/\*/g, "").length;

/** The slide's Reel lines: the writer's when they follow the rules, else the body's first sentences. */
export function reelLines(slide: Slide): string[] {
  const own = (slide.reel ?? []).map(stripEmoji).filter(Boolean);
  if (own.length >= 1 && own.length <= REEL_MAX_LINES && own.every((l) => visibleLength(l) <= REEL_MAX_CHARS)) return own;
  // Split after . ! ? … followed by a space, so "19.000" or "2,4" stay whole.
  const sentences = stripEmoji(slide.body).split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
  return (sentences.length ? sentences : [slide.body]).slice(0, REEL_MAX_LINES);
}
```

Add `Slide` to the type import from `./types.js`.

3. In `shapeProblems`, before `return problems;`:

```ts
  for (const [i, s] of c.slides.entries()) {
    if (!s.reel) continue; // a missing reel is made from the body
    if (s.reel.length < 1 || s.reel.length > REEL_MAX_LINES) {
      problems.push({ message: `Slide ${i + 1} reel must have 1-${REEL_MAX_LINES} lines, got ${s.reel.length}`, fatal: false });
    }
    for (const l of s.reel) {
      if (visibleLength(l) > REEL_MAX_CHARS) problems.push({ message: `Slide ${i + 1} reel line exceeds ${REEL_MAX_CHARS} characters (${visibleLength(l)}): ${l}`, fatal: false });
    }
  }
```

4. In `writeCarousel`'s returned `slides` mapping, add after the `imageQueriesEn` spread:

```ts
      reel: reelLines(s),
```

- [ ] **Step 4: Run all tests**

Run: `npx vitest run && npm run typecheck`
Expected: PASS (existing write tests return content without `reel`, which is not a problem).

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/schemas.ts src/write.ts tests/write.test.ts
git commit -m "feat: writer adds short Reel lines to each slide"
```

---

### Task 2: Fact-check the Reel lines

**Files:**
- Modify: `src/verify.ts` (the `sentences` array)
- Test: `tests/verify.test.ts`

**Interfaces:**
- Consumes: `Slide.reel?: string[]` (Task 1).

- [ ] **Step 1: Write the failing test** (append inside `describe("verifyCarousel")`)

```ts
  it("checks the Reel lines too", async () => {
    const ask = vi.fn(async (_a: any) => ({ supported: true, unsupported: [] }));
    const withReel = { ...content, slides: [{ body: "Halkalar ince.", reel: ["Halkalar *ince*", "Çok ince"] }] };
    await verifyCarousel({ askJson: ask as any, content: withReel, sourceText: "s" });
    const { user } = ask.mock.calls[0][0];
    expect(user).toContain("- Halkalar *ince*");
    expect(user).toContain("- Çok ince");
  });
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/verify.test.ts`
Expected: FAIL — reel lines not in the prompt.

- [ ] **Step 3: Implement** — in `src/verify.ts` replace the `sentences` line with:

```ts
  const sentences = [
    args.content.title,
    ...args.content.slides.map((s) => [s.heading, s.body].filter(Boolean).join(" — ")),
    ...args.content.slides.flatMap((s) => s.reel ?? []),
    args.content.caption,
  ];
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/verify.ts tests/verify.test.ts
git commit -m "feat: fact-check the Reel lines with the slides"
```

---

### Task 3: Reel plan and HyperFrames project files (pure)

**Files:**
- Create: `src/render/reel.ts`
- Test: `tests/reel.test.ts`

**Interfaces:**
- Consumes: `reelLines` (Task 1); `emphasize`, `escapeHtml`, `SlidePicture` from `src/render/editorial.ts`; `CATEGORY_LABEL_TR`, `CarouselContent`, `Category` from `src/types.ts`; `ACCOUNT_HANDLE` from `src/config.ts`.
- Produces:
  ```ts
  export interface ReelInput { content: CarouselContent; category: Category; credit: string; image: Buffer; slidePictures?: SlidePicture[] }
  export type Motion = "pan" | "push" | "pullback";
  export interface ReelLine { text: string; start: number; duration: number }
  export interface ReelScene { id: string; start: number; duration: number; picture: string; motion: Motion; enter: "none" | "rise" | "wipe"; heading?: string; lines: ReelLine[]; credit: string }
  export interface ReelPlan { duration: number; cover: { duration: number; title: string; category: string; picture: string; credit: string }; scenes: ReelScene[]; closing: { start: number; duration: number; credit: string }; pictures: Record<string, Buffer> }
  export function lineSeconds(text: string): number;
  export function reelPlan(input: ReelInput): ReelPlan;
  export function reelProjectFiles(plan: ReelPlan): Record<string, string | Buffer>;
  export const FONT_FILES: { pkg: string; file: string }[];
  ```

- [ ] **Step 1: Write the failing tests** — `tests/reel.test.ts`

```ts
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
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/reel.test.ts`
Expected: FAIL — module `../src/render/reel.js` not found.

- [ ] **Step 3: Implement** — `src/render/reel.ts`

```ts
import { imageSize } from "image-size";
import { ACCOUNT_HANDLE } from "../config.js";
import { CATEGORY_LABEL_TR, type CarouselContent, type Category } from "../types.js";
import { reelLines } from "../write.js";
import { emphasize, escapeHtml, type SlidePicture } from "./editorial.js";

export const REEL_W = 1080;
export const REEL_H = 1920;
export const REEL_MAX_SECONDS = 45;
const LEAD = 0.5;
const CLOSING = 3.5;

export interface ReelInput { content: CarouselContent; category: Category; credit: string; image: Buffer; slidePictures?: SlidePicture[] }
export type Motion = "pan" | "push" | "pullback";
export interface ReelLine { text: string; start: number; duration: number }
export interface ReelScene { id: string; start: number; duration: number; picture: string; motion: Motion; enter: "none" | "rise" | "wipe"; heading?: string; lines: ReelLine[]; credit: string }
export interface ReelPlan {
  duration: number;
  cover: { duration: number; title: string; category: string; picture: string; credit: string };
  scenes: ReelScene[];
  closing: { start: number; duration: number; credit: string };
  pictures: Record<string, Buffer>;
}

const round = (n: number) => Math.round(n * 100) / 100;
const words = (s: string) => s.replace(/\*/g, " ").trim().split(/\s+/).filter(Boolean).length;
export const lineSeconds = (s: string) => round(Math.max(1.6, 0.6 + 0.3 * words(s)));

export function reelPlan(input: ReelInput): ReelPlan {
  const pictures: Record<string, Buffer> = { "cover.jpg": input.image };
  const coverDur = round(Math.max(3.5, 0.6 + 0.3 * words(input.content.title)));
  const slides = input.content.slides.map((slide, i) => {
    const pic = input.slidePictures?.[i];
    if (pic?.kind === "own") {
      const picture = `slide-${i + 1}.jpg`;
      pictures[picture] = pic.image;
      return { slide, picture, motion: "pan" as Motion, credit: pic.credit || input.credit, lines: reelLines(slide) };
    }
    return { slide, picture: "cover.jpg", motion: (pic?.kind === "whole" ? "push" : "pullback") as Motion, credit: input.credit, lines: reelLines(slide) };
  });
  const lineTotal = slides.reduce((t, s) => t + s.lines.reduce((u, l) => u + lineSeconds(l), 0), 0);
  const room = REEL_MAX_SECONDS - coverDur - CLOSING - LEAD * slides.length;
  const scale = Math.min(1, room / lineTotal);

  let t = coverDur;
  const scenes = slides.map((s, i): ReelScene => {
    let at = LEAD;
    const lines = s.lines.map((text) => {
      const duration = round(lineSeconds(text) * scale);
      const line = { text, start: round(at), duration };
      at += duration;
      return line;
    });
    const scene: ReelScene = {
      id: `sahne${i + 1}`, start: round(t), duration: round(at), picture: s.picture, motion: s.motion,
      // A pull-back is its own entrance; the others alternate between rising and wiping in.
      enter: s.motion === "pullback" ? "none" : i % 2 === 0 ? "rise" : "wipe",
      ...(s.slide.heading ? { heading: s.slide.heading } : {}),
      lines, credit: s.credit,
    };
    t += at;
    return scene;
  });
  const credits = [...new Set([input.credit, ...scenes.map((s) => s.credit)])].join(" · ");
  return {
    duration: round(t + CLOSING),
    cover: { duration: coverDur, title: input.content.title, category: CATEGORY_LABEL_TR[input.category], picture: "cover.jpg", credit: input.credit },
    scenes,
    closing: { start: round(t), duration: CLOSING, credit: credits },
    pictures,
  };
}

/** Fonts copied next to the project by renderReel (latin + latin-ext so Turkish letters render). */
export const FONT_FILES = [
  { pkg: "instrument-serif", file: "instrument-serif-latin-400-normal.woff2" },
  { pkg: "instrument-serif", file: "instrument-serif-latin-ext-400-normal.woff2" },
  { pkg: "instrument-serif", file: "instrument-serif-latin-400-italic.woff2" },
  { pkg: "instrument-serif", file: "instrument-serif-latin-ext-400-italic.woff2" },
  { pkg: "inter-tight", file: "inter-tight-latin-400-normal.woff2" },
  { pkg: "inter-tight", file: "inter-tight-latin-ext-400-normal.woff2" },
  { pkg: "inter-tight", file: "inter-tight-latin-500-normal.woff2" },
  { pkg: "inter-tight", file: "inter-tight-latin-ext-500-normal.woff2" },
];
const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212";
const LATIN_EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0,U+A720-A7FF";
const FONT_FACES = FONT_FILES.map(({ pkg, file }) => {
  const family = pkg === "inter-tight" ? "Inter Tight" : "Instrument Serif";
  const weight = file.includes("-500-") ? 500 : 400;
  const style = file.endsWith("italic.woff2") ? "italic" : "normal";
  const range = file.includes("latin-ext") ? LATIN_EXT : LATIN;
  return `@font-face { font-family: "${family}"; font-style: ${style}; font-weight: ${weight}; src: url("assets/fonts/${file}") format("woff2"); unicode-range: ${range}; }`;
}).join("\n    ");

const BASE_CSS = `
    #root { position: absolute; inset: 0; background: #0b0c14; color: #fff; overflow: hidden; }
    .cerceve { position: absolute; inset: 0; overflow: hidden; }
    .foto { position: absolute; inset: 0; }
    .foto img { position: absolute; top: 50%; left: 50%; }
    .perde { position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(11,12,20,0.55) 0%, rgba(11,12,20,0) 22%, rgba(11,12,20,0) 36%, rgba(11,12,20,0.88) 62%, rgba(11,12,20,0.95) 100%); }
    .marka { position: absolute; left: 120px; top: 300px; font: 500 28px/1 "Inter Tight"; letter-spacing: 0.18em; color: rgba(255,255,255,0.9); }
    .baslik { position: absolute; left: 120px; top: 790px; font: 500 32px/1 "Inter Tight"; letter-spacing: 0.16em; text-transform: uppercase; color: #f1d7a6; }
    .satir { position: absolute; left: 120px; top: 850px; width: 760px; overflow: hidden; }
    .satir > div { font: 400 84px/1.12 "Instrument Serif"; padding-bottom: 6px; }
    .satir em, .kapak-baslik em { font-style: italic; color: #f1d7a6; }
    .kapak-baslik { position: absolute; left: 120px; top: 760px; width: 760px; font: 400 92px/1.1 "Instrument Serif"; padding-bottom: 8px; }
    .kredi { position: absolute; left: 120px; top: 1200px; width: 760px; font: 400 28px/1.3 "Inter Tight"; color: rgba(255,255,255,0.8); }`;

/** Size that covers the vertical frame, and how far it may pan sideways without showing an edge. */
function fit(image: Buffer): { w: number; h: number; slack: number } {
  let iw = 16, ih = 9;
  try {
    const s = imageSize(image);
    if (s.width && s.height) { iw = s.width; ih = s.height; }
  } catch { /* keep 16:9 */ }
  const k = Math.max(REEL_W / iw, REEL_H / ih);
  const w = Math.round(iw * k), h = Math.round(ih * k);
  return { w, h, slack: Math.min(300, Math.round(((w - REEL_W) / 2) * 0.8)) };
}

function photo(id: string, picture: string, image: Buffer, duration: number): { html: string; css: string } {
  const { w, h } = fit(image);
  return {
    css: `\n    #${id}-img { width: ${w}px; height: ${h}px; margin-left: -${Math.round(w / 2)}px; margin-top: -${Math.round(h / 2)}px; }`,
    html: `    <div id="${id}-cerceve" class="cerceve clip" data-start="0" data-duration="${duration}" data-layout-allow-overflow>
      <div id="${id}-foto" class="foto"><img id="${id}-img" src="assets/img/${picture}" alt="" /></div>
      <div class="perde"></div>
    </div>`,
  };
}

function motionJs(id: string, motion: Motion, image: Buffer, duration: number): string {
  const { slack } = fit(image);
  const f = `"#${id}-foto"`;
  if (motion === "pan") return `tl.fromTo(${f}, { scale: 1.08, x: ${slack} }, { scale: 1, x: ${-slack}, duration: ${duration}, ease: "sine.inOut" }, 0);`;
  if (motion === "push") return `tl.fromTo(${f}, { scale: 1 }, { scale: 1.18, duration: ${duration}, ease: "sine.inOut" }, 0);`;
  return `tl.fromTo(${f}, { scale: 3.2 }, { scale: 1, duration: 2.2, ease: "power2.inOut" }, 0.2);
      tl.to(${f}, { scale: 1.06, duration: ${round(Math.max(0.1, duration - 2.4))}, ease: "none" }, 2.4);`;
}

function enterJs(id: string, enter: ReelScene["enter"]): string {
  const c = `"#${id}-cerceve"`;
  if (enter === "rise") return `tl.fromTo(${c}, { clipPath: "inset(100% 0% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.5, ease: "power3.out" }, 0);`;
  if (enter === "wipe") return `tl.fromTo(${c}, { clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.55, ease: "power3.inOut" }, 0);`;
  return "";
}

function sceneFile(id: string, css: string, body: string, js: string): string {
  return `<template>
  <style>
    ${FONT_FACES}${BASE_CSS}${css}
  </style>
  <div id="root" data-composition-id="${id}" data-width="${REEL_W}" data-height="${REEL_H}">
${body}
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true });
      ${js}
      window.__timelines["${id}"] = tl;
    })();
  </script>
</template>
`;
}

function coverFile(p: ReelPlan): string {
  const d = p.cover.duration;
  const ph = photo("kapak", p.cover.picture, p.pictures[p.cover.picture], d);
  const body = [
    ph.html,
    `    <div id="kapak-marka" class="marka clip" data-start="0" data-duration="${d}">FINDUCOSMOS</div>`,
    // On screen from frame 0: the first frame is the thumbnail and the hook.
    `    <div id="kapak-baslik" class="kapak-baslik clip" data-start="0" data-duration="${d}">${emphasize(p.cover.title)}</div>`,
    `    <div id="kapak-kredi" class="kredi clip" data-start="0" data-duration="${d}">${escapeHtml(p.cover.category)}</div>`,
  ].join("\n");
  return sceneFile("kapak", ph.css, body, motionJs("kapak", "pan", p.pictures[p.cover.picture], d));
}

function slideFile(p: ReelPlan, s: ReelScene): string {
  const ph = photo(s.id, s.picture, p.pictures[s.picture], s.duration);
  const parts = [ph.html];
  const js = [motionJs(s.id, s.motion, p.pictures[s.picture], s.duration), enterJs(s.id, s.enter)];
  if (s.heading) {
    parts.push(`    <div id="${s.id}-baslik" class="baslik clip" data-start="0.2" data-duration="${round(s.duration - 0.2)}">${escapeHtml(s.heading)}</div>`);
    js.push(`tl.fromTo("#${s.id}-baslik", { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.4, ease: "power3.out" }, 0.2);`);
  }
  s.lines.forEach((l, i) => {
    const lid = `${s.id}-s${i + 1}`;
    parts.push(`    <div id="${lid}" class="satir clip" data-start="${l.start}" data-duration="${l.duration}"><div>${emphasize(l.text)}</div></div>`);
    js.push(`tl.fromTo("#${lid} > div", { yPercent: 105 }, { yPercent: 0, duration: 0.45, ease: "power4.out" }, ${l.start});`);
  });
  parts.push(`    <div id="${s.id}-kredi" class="kredi clip" data-start="0" data-duration="${s.duration}">${escapeHtml(s.credit)}</div>`);
  return sceneFile(s.id, ph.css, parts.join("\n"), js.filter(Boolean).join("\n      "));
}

function closingFile(p: ReelPlan): string {
  const d = p.closing.duration;
  const css = `
    #kapanis-logo { position: absolute; left: 270px; top: 330px; width: 540px; height: 540px; }
    #kapanis-logo img { width: 540px; height: 540px; clip-path: circle(40.6% at 50% 50%); }
    #kapanis-ad { position: absolute; left: 120px; top: 920px; width: 840px; text-align: center; font: 400 110px/1 "Instrument Serif"; }
    #kapanis-cta { position: absolute; left: 120px; top: 1060px; width: 840px; text-align: center; font: 500 34px/1.2 "Inter Tight"; letter-spacing: 0.06em; color: #f1d7a6; }
    #kapanis-kredi { position: absolute; left: 120px; top: 1180px; width: 840px; text-align: center; font: 400 28px/1.3 "Inter Tight"; color: rgba(255,255,255,0.72); }`;
  const body = [
    `    <div id="kapanis-logo" class="clip" data-start="0" data-duration="${d}"><img id="kapanis-logo-img" src="assets/img/logo.png" alt="finducosmos" /></div>`,
    `    <div id="kapanis-ad" class="clip" data-start="0.35" data-duration="${round(d - 0.35)}">finducosmos</div>`,
    `    <div id="kapanis-cta" class="clip" data-start="0.8" data-duration="${round(d - 0.8)}">Kaydet &amp; takip et → ${escapeHtml(ACCOUNT_HANDLE)}</div>`,
    `    <div id="kapanis-kredi" class="clip" data-start="0" data-duration="${d}">Görseller: ${escapeHtml(p.closing.credit)}</div>`,
  ].join("\n");
  const js = [
    `tl.fromTo("#kapanis-logo img", { scale: 0.82, rotation: -12, opacity: 0 }, { scale: 1, rotation: 0, opacity: 1, duration: 0.7, ease: "power3.out" }, 0);`,
    `tl.fromTo("#kapanis-ad", { opacity: 0 }, { opacity: 1, duration: 0.35, ease: "power2.out" }, 0.35);`,
    `tl.fromTo("#kapanis-cta", { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power2.out" }, 0.8);`,
  ].join("\n      ");
  return sceneFile("kapanis", css, body, js);
}

function host(id: string, start: number, duration: number): string {
  return `      <div id="${id}" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${start}" data-duration="${duration}" data-track-index="0" data-track-kind="graphics" data-width="${REEL_W}" data-height="${REEL_H}"></div>`;
}

export function reelProjectFiles(p: ReelPlan): Record<string, string | Buffer> {
  const hosts = [
    host("kapak", 0, p.cover.duration),
    ...p.scenes.map((s) => host(s.id, s.start, s.duration)),
    host("kapanis", p.closing.start, p.closing.duration),
  ].join("\n");
  const index = `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${REEL_W}, height=${REEL_H}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: ${REEL_W}px; height: ${REEL_H}px; overflow: hidden; background: #0b0c14; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${p.duration}" data-width="${REEL_W}" data-height="${REEL_H}">
${hosts}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`;
  const files: Record<string, string | Buffer> = {
    "index.html": index,
    "meta.json": JSON.stringify({ id: "finducosmos-reel", name: "finducosmos-reel" }, null, 2) + "\n",
    "hyperframes.json": JSON.stringify({ paths: { blocks: "compositions", components: "compositions/components", assets: "assets" } }, null, 2) + "\n",
    "compositions/kapak.html": coverFile(p),
    "compositions/kapanis.html": closingFile(p),
  };
  for (const s of p.scenes) files[`compositions/${s.id}.html`] = slideFile(p, s);
  for (const [name, data] of Object.entries(p.pictures)) files[`assets/img/${name}`] = data;
  return files;
}
```

Note: the closing card uses `assets/img/logo.png`, which `renderReel` (Task 4) copies; it is not in this map, so the test's key list is correct.

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/reel.test.ts && npm run typecheck`
Expected: PASS. If a duration assertion is off by a rounding step, fix the code's rounding, not the expected numbers (they follow the Global Constraints formulas).

- [ ] **Step 5: Commit**

```bash
git add src/render/reel.ts tests/reel.test.ts
git commit -m "feat: plan the Reel and write its HyperFrames project"
```

---

### Task 4: Render the Reel with the pinned HyperFrames CLI

**Files:**
- Modify: `src/render/reel.ts` (add `renderReel`)
- Modify: `package.json` (dependency), `.gitignore`
- Add to git: `assets/logo-cosmos.png`
- Test: `tests/reel.test.ts` (unit, fake command), `tests/reel.e2e.test.ts` (real render, opt-in)

**Interfaces:**
- Consumes: `reelPlan`, `reelProjectFiles`, `FONT_FILES` (Task 3).
- Produces:
  ```ts
  export type RunCommand = (cmd: string, args: string[], opts: { cwd: string; timeoutMs: number }) => Promise<void>;
  export async function renderReel(input: ReelInput, outDir: string, run?: RunCommand): Promise<string>; // absolute path of <outDir>/reel.mp4
  ```

- [ ] **Step 1: Add the dependency, ignore rules and the logo**

```bash
npm install --save-exact hyperframes@0.10.30
printf 'posts/*/reel/\nposts/*/reel.mp4\n' >> .gitignore
git add assets/logo-cosmos.png
```

Expected: `package.json` `dependencies` now has `"hyperframes": "0.10.30"`; `node_modules/.bin/hyperframes` exists.

- [ ] **Step 2: Write the failing unit test** (append to `tests/reel.test.ts`; extend imports)

```ts
import { afterEach, vi } from "vitest";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderReel } from "../src/render/reel.js";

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
    await stat(join(out, "reel/assets/fonts/inter-tight-latin-ext-500-normal.woff2"));
    await stat(join(out, "reel/assets/img/logo.png"));
  });

  it("fails when the render produced no file", async () => {
    const out = await mkdtemp(join(tmpdir(), "fc-reel-"));
    dirs.push(out);
    await expect(renderReel(input(), out, vi.fn(async () => {}))).rejects.toThrow(/no video/);
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run tests/reel.test.ts`
Expected: FAIL — `renderReel` is not exported.

- [ ] **Step 4: Implement** — append to `src/render/reel.ts` (and add these imports at the top)

```ts
import { execFile } from "node:child_process";
import { copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
```

```ts
export type RunCommand = (cmd: string, args: string[], opts: { cwd: string; timeoutMs: number }) => Promise<void>;

const execFileP = promisify(execFile);
const defaultRun: RunCommand = async (cmd, args, { cwd, timeoutMs }) => {
  await execFileP(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 });
};
const HYPERFRAMES_BIN = fileURLToPath(new URL("../../node_modules/.bin/hyperframes", import.meta.url));
const LOGO = fileURLToPath(new URL("../../assets/logo-cosmos.png", import.meta.url));
const RENDER_TIMEOUT_MS = 120_000;

/** Writes the day's HyperFrames project to <outDir>/reel and renders <outDir>/reel.mp4. */
export async function renderReel(input: ReelInput, outDir: string, run: RunCommand = defaultRun): Promise<string> {
  const base = resolve(outDir);
  const dir = join(base, "reel");
  const out = join(base, "reel.mp4");
  await rm(dir, { recursive: true, force: true });
  await rm(out, { force: true });
  for (const [rel, data] of Object.entries(reelProjectFiles(reelPlan(input)))) {
    const p = join(dir, rel);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, data);
  }
  await mkdir(join(dir, "assets/fonts"), { recursive: true });
  for (const f of FONT_FILES) {
    await copyFile(fileURLToPath(import.meta.resolve(`@fontsource/${f.pkg}/files/${f.file}`)), join(dir, "assets/fonts", f.file));
  }
  await copyFile(LOGO, join(dir, "assets/img/logo.png"));
  await run(HYPERFRAMES_BIN, ["render", "--quality", "looks", "--crf", "26", "--max-bitrate", "8M", "-o", out], { cwd: dir, timeoutMs: RENDER_TIMEOUT_MS });
  try {
    await stat(out);
  } catch {
    throw new Error(`hyperframes render finished but wrote no video at ${out}`);
  }
  return out;
}
```

- [ ] **Step 5: Run unit tests**

Run: `npx vitest run && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Add the opt-in real render test** — `tests/reel.e2e.test.ts`

```ts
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
```

Add `posts/e2e-reel/` to `.gitignore`.

- [ ] **Step 7: Run the real render once and look at it**

Run: `REEL_E2E=1 npx vitest run tests/reel.e2e.test.ts`
Expected: PASS. Then inspect frames: `ffmpeg -v error -ss 1 -i posts/e2e-reel/reel.mp4 -frames:v 1 posts/e2e-reel/f1.png` (and at 6, 12, last-2 s) and confirm: title readable, Turkish letters correct, no text below 1248 px, logo round. If `hyperframes render` rejects the project (missing config), compare with `npx hyperframes init` output and add the missing file to `reelProjectFiles`, with a test.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json .gitignore assets/logo-cosmos.png src/render/reel.ts tests/reel.test.ts tests/reel.e2e.test.ts
git commit -m "feat: render the Reel with the pinned hyperframes CLI"
```

---

### Task 5: Upload to the `reels` release

**Files:**
- Create: `src/release.ts`
- Test: `tests/release.test.ts`

**Interfaces:**
- Consumes: `withRetry`, `httpError` from `src/retry.ts`.
- Produces:
  ```ts
  export const REELS_TAG = "reels";
  export interface ReleaseClient { uploadAsset(name: string, file: string): Promise<string> } // browser_download_url
  export function createReleaseClient(opts: { repo: string; token: string; fetchFn?: typeof fetch }): ReleaseClient;
  ```

- [ ] **Step 1: Write the failing tests** — `tests/release.test.ts`

```ts
import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReleaseClient } from "../src/release.js";

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))); });
async function mp4() {
  const d = await mkdtemp(join(tmpdir(), "fc-rel-"));
  dirs.push(d);
  const f = join(d, "reel.mp4");
  await writeFile(f, "video");
  return f;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("uploadAsset", () => {
  it("creates the reels release when missing and uploads the file", async () => {
    const calls: string[] = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/releases/tags/reels")) return json(404, { message: "Not Found" });
      if (url.endsWith("/releases") && init?.method === "POST") return json(201, { id: 5 });
      if (url.includes("/releases/5/assets?per_page=100")) return json(200, []);
      if (url.startsWith("https://uploads.github.com/")) return json(201, { browser_download_url: "https://github.com/o/r/releases/download/reels/reel-2026-12-10.mp4" });
      throw new Error(`unexpected ${url}`);
    });
    const url = await createReleaseClient({ repo: "o/r", token: "t", fetchFn: fetchFn as any }).uploadAsset("reel-2026-12-10.mp4", await mp4());
    expect(url).toBe("https://github.com/o/r/releases/download/reels/reel-2026-12-10.mp4");
    const create = fetchFn.mock.calls.find(([u, i]) => u.endsWith("/releases") && i?.method === "POST")!;
    expect(JSON.parse(String(create[1]!.body))).toMatchObject({ tag_name: "reels", prerelease: true });
    const upload = fetchFn.mock.calls.find(([u]) => u.startsWith("https://uploads.github.com/"))!;
    expect(upload[0]).toBe("https://uploads.github.com/repos/o/r/releases/5/assets?name=reel-2026-12-10.mp4");
    expect((upload[1]!.headers as Record<string, string>)["content-type"]).toBe("video/mp4");
  });

  it("replaces an asset with the same name", async () => {
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/releases/tags/reels")) return json(200, { id: 5 });
      if (url.includes("/releases/5/assets?per_page=100")) return json(200, [{ id: 77, name: "reel-2026-12-10.mp4" }]);
      if (url.endsWith("/releases/assets/77") && init?.method === "DELETE") return new Response(null, { status: 204 });
      if (url.startsWith("https://uploads.github.com/")) return json(201, { browser_download_url: "https://x/reel.mp4" });
      throw new Error(`unexpected ${url}`);
    });
    await createReleaseClient({ repo: "o/r", token: "t", fetchFn: fetchFn as any }).uploadAsset("reel-2026-12-10.mp4", await mp4());
    const order = fetchFn.mock.calls.map(([u, i]) => `${i?.method ?? "GET"} ${u.split("?")[0]}`);
    expect(order.indexOf("DELETE https://api.github.com/repos/o/r/releases/assets/77")).toBeLessThan(
      order.indexOf("POST https://uploads.github.com/repos/o/r/releases/5/assets"));
  });

  it("throws on a failed upload", async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.endsWith("/releases/tags/reels")) return json(200, { id: 5 });
      if (url.includes("/assets?per_page=100")) return json(200, []);
      return json(422, { message: "bad" });
    });
    await expect(createReleaseClient({ repo: "o/r", token: "t", fetchFn: fetchFn as any }).uploadAsset("a.mp4", await mp4())).rejects.toThrow(/HTTP 422/);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/release.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement** — `src/release.ts`

```ts
import { readFile } from "node:fs/promises";
import { httpError, withRetry } from "./retry.js";

export const REELS_TAG = "reels";

export interface ReleaseClient {
  /** Uploads (or replaces) an asset on the reels release and returns its public download URL. */
  uploadAsset(name: string, file: string): Promise<string>;
}

/** Uses the workflow's GITHUB_TOKEN (needs `contents: write`). One prerelease holds every day's video. */
export function createReleaseClient(opts: { repo: string; token: string; fetchFn?: typeof fetch }): ReleaseClient {
  const fetchFn = opts.fetchFn ?? fetch;
  const api = `https://api.github.com/repos/${opts.repo}`;
  const headers = { authorization: `Bearer ${opts.token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };

  const call = (label: string, url: string, init: RequestInit = {}, ok: (s: number) => boolean = (s) => s >= 200 && s < 300, timeoutMs = 30_000) =>
    withRetry(async () => {
      const res = await fetchFn(url, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(timeoutMs) });
      if (!ok(res.status)) throw httpError(`GitHub ${label}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`, res.status);
      return res;
    }, { label: `GitHub ${label}`, baseMs: 2000 });

  async function releaseId(): Promise<number> {
    const found = await call("release lookup", `${api}/releases/tags/${REELS_TAG}`, {}, (s) => s === 200 || s === 404);
    if (found.status === 200) return ((await found.json()) as { id: number }).id;
    const created = await call("release create", `${api}/releases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tag_name: REELS_TAG, name: "Günlük Reel videoları", body: "Botun her gün hazırladığı Reel videoları.", prerelease: true }),
    });
    return ((await created.json()) as { id: number }).id;
  }

  async function findAsset(id: number, name: string): Promise<number | null> {
    for (let page = 1; ; page++) {
      const res = await call("asset list", `${api}/releases/${id}/assets?per_page=100&page=${page}`);
      const assets = (await res.json()) as { id: number; name: string }[];
      const hit = assets.find((a) => a.name === name);
      if (hit) return hit.id;
      if (assets.length < 100) return null;
    }
  }

  return {
    async uploadAsset(name, file) {
      const id = await releaseId();
      const existing = await findAsset(id, name);
      if (existing !== null) await call("asset delete", `${api}/releases/assets/${existing}`, { method: "DELETE" });
      const data = await readFile(file);
      const res = await call("asset upload", `https://uploads.github.com/repos/${opts.repo}/releases/${id}/assets?name=${encodeURIComponent(name)}`, {
        method: "POST",
        headers: { "content-type": "video/mp4", "content-length": String(data.length) },
        body: data,
      }, undefined, 300_000);
      return ((await res.json()) as { browser_download_url: string }).browser_download_url;
    },
  };
}
```

Note the test's asset-list URL check uses `includes("/releases/5/assets?per_page=100")`, which matches `...?per_page=100&page=1`.

- [ ] **Step 4: Run tests**

Run: `npx vitest run && npm run typecheck`
Expected: PASS. If `withRetry` retries the 422 (check `src/retry.ts`: 4xx are permanent), the test still passes because every attempt returns 422.

- [ ] **Step 5: Commit**

```bash
git add src/release.ts tests/release.test.ts
git commit -m "feat: upload each day's Reel to the reels release"
```

---

### Task 6: Wire the Reel into the daily run, redo and the issue

**Files:**
- Create: `src/reel-step.ts`
- Modify: `src/pipeline.ts` (`PipelineDeps`, `runDailyPipeline`, `issueBody`)
- Modify: `src/redo.ts`
- Modify: `src/main.ts`
- Test: `tests/pipeline.test.ts`, `tests/redo.test.ts`

**Interfaces:**
- Consumes: `renderReel`, `ReelInput` (Tasks 3–4); `ReleaseClient`, `createReleaseClient` (Task 5).
- Produces:
  ```ts
  export type ReelResult = { ok: true; file: string; url?: string } | { ok: false; error: string };
  export async function makeReel(d: Pick<PipelineDeps, "renderReel" | "releases" | "dryRun" | "publishMode">, input: ReelInput, outDir: string, date: string): Promise<ReelResult | null>;
  export function reelSection(r: ReelResult | null | undefined): string[];
  // PipelineDeps gains: renderReel?: typeof renderReel; releases?: ReleaseClient | null;
  // issueBody's argument gains: reel?: ReelResult | null
  ```

- [ ] **Step 1: Write the failing pipeline tests** (append to `tests/pipeline.test.ts`)

```ts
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
```

- [ ] **Step 2: Add the failing redo test** (append inside `describe("redoDay")` in `tests/redo.test.ts`)

```ts
  it("re-renders and re-uploads the Reel and links it in the updated issue", async () => {
    const d = await setup(false);
    d.renderReel = vi.fn(async (_i: any, dir: string) => join(dir, "reel.mp4"));
    d.releases = { uploadAsset: vi.fn(async () => "https://x/reel-2026-12-05.mp4") };
    await redoDay(d, "2026-12-05");
    expect(d.releases.uploadAsset).toHaveBeenCalledWith("reel-2026-12-05.mp4", expect.any(String));
    expect(d.issues.update.mock.calls[0][1]).toContain("https://x/reel-2026-12-05.mp4");
  });
```

- [ ] **Step 3: Run to verify they fail**

Run: `npx vitest run tests/pipeline.test.ts tests/redo.test.ts`
Expected: FAIL — no Reel section, `renderReel` never called.

- [ ] **Step 4: Implement `src/reel-step.ts`**

```ts
import type { PipelineDeps } from "./pipeline.js";
import type { ReelInput } from "./render/reel.js";

export type ReelResult = { ok: true; file: string; url?: string } | { ok: false; error: string };

const short = (err: unknown) => (err as Error).message.replace(/\s+/g, " ").slice(0, 200);

/**
 * Renders the day's Reel and, in a live manual run, uploads it. Never throws: a failed Reel must not cost the
 * carousel, so the failure is returned for the issue instead. null = no Reel for this run.
 */
export async function makeReel(
  d: Pick<PipelineDeps, "renderReel" | "releases" | "dryRun" | "publishMode">,
  input: ReelInput, outDir: string, date: string,
): Promise<ReelResult | null> {
  if (!d.renderReel) return null;
  if (d.publishMode === "instagram" && !d.dryRun) return null; // automatic Reel posting is not built yet
  let file: string;
  try {
    file = await d.renderReel(input, outDir);
  } catch (err) {
    console.warn(`Reel render failed: ${short(err)}`);
    return { ok: false, error: `video üretilemedi (${short(err)})` };
  }
  if (d.dryRun) return { ok: true, file };
  if (!d.releases) return { ok: false, error: "video yüklenemedi (release istemcisi yok)" };
  try {
    return { ok: true, file, url: await d.releases.uploadAsset(`reel-${date}.mp4`, file) };
  } catch (err) {
    console.warn(`Reel upload failed: ${short(err)}`);
    return { ok: false, error: `video yüklenemedi (${short(err)})` };
  }
}

export function reelSection(r: ReelResult | null | undefined): string[] {
  if (!r) return [];
  if (!r.ok) return ["### Reel", "", `> ⚠️ Reel üretilemedi: ${r.error}. Carousel'i her zamanki gibi paylaşabilirsin.`, ""];
  if (!r.url) return [];
  return [
    "### Reel",
    "",
    `[🎬 Reel videosunu indir](${r.url})`,
    "",
    "1. Linke dokun, videoyu telefona indir.",
    "2. Instagram → + → Reel → videoyu seç.",
    "3. İstersen müzik ekle, aşağıdaki caption'ı yapıştır → Paylaş.",
    "",
  ];
}
```

- [ ] **Step 5: Wire into `src/pipeline.ts`**

1. Imports:

```ts
import { makeReel, reelSection, type ReelResult } from "./reel-step.js";
import type { ReleaseClient } from "./release.js";
import type { renderReel } from "./render/reel.js";
```

2. In `PipelineDeps`, after `render`:

```ts
  /** Renders the day's Reel; when missing the run has no Reel (tests, instagram mode). */
  renderReel?: typeof renderReel;
  /** Uploads the Reel; needed only for a live manual run. */
  releases?: ReleaseClient | null;
```

3. In `runDailyPipeline`, right after `await writeFile(join(outDir, "caption.txt"), caption + "\n");`:

```ts
  const reel = await makeReel(d, {
    content, category: topic.category, credit: source.credit, image: source.image,
    slidePictures: pictures.map((p) => p.picture),
  }, outDir, date);
```

4. In the manual branch, pass it to the issue: `issueBody({ content, topic, caption, urls, sourceUrl: source.sourceUrl, review, reel })`.

5. `issueBody`: add `reel?: ReelResult | null` to the parameter type and insert `...reelSection(p.reel),` after the four "Nasıl paylaşılır" steps and their trailing `""`, before `"### Kartlar"`.

- [ ] **Step 6: Wire into `src/redo.ts`**

Add `import { makeReel } from "./reel-step.js";`. After the `caption.txt` write and before `if (d.dryRun) return …`:

```ts
  const reel = await makeReel(d, {
    content: saved.content, category: saved.topic.category, credit: source.credit, image,
    slidePictures: pictures.map((p) => p.picture),
  }, outDir, date);
```

and pass `reel` in the `issueBody({ … })` call.

- [ ] **Step 7: Wire into `src/main.ts`**

```ts
import { createReleaseClient } from "./release.js";
import { renderReel } from "./render/reel.js";
```

In `deps`, after `render: renderCarousel,`:

```ts
  renderReel,
  releases: dryRun || mode !== "manual" ? null : createReleaseClient({ repo, token: requireEnv("GITHUB_TOKEN") }),
```

- [ ] **Step 8: Run everything**

Run: `npx vitest run && npm run typecheck`
Expected: PASS, including every pre-existing test (they pass no `renderReel`, so they get no Reel).

- [ ] **Step 9: Commit**

```bash
git add src/reel-step.ts src/pipeline.ts src/redo.ts src/main.ts tests/pipeline.test.ts tests/redo.test.ts
git commit -m "feat: add the daily Reel to the issue, with a warning when it fails"
```

---

### Task 7: CI and docs

**Files:**
- Modify: `.github/workflows/daily.yml`
- Modify: `TODO.md`, `SETUP.md` (short note)

- [ ] **Step 1: Workflow** — in `daily.yml`, set `timeout-minutes: 30` and add after `- run: npx playwright install --with-deps chromium`:

```yaml
      # The Reel is rendered by the hyperframes CLI, which needs FFmpeg (it downloads its own Chrome).
      - run: sudo apt-get update && sudo apt-get install -y ffmpeg
```

- [ ] **Step 2: Docs** — in `TODO.md` add under a new "## 4. Reel" heading:

```markdown
- [x] Günlük Reel: bot her gün dikey bir video üretir, `reels` release'ine yükler ve issue'ya linkler (2026-12-10)
- [ ] İlk canlı günde Reel linkini telefondan aç, indir ve Instagram'da Reel olarak paylaş
- [ ] (Sonra) instagram modunda Reel'i otomatik paylaş
```

In `SETUP.md`, in the section that describes what a run produces, add one sentence: "Her çalıştırma `posts/<tarih>/reel.mp4` dosyasını da üretir; canlı manuel çalıştırmada bu dosya `reels` release'ine yüklenir ve issue'da linklenir."

- [ ] **Step 3: Verify**

Run: `npx vitest run && npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/daily.yml TODO.md SETUP.md
git commit -m "ci: install FFmpeg for the Reel; document it"
```

- [ ] **Step 5: CI dry run (after push, with the user's go-ahead)**

Trigger `daily-post` with `dry_run: true`; download the `carousel-<run id>` artifact and check `posts/<date>/reel.mp4` plays, has Turkish letters right and keeps text clear of the Reels UI.
