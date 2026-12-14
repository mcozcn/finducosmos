# English, Reels-only Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every day the bot makes one English vertical Reel, plus its English caption, and hands it over in a GitHub issue. Carousel cards and Instagram auto-posting are removed. The Reel gets a new "observation log" type design.

**Architecture:**
- The writer produces a `ReelContent`: title, subject and 2-3 scenes of short on-screen lines.
- `illustrate` picks scene pictures, renders the Reel with HyperFrames, grabs one frame per scene and has Claude review those frames. A rejected scene picture is swapped for the next option and the Reel is re-rendered.
- The video goes to the `reels` release. Only `content.json` and `caption.txt` are committed. The issue carries the video link and the caption.

**Tech Stack:**
- TypeScript, Node ≥24
- vitest, zod
- HyperFrames 0.10.30 (pinned)
- FFmpeg
- `@fontsource-variable/archivo`, `@fontsource/ibm-plex-mono`
- GitHub Actions

**Spec:** `docs/superpowers/specs/2026-12-14-english-reels-only-design.md`. Read it before any task. It holds the exact type sizes, colours and ban list.

## Global Constraints

**Content and language**
- Everything the audience sees is English: video text, caption and hashtags. GitHub issue text stays Turkish.
- Use NASA images only. Never AI-generated images.
- Do not modify existing `posts/2026-12-04` … `posts/2026-12-14` folders, and do not touch the untracked `assets/logo-cosmos-profile.png`.

**Reel layout and timing**
- The Reel text stays bottom centre, like subtitles. The line block ends at y 1690 and the credit sits at y 1720. This is user-approved; do not move it.
- Reel: 1080×1920, 30 fps. Total length ≤ 45 s. Keep the timing formulas: line `max(1.6, 0.6 + 0.3 × words)`, cover `max(3.5, …)`, closing 3.5 s.

**Type design ban list:**
- no serif italic accent;
- no gold `#f1d7a6` or any accent colour;
- no letter-spacing above 0.06em;
- no uppercase eyebrow labels;
- no Orbitron, Space Grotesk, Space Mono, Exo or Audiowide;
- no glow, sparkle, lens flare or gradient text;
- no emoji in the video;
- no borders, cards or glass boxes behind text.

**Tooling and process**
- HyperFrames telemetry stays off: `HYPERFRAMES_NO_TELEMETRY=1` and `DO_NOT_TRACK=1` on every hyperframes call.
- Every task ends with `npm run typecheck` clean and `npm test` green.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Work on branch `english-reels`, never on `main`. Do not push; the controller pushes.

## File map

| File | After this plan |
| --- | --- |
| `src/types.ts` | `ReelContent`, `StoryScene`, `CATEGORY_LABEL_EN`; `TopicChoice.title`; `SourceMaterial.imageUrl`; carousel types gone |
| `src/schemas.ts` | `TopicSchema` (`title`), `ReelSchema`, `VerifySchema` |
| `src/topic.ts`, `src/write.ts`, `src/verify.ts`, `src/pictures.ts` | English prompts, new content model |
| `src/caption.ts` | English footer and hashtags |
| `src/review.ts` | `reviewFrames` over Reel stills |
| `src/render/text.ts` (new) | `emphasize`, `escapeHtml`, `SlidePicture` (moved from `editorial.ts`) |
| `src/render/reel.ts` | new type design; consumes `ReelContent`; exports `reelPlan`, `renderReel`, `reelFrameTimes` |
| `src/render/frames.ts` (new) | `extractFrames(video, times, outDir, run)` via ffmpeg |
| `src/render/render.ts`, `src/render/editorial.ts`, `src/instagram.ts`, `src/refresh-token.ts` | deleted |
| `src/reel-step.ts` | `renderWithRetry`, `uploadReel`, `reelSection` |
| `src/pipeline.ts`, `src/redo.ts`, `src/main.ts`, `src/config.ts`, `src/sources.ts` | Reel-only manual flow |
| `scripts/style-frames.ts` (new) | renders the style-frame stills for user approval |
| `.github/workflows/daily.yml`, `README.md`, `SETUP.md`, `package.json` | updated |

---

### Task 1: New type design + style frames (USER APPROVAL GATE)

Restyle the Reel to the spec's §5 "observation log" design, still on the current content model, and produce three still frames for the user to approve. After this task the controller stops and shows the frames to the user. Tasks 2+ start only after approval, together with any changes the user asks for.

**Files:**
- Modify: `src/render/reel.ts`
- Modify: `src/types.ts`
- Modify: `package.json`
- Create: `scripts/style-frames.ts`
- Test: `tests/reel.test.ts`

**Interfaces:**
- Produces: `ReelInput` gains `subject?: string`. It is shown above the cover title when present. Task 3 makes it required.
- Produces: `CATEGORY_LABEL_EN: Record<Category, string>` in `src/types.ts`, with these labels:
  - `solar_system: "Solar System"`
  - `stars_galaxies: "Stars & Galaxies"`
  - `black_holes: "Black Holes"`
  - `missions_history: "Missions & History"`
  - `scale: "Scale"`
  - `apod: "Picture of the Day"`

- [ ] **Step 1: Fonts.** `npm i @fontsource-variable/archivo@^5.3.1 @fontsource/ibm-plex-mono@^5.3.2` and `npm rm @fontsource/instrument-serif @fontsource/inter-tight`. Replace `FONT_FILES` / `FONT_FACES` in `reel.ts`:
  ```ts
  const FONT_FILES = [
    { pkg: "@fontsource-variable/archivo", file: "archivo-latin-wdth-normal.woff2", family: "Archivo", weight: "100 900", stretch: "62% 125%" },
    { pkg: "@fontsource-variable/archivo", file: "archivo-latin-ext-wdth-normal.woff2", family: "Archivo", weight: "100 900", stretch: "62% 125%", ext: true },
    { pkg: "@fontsource/ibm-plex-mono", file: "ibm-plex-mono-latin-400-normal.woff2", family: "IBM Plex Mono", weight: "400" },
    { pkg: "@fontsource/ibm-plex-mono", file: "ibm-plex-mono-latin-500-normal.woff2", family: "IBM Plex Mono", weight: "500" },
  ];
  ```
  - Each entry becomes `@font-face { font-family; font-weight; font-stretch (if set); src: url("assets/fonts/<file>") format("woff2"); unicode-range: LATIN or LATIN_EXT }`.
  - `renderReel` copies with `import.meta.resolve(`${f.pkg}/files/${f.file}`)`.
  - Check that each file exists in `node_modules` (`ls node_modules/@fontsource-variable/archivo/files`). If the latin-ext wdth file is missing, drop that entry.
  - Select the Archivo width with `font-stretch` (e.g. `font-stretch: 82%`) or `font-variation-settings: "wdth" 82`. Verify in the rendered frame that the width actually changes.
- [ ] **Step 2: Restyle CSS and markup** exactly as spec §5. Use these names, all background-free:
  - Base: `#root` background `#06070b`, colour `#eef1f5`. Define a secondary colour `rgba(238,241,245,0.62)`.
  - `.perde`: one bottom-only neutral gradient, transparent down to 62% of the height, then `rgba(6,7,11,0.9)` from 74% to 100%. Delete the top darkening. `.perde.alt` follows the same rule for the "fit" layout.
  - `.marka`: Archivo 600, `font-stretch: 125%`, 30px, lowercase text `finducosmos`, centred at top y 300, `text-shadow: 0 1px 12px rgba(0,0,0,0.6)`.
  - Cover:
    - `.konu` (subject): IBM Plex Mono 500, 30px, letter-spacing 0.02em, secondary colour, centred, placed 28px above the title block.
    - `.kapak-baslik`: Archivo 600, `font-stretch: 82%`, 100px, line-height 1.0, letter-spacing −0.015em, bottom edge at y 1660 (`bottom: 260px`), width 840, centred.
    - `.kapak-baslik em`: font-style normal, weight 800, same colour.
    - The cover category goes into `.kredi`.
  - Scene label `.baslik`: IBM Plex Mono 500, 28px, secondary colour, no uppercase, letter-spacing 0.02em. Text is `0N/0M  <label>`: two spaces, then the heading. Top is `lineTop - 64`.
  - Lines `.satir > div`: Archivo 400, `font-stretch: 100%`, 76px, line-height 1.08. `em` is weight 700, normal style, same colour. Size classes: `orta` 62px, `kucuk` 52px. Recompute `LINE_METRICS.perRow` for the new widths: base 24, orta 30, kucuk 36. These are deliberately low estimates.
  - `.kredi`: IBM Plex Mono 400, 22px, secondary colour, y 1720. Scene credit text is `Image · <credit>`.
  - Closing:
    - `#kapanis-ad`: Archivo 600, `font-stretch: 125%`, 84px.
    - `#kapanis-cta`: Archivo 400, 36px, secondary colour, text `Follow for a new piece of the universe every day`.
    - `#kapanis-kredi`: Plex Mono 22px, text `Images · <credits>`.
    - No colour accent anywhere.
  - Motion:
    - Keep the line mask rise.
    - Labels (`.baslik`, `.konu`) fade in over 0.3 s (`opacity 0→1`, no x shift).
    - The cover title stays visible from frame 0.
  - `<html lang="en">`. Cover category uses `CATEGORY_LABEL_EN`.
- [ ] **Step 3: Update `tests/reel.test.ts`.**
  - Expectations that check old strings (`Instrument Serif`, `#f1d7a6`, `Kaydet & takip et`, `.baslik { top: …}` values) change to the new values: `.baslik` top is `lineTop - 64`.
  - Add this test:
    ```ts
    it("uses only the approved type design", () => {
      const files = reelProjectFiles(reelPlan(sampleInput));
      const all = Object.values(files).filter((v): v is string => typeof v === "string").join("\n");
      expect(all).toContain('"Archivo"');
      expect(all).toContain('"IBM Plex Mono"');
      for (const banned of ["Instrument Serif", "#f1d7a6", "italic", "uppercase", "Space Grotesk", "Orbitron"]) expect(all).not.toContain(banned);
      expect([...all.matchAll(/letter-spacing:\s*([\d.]+)em/g)].every((m) => Number(m[1]) <= 0.06)).toBe(true);
      expect(all).toContain("Follow for a new piece of the universe every day");
    });
    ```
    Use the existing test file's sample input. Add `subject: "Crab Nebula · M1"` and check that `.konu` contains it.
- [ ] **Step 4: `scripts/style-frames.ts`.** Run with `npx tsx scripts/style-frames.ts <outDir>`.
  - Build a `ReelInput` from English sample content with these values:
    - title `The star that *Chinese* astronomers saw in daylight`
    - subject `Crab Nebula · M1`
    - 3 slides, `reel` lines such as `It blazed in the sky for 23 days`, `Visible even at *noon*`, `What it left behind is still expanding`
    - headings `A guest star`, `Seen by day`, `Still growing`
    - category `stars_galaxies`, credit `NASA, ESA, J. Hester (ASU)`
  - Picture: `posts/2026-12-14`'s source. Download `https://images-assets.nasa.gov/image/PIA03606/PIA03606~orig.jpg`; if that 404s, use `~large.jpg`.
  - Render with `renderReel` and run `hyperframes check` in `<outDir>/reel`.
  - Extract stills with ffmpeg: `ffmpeg -ss <t> -i reel.mp4 -frames:v 1 <outDir>/frame-cover.jpg`, at t=1.0 for the cover, the middle of scene 2's first line, and closing+1.5 s. Print the three paths.
  - The script is a dev tool. It is not run in tests or CI, and it uses the same telemetry env.
- [ ] **Step 5: Run it.**
  - `npx tsx scripts/style-frames.ts posts/e2e-reel/style`. `posts/e2e-reel` is gitignored.
  - Open the three JPGs and check against the ban list and the spec sizes.
  - Check that the subject, title, label, line and credit do not collide, and that the text ends above y 1690 / 1720.
  - Fix anything off, then re-run.
- [ ] **Step 6:** `npm run typecheck && npm test`, then commit: `feat: observation-log type design for the Reel`.
- [ ] **Step 7 (controller):** Show the three stills to the user, then STOP until the user approves. Apply requested changes as fix rounds of this task.

---

### Task 2: Reel becomes the only product (remove carousel + Instagram mode)

The content model is still the current (Turkish) one; Task 3 switches it. Here the pipeline's product changes: no cards, no Instagram mode, frame review, render retry, and a new issue.

**Files:**
- Delete: `src/render/render.ts`, `src/instagram.ts`, `src/refresh-token.ts`, `tests/render.test.ts`, `tests/instagram.test.ts`
- Create: `src/render/text.ts`, `src/render/frames.ts`, `tests/frames.test.ts`
- Modify: `src/render/editorial.ts` → delete it after moving `emphasize`, `escapeHtml`, `SlidePicture`, `slidePictureFile` (if still used) into `src/render/text.ts`; update every import.
- Modify: `src/render/reel.ts` (add `reelFrameTimes`), `src/review.ts`, `src/reel-step.ts`, `src/pipeline.ts`, `src/redo.ts`, `src/main.ts`, `src/config.ts`, `package.json`
- Test: `tests/review.test.ts`, `tests/pipeline.test.ts`, `tests/redo.test.ts`, `tests/reel.run.test.ts`, `tests/config.test.ts`, `tests/reel.test.ts`

**Interfaces:**
- Produces in `src/render/reel.ts`:
  ```ts
  export interface ReelFrame { time: number; what: "cover" | "scene" | "closing"; scene?: number /* 1-based */; text: string }
  export function reelFrameTimes(plan: ReelPlan): ReelFrame[]
  ```
  - cover: `min(1.0, cover.duration / 2)`, text = title without `*`.
  - each scene n: the time is `scene.start + longestLine.start + 0.6`, capped at `scene.start + scene.duration - 0.1`. Line `start` values are scene-relative; check this in `reelPlan` and adapt. The text is the longest line.
  - closing: `closing.start + 1.5`, text `"closing card"`.
- Produces in `src/render/frames.ts`:
  ```ts
  export async function extractFrames(video: string, frames: ReelFrame[], outDir: string, run: RunCommand = defaultRun): Promise<Array<ReelFrame & { file: string }>>
  ```
  - Runs `ffmpeg -v error -y -ss <time> -i <video> -frames:v 1 -vf scale=540:-2 <outDir>/frame-<i>.jpg` per frame, with `timeoutMs` 30_000.
  - Export `RunCommand` and `defaultRun` from `reel.ts`, or move them into `frames.ts` and import them in `reel.ts`.
- Produces in `src/review.ts`:
  ```ts
  export const ReviewSchema = z.object({
    problems: z.array(z.object({ frame: z.number().int(), detail: z.string() })), // detail in Turkish
    coverPictureBad: z.boolean(),
    badPictureScenes: z.array(z.number().int()), // 1-based scene numbers
  });
  export async function reviewFrames(args: { askJson: AskJson; frames: Array<ReelFrame & { file: string }> }): Promise<Review>
  ```
  - System prompt: the last check before a vertical space Reel is posted. Open every still with the Read tool.
  - Keep the current checklist, adapted. The checks are:
    - broken letters;
    - cut-off, overflowing or overlapping text, or text that is hard to read on the picture;
    - a picture that shows a different object than the line;
    - an empty, blurry or defective picture (black blocks, collage panels);
    - two scenes with the same picture area;
    - wrong or missing credit.
  - Remove the Turkish-letter check (Task 3 makes the text English); keep "write each problem in Turkish".
  - `readDirs: [dirname(frames[0].file)]`.
- Produces in `src/reel-step.ts`:
  ```ts
  export async function renderWithRetry(render: typeof renderReel, input: ReelInput, outDir: string, timeoutMs = REEL_RENDER_TIMEOUT_MS): Promise<string> // 2 attempts, each raced against timeoutMs; throws Error("Reel render failed twice: <last message>")
  export async function uploadReel(releases: ReleaseClient, date: string, file: string): Promise<string> // uploadAsset(`reel-${date}.mp4`, file)
  export function reelSection(url: string): string[] // "### Reel" + link + Turkish how-to (see Step 5)
  ```
  `makeReel` and `ReelResult` are deleted.
- Produces in `src/pipeline.ts`:
  - `illustrate(d, topic, source, content, outDir)` returns `{ video: string; review: Review | null; pictures: SlidePictureChoice[] }`.
  - `PipelineDeps` loses `publishMode`, `instagram` and `render`. `renderReel` becomes required: `renderReel: typeof renderReel`. It gains `extractFrames: typeof extractFrames`.
  - `issues` and `releases` remain: `IssueClient | null` and `ReleaseClient | null`, needed for live runs.

- [ ] **Step 1: Move the helpers to `src/render/text.ts`.** Write a failing test in `tests/reel.test.ts` that imports `emphasize` and `escapeHtml` from `../src/render/text.js`, then move the helpers. Delete `editorial.ts`, `render.ts` and `tests/render.test.ts`. Fix imports, and keep the run green.
- [ ] **Step 2: `reelFrameTimes` and `extractFrames`.**
  - Tests in `tests/reel.test.ts`: for the sample plan, the cover time is ≤ 1, there is one frame per scene within its scene's range, and the closing time is inside the closing.
  - Tests in `tests/frames.test.ts`, using a fake `run` that records args and writes nothing: the ffmpeg args contain `-ss`, the right time, `-frames:v 1` and output names `frame-1.jpg`…; the result keeps `what`, `scene` and `text`.
  - Implement both.
- [ ] **Step 3: `reviewFrames`.**
  - Rewrite `tests/review.test.ts`:
    - the user prompt lists every frame path in order, with `cover`, `scene N: <text>` or `closing card`;
    - the schema keys are `problems`, `coverPictureBad` and `badPictureScenes`;
    - `readDirs` is the frames dir.
  - Implement it, and delete `reviewCards`.
- [ ] **Step 4: `reel-step.ts`.**
  - Tests: render fails once then succeeds → returns the file and called render twice. Fails twice → rejects with `/Reel render failed twice/`. A render that never resolves → times out (use `timeoutMs` 20 in the test).
  - `uploadReel` calls `uploadAsset("reel-2026-12-15.mp4", file)`.
  - Implement.
- [ ] **Step 5: pipeline and issue.**
  - `illustrate`:
    1. Choose pictures.
    2. `video = await renderWithRetry(d.renderReel, input, outDir)`.
    3. `frames = await d.extractFrames(video, reelFrameTimes(reelPlan(input)), join(outDir, "frames"))`.
    4. Run the review through a `checkFrames` wrapper that returns `null` on error, like `checkCards` today.
    5. Map `badPictureScenes` n to index `n - 1`, swap with `chosen.replace(i)`, re-render, re-extract and re-review once.
  - Keep the topic loop and fallback logic unchanged. The `attempt !== chosen` branch re-renders the fallback's Reel with `renderWithRetry`.
  - After content.json and caption.txt:
    - dry run → `return { status: "dry_run", date, files: [video] }`;
    - live → require `d.issues` and `d.releases`;
    - `url = await uploadReel(...)`;
    - commit only `content.json` and `caption.txt`;
    - no `rawUrl`/`waitForUrl` of cards;
    - open the issue, then save history as today.
  - `git.rawUrl` / `waitForUrl` stay in the deps type only if still used; otherwise remove them and their implementations in `src/git.ts` and their tests.
  - Delete `publishCarousel` handling.
  - `issueBody(p: { content; topic; caption; reelUrl: string; sourceUrl; review })`. Turkish text, with sections in this order:
    1. title line;
    2. review section (frame wording: `Kare N`);
    3. `### Nasıl paylaşılır`, with steps `1. Aşağıdaki linkten videoyu telefona indir.` `2. Instagram → + → Reel → videoyu seç.` `3. İstersen müzik ekle.` `4. Caption'ı kopyalayıp yapıştır → Paylaş.` `5. Paylaştıktan sonra bu issue'yu kapat.`;
    4. `### Reel` + `[🎬 Reel videosunu indir](url)`;
    5. `### Caption` code block;
    6. `Kaynak:`.
  - No `### Kartlar`.
  - Issue title: `🎬 ${date} · ${topic title}`.
  - Update `tests/pipeline.test.ts`:
    - fake `renderReel` writes a tiny file and returns its path;
    - fake `extractFrames` returns frame objects;
    - the review mock is keyed on `badPictureScenes`.
  - Assert that:
    - a dry run returns the video path and commits nothing;
    - a live run uploads once, commits exactly `posts/<d>/content.json` and `posts/<d>/caption.txt`, and the issue body contains the release URL and no `Kartlar`;
    - a bad scene 2 → `replace(1)` was called and the Reel was rendered twice;
    - a render failing twice → `runDailyPipeline` rejects.
- [ ] **Step 6: redo, main and config.**
  - `redoDay` uses the new `illustrate`. Dry run → return. Live → `uploadReel`, commit content.json and caption.txt, update the issue with the new `issueBody`.
  - `main.ts`:
    - remove the instagram client, `publishMode` and `renderCarousel`;
    - pass `renderReel`, `extractFrames`, and `releases` and `issues` when not a dry run.
  - `config.ts`: delete `publishMode` and `IG_API_VERSION`, plus their tests.
  - Delete `src/instagram.ts`, `tests/instagram.test.ts` and `src/refresh-token.ts`.
  - Remove the `refresh-token` script and `playwright` from `package.json`, and run `npm i`.
  - `grep -rn "instagram\|playwright\|publishMode\|renderCarousel" src tests` returns nothing; mentions in comments are updated too.
- [ ] **Step 7:** `npm run typecheck && npm test`, then commit: `feat: the Reel is the only product; frame review; drop carousel and Instagram mode`.

---

### Task 3: English content model

**Files:**
- Modify: `src/types.ts`, `src/schemas.ts`, `src/topic.ts`, `src/write.ts`, `src/verify.ts`, `src/pictures.ts`, `src/caption.ts`, `src/review.ts`, `src/render/reel.ts`, `src/sources.ts`, `src/pipeline.ts`, `src/redo.ts`, `src/history.ts` (only if it reads `titleTr`)
- Test: `tests/write.test.ts`, `tests/verify.test.ts`, `tests/topic.test.ts`, `tests/caption.test.ts`, `tests/pictures.test.ts`, `tests/sources.test.ts`, `tests/reel.test.ts`, `tests/pipeline.test.ts`, `tests/redo.test.ts`, `tests/reel.e2e.test.ts`

**Interfaces:**
- Produces in `src/types.ts`; delete `Slide` and `CarouselContent`:
  ```ts
  export interface StoryScene { label: string; lines: string[]; imageQueriesEn?: string[] }
  export interface ReelContent { title: string; subject: string; scenes: StoryScene[]; caption: string; hashtags: string[] }
  export interface TopicChoice { category: Category; title: string; searchQueryEn: string; useApod: boolean; newsUrl?: string | null }
  export interface SourceMaterial { text: string; sourceUrl: string; credit: string; image: Buffer; imageUrl: string; extraPictures?: NewsPicture[] }
  ```
  `CATEGORY_LABEL_TR` stays; issue titles still use it.
- Produces in `src/schemas.ts`: `TopicSchema` with `title` ("Short English topic title, max 80 characters"). Remove `titleTr`.
  ```ts
  export const ReelSchema = z.object({
    title: z.string().describe("English cover hook, max 60 characters, opens a curiosity gap with a concrete detail; wrap exactly one word in *asterisks*"),
    subject: z.string().describe("Official name of the object or mission as the source gives it, max 32 characters, e.g. 'Crab Nebula · M1'; never invent a catalogue number"),
    scenes: z.array(z.object({
      label: z.string().describe("1-3 word name for this beat, sentence case, e.g. 'Same mirror'"),
      lines: z.array(z.string()).describe("1-3 short English lines (max 50 characters each), shown one at a time, each one complete idea; at most one word per scene in *asterisks*"),
      imageQueriesEn: z.array(z.string()).describe("2-3 varied English NASA Image Library searches (2-5 words each) for a picture of exactly what this scene says; for a spacecraft or mission also '<name> artist concept'"),
    })).describe("2 or 3 scenes that tell one story in order: setup, turn, payoff"),
    caption: z.string().describe("English Instagram caption body, 300-900 characters, no hashtags; adds to the scenes instead of repeating them and ends with one specific question"),
    hashtags: z.array(z.string()).describe("8-12 English hashtags without '#'"),
  });
  ```
- Produces in `src/write.ts`:
  - `writeReel(args): Promise<ReelContent>` and `writeVerifiedReel(args): Promise<{ content: ReelContent; verification: Verification }>`.
  - `shapeProblems(c: ReelContent)`. Every problem is fatal after the one rewrite. Throw `WriteError`. These are the problems:
    - scenes not 2-3;
    - lines not 1-3 per scene;
    - a line over 50 visible characters;
    - more than one `*word*` in a scene;
    - the title not exactly one `*word*`;
    - the title over 60 visible characters;
    - the subject over 32 characters or empty;
    - hashtags not 8-12. This one stays non-fatal: trim to 12 and warn, as today.
  - `reelLines` and `normalizeReel` are deleted. `stripEmoji` is applied to title, subject, labels and lines.
- Produces in `src/verify.ts`: `verifyReel({ askJson, content: ReelContent, sourceText })`. The sentences it checks: the title, `subject: <subject>`, `<label> — <line>` for every line, and the caption.
- Produces in `src/sources.ts`: `downloadPicture(...)` returns `{ image: Buffer; url: string } | null`. `findSource` sets `imageUrl`: the news cover `url`, APOD `hdurl ?? url`, or the library URL that succeeded. Update `pictures.ts` callers.
- Produces in `src/render/reel.ts`: `ReelInput { content: ReelContent; category; credit; image; slidePictures? }`.
  - `subject` comes from `content.subject`; drop the optional `subject` field added in Task 1.
  - A scene label shows `0N/0M  <label>`.
  - Lines come from `scene.lines`.
  - Update `scripts/style-frames.ts` to build a `ReelContent`.

- [ ] **Step 1: `topic.ts`.**
  - Prompt: "You choose one topic per day for an English-language Instagram page about space and astronomy … Write title in natural English."
  - `titleTr` becomes `title` everywhere, including `TopicRuleError.topic`, the pipeline logs and `tried`.
  - Normalise with `toLowerCase()`.
  - `history.ts` keeps `HistoryEntry.title`, and old Turkish entries are still compared.
  - Update `tests/topic.test.ts`.
- [ ] **Step 2: schema, types and writer.**
  - Write the failing `tests/write.test.ts` cases first:
    - valid content passes;
    - each rule above triggers a rewrite with the message in the user prompt;
    - a second violation throws `WriteError`;
    - emoji are stripped from lines.
  - Writer SYSTEM, in English:
    - "You write short vertical videos (Instagram Reels) for an English-language space and astronomy page."
    - Use ONLY source facts.
    - Story rules: cover hook, then setup, turn and payoff, and the scenes keep the cover's promise.
    - "each line is read in about two seconds, carries one idea and never ends mid-sentence"
    - "keep the source's concrete numbers and names in the lines"
    - "subject: the official name as the source gives it; never invent a catalogue number"
    - Banned phrases: "mysteries of the universe", "mind-blowing", "incredible journey", "you won't believe".
    - No emoji except at most two in the caption.
    - The caption adds to the scenes and ends with a question.
  - Implement.
- [ ] **Step 3: verify.**
  - Prompt: "compare English Instagram Reel text against an English NASA source text". Drop the Turkish number-format note; keep the unit conversion and rounding allowance.
  - Test the sentence list from Interfaces.
- [ ] **Step 4: pictures and review.**
  - `pictures.ts` works on `content.scenes`. The scene text is `label — lines.join(" ")`. Prompts say "English Instagram Reel" and "scene", not "Turkish carousel" and "slide"; `withImageQueries` prompts do the same.
  - `review.ts`: the frame text is English. Keep writing problems in Turkish.
  - Update tests.
- [ ] **Step 5: caption.**
  - `CORE_HASHTAGS = ["space", "astronomy", "nasa", "universe", "astrophotography"]`. Dedupe with `toLocaleLowerCase("en")`.
  - Footer lines: `📷 <credit>`, `Source: <url>`, `Follow for a new piece of the universe every day → @finducosmos`, a blank line, then tags.
  - Update `tests/caption.test.ts` with the exact expected footer.
- [ ] **Step 6: sources.**
  - `downloadPicture` returns `{ image, url }`; `imageUrl` is set on every `SourceMaterial`.
  - Update `tests/sources.test.ts`, and assert `imageUrl` for news, APOD and library sources.
- [ ] **Step 7: Reel, pipeline and redo.**
  - `reel.ts` consumes `ReelContent`. Pipeline: content.json `source` gains `imageUrl`; issue title `🎬 ${date} · ${topic.title}`; history title `topic.title`.
  - `redoDay`:
    - `if (!Array.isArray(saved.content?.scenes)) throw new Error(\`${date}: eski carousel biçimi, redo desteklenmiyor\`)`;
    - cover image = `await d.nasa.download(saved.source.imageUrl)`;
    - drop the NASA-library-only restriction;
    - `extraPictures` are not restored (the scenes re-pick from the NASA library).
  - Tests:
    - an old-format day rejects with that message;
    - a news-sourced new-format day re-renders, downloading `imageUrl`.
  - Update `tests/reel.e2e.test.ts` to build a `ReelContent` inline with a NASA picture, not old post files.
- [ ] **Step 8:**
  - `npm run typecheck && npm test`.
  - Run `npx tsx scripts/style-frames.ts posts/e2e-reel/style` again and look at the stills.
  - `grep -rn "Türk\|Turkish\|titleTr\|slides\b\|CarouselContent" src` is clean, except `CATEGORY_LABEL_TR` and the Turkish issue strings.
  - Commit: `feat: English Reel content model`.

---

### Task 4: CI, dependencies and docs

**Files:**
- Modify: `.github/workflows/daily.yml`, `README.md`, `SETUP.md`, `package.json`
- Test: `tests/reel.e2e.test.ts`, run locally

- [ ] **Step 1: Workflow.**
  - Remove the `npx playwright install` step.
  - ffmpeg and `hyperframes browser ensure` lose `continue-on-error`; replace their comments with "Required: the Reel is the day's only product."
  - Remove `PUBLISH_MODE`, `IG_USER_ID` and `IG_ACCESS_TOKEN` from env.
  - `redo_date` description: "Optional YYYY-MM-DD: re-pick pictures and re-render that day's Reel (same text), update its issue".
  - `dry_run` description: "Render only, do not upload or open an issue".
- [ ] **Step 1b: `exclude_topics` (dry-run helper for making several sample Reels).**
  - Add the workflow_dispatch input `exclude_topics` (string, default "", description "Optional, dry runs: topic titles to avoid, separated by |").
  - Pass it as env `EXCLUDE_TOPICS`.
  - In `main.ts`, split it on `|`, trim each entry, drop empties, and pass the result as `PipelineDeps.excludeTopics?: string[]`.
  - `runDailyPipeline` starts `tried` with these titles, so `pickTopic` avoids them. Add news links to `triedNews` too when an excluded title equals a news item title.
  - Test in `tests/pipeline.test.ts`: the first `pickTopic` call's `exclude` contains the given titles.
- [ ] **Step 2: Docs.** README and SETUP describe the English, Reel-only manual flow:
  - schedule;
  - how to post from the issue;
  - `ENABLE_SCHEDULE`;
  - dry run and redo.
  - Remove the Instagram mode, token refresh and carousel sections. Add one line saying that the `IG_*` secrets are no longer used and may be deleted by the owner.
- [ ] **Step 3:**
  - `npm ci && npm run typecheck && npm test`.
  - `REEL_E2E=1 npx vitest run tests/reel.e2e.test.ts` passes.
  - `npx hyperframes check` on the e2e project has no errors.
  - Commit: `chore: CI and docs for the Reel-only flow`.

---

### Task 5: Release and verification (controller, not a subagent)

- [ ] **Step 1: Final review.** Do a whole-branch review, then merge `english-reels` into `main` and push. The user approved merge and push of this work as part of "uygun yaz planı … iş bitince".
- [ ] **Step 2: Two CI dry runs, sequentially, waiting for each.** Each one uses `gh workflow run daily.yml -f dry_run=true`.
  - Download the artifacts.
  - Grab 4 frames per video.
  - Check: bottom-centre text; English; no ban-list items; no overflow; durations ≤ 45 s.
  - If neither picked a news topic, trigger one more dry run; we want at least one news topic and one library or APOD topic.
- [ ] **Step 3: 10 Reels for the user.**
  - Run dry runs sequentially until 10 successful videos exist, including the ones from Step 2. The concurrency group allows only one queued run.
  - Copy each `reel.mp4` and `caption.txt` into `posts/e2e-reel/ornekler-en/reel-NN.mp4` / `.txt`, numbered 01–10, and send them to the user.
  - Dry runs record no history, so pass every earlier sample's title with `-f exclude_topics="<t1>|<t2>|…"`. Read each title from the artifact's `content.json` `topic.title`. This yields 10 distinct topics.
  - Cap at 14 runs, and report any failed run with its log.
- [ ] **Step 4: Re-enable the schedule.** Run `gh variable set ENABLE_SCHEDULE --body true` only after the user approves the first videos. Ask in the wrap-up; do not do it unasked.
- [ ] **Step 5: Memory.** Update `finducosmos-instagram-automation.md` with these facts: English and Reels-only since 2026-12-14; carousel and Instagram mode removed; type design "observation log".
