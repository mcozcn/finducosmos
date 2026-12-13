import { execFile } from "node:child_process";
import { copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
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
/** fit: a picture chosen for the slide, shown whole (panels, insets and labels must not be cut) over a blurred fill. */
export type Motion = "pan" | "push" | "pullback" | "fit";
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
      return { slide, picture, motion: "fit" as Motion, credit: pic.credit || input.credit, lines: reelLines(slide) };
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

/** Box a "fit" picture is shown whole in: above the heading and text, which start around y 1300. */
const FIT_TOP = 180;
const FIT_H = 1040;

const BASE_CSS = `
    #root { position: absolute; inset: 0; background: #0b0c14; color: #fff; overflow: hidden; }
    .cerceve { position: absolute; inset: 0; overflow: hidden; }
    .foto { position: absolute; inset: 0; }
    .foto img { position: absolute; top: 50%; left: 50%; }
    .perde { position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(11,12,20,0.55) 0%, rgba(11,12,20,0) 22%, rgba(11,12,20,0) 36%, rgba(11,12,20,0.88) 62%, rgba(11,12,20,0.95) 100%); }
    .dolgu { position: absolute; inset: 0; filter: blur(40px) brightness(0.4); transform: scale(1.1); }
    .dolgu img { position: absolute; top: 50%; left: 50%; }
    .sigdir { position: absolute; left: 0; top: ${FIT_TOP}px; width: ${REEL_W}px; height: ${FIT_H}px; }
    .sigdir img { display: block; width: 100%; height: 100%; object-fit: contain; }
    .perde.alt { background: linear-gradient(to bottom, rgba(11,12,20,0) 0%, rgba(11,12,20,0) 64%, rgba(11,12,20,0.9) 71%, rgba(11,12,20,0.95) 100%); }
    .marka { position: absolute; left: 120px; top: 300px; font: 500 28px/1 "Inter Tight"; letter-spacing: 0.18em; color: rgba(255,255,255,0.9); }
    .baslik { position: absolute; left: 120px; top: 790px; width: 840px; text-align: center; font: 500 32px/1 "Inter Tight"; letter-spacing: 0.16em; text-transform: uppercase; color: #f1d7a6; }
    .satir { position: absolute; left: 120px; top: 850px; width: 840px; text-align: center; overflow: hidden; }
    .satir > div { font: 400 84px/1.12 "Instrument Serif"; padding-bottom: 6px; }
    .satir.orta > div { font-size: 64px; }
    .satir.kucuk > div { font-size: 52px; }
    .satir em, .kapak-baslik em { font-style: italic; color: #f1d7a6; }
    .kapak-baslik { position: absolute; left: 120px; bottom: 230px; width: 840px; text-align: center; font: 400 92px/1.1 "Instrument Serif"; padding-bottom: 8px; }
    .kredi { position: absolute; left: 120px; top: 1720px; width: 840px; text-align: center; font: 400 28px/1.3 "Inter Tight"; color: rgba(255,255,255,0.8); }`;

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

function photo(id: string, picture: string, image: Buffer, duration: number, whole = false): { html: string; css: string } {
  const { w, h } = fit(image);
  if (whole) {
    // The picture fits the box whole; a blurred, darkened copy fills the rest of the vertical frame.
    return {
      css: `\n    #${id}-dolgu-img { width: ${w}px; height: ${h}px; margin-left: -${Math.round(w / 2)}px; margin-top: -${Math.round(h / 2)}px; }`,
      html: `    <div id="${id}-cerceve" class="cerceve clip" data-start="0" data-duration="${duration}" data-layout-allow-overflow>
      <div class="dolgu"><img id="${id}-dolgu-img" src="assets/img/${picture}" alt="" /></div>
      <div id="${id}-foto" class="sigdir"><img id="${id}-img" src="assets/img/${picture}" alt="" /></div>
      <div class="perde alt"></div>
    </div>`,
    };
  }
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
  // A whole picture only breathes: any pan or crop would cut its edges.
  if (motion === "fit") return `tl.fromTo(${f}, { scale: 1 }, { scale: 1.04, duration: ${duration}, ease: "sine.inOut" }, 0);`;
  if (motion === "pan") return `tl.fromTo(${f}, { scale: 1.08, x: ${slack} }, { scale: 1, x: ${-slack}, duration: ${duration}, ease: "sine.inOut" }, 0);`;
  if (motion === "push") return `tl.fromTo(${f}, { scale: 1 }, { scale: 1.18, duration: ${duration}, ease: "sine.inOut" }, 0);`;
  // The zoom must end inside the scene (some last barely two seconds); the slow settle follows only if time is left.
  const zoom = round(Math.min(2.2, Math.max(0.6, duration - 0.4)));
  const end = round(0.2 + zoom);
  const rest = round(duration - end);
  const pull = `tl.fromTo(${f}, { scale: 3.2 }, { scale: 1, duration: ${zoom}, ease: "power2.inOut" }, 0.2);`;
  return rest > 0.2 ? `${pull}
      tl.to(${f}, { scale: 1.06, duration: ${rest}, ease: "none" }, ${end});` : pull;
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

/** Old posts read whole body sentences (up to 180 characters), so longer lines get a smaller size. */
function lineSize(text: string): string {
  const n = text.replace(/\*/g, "").length;
  return n <= 60 ? "" : n <= 110 ? " orta" : " kucuk";
}

/** Text ends here, just above the credit at 1720: the bottom of the frame, like a subtitle. */
const TEXT_BOTTOM = 1690;
/** Font size and a deliberately low estimate of characters per 840px row, per line size class. */
const LINE_METRICS: Record<string, { px: number; perRow: number }> = {
  "": { px: 84, perRow: 22 },
  " orta": { px: 64, perRow: 29 },
  " kucuk": { px: 52, perRow: 36 },
};

/** Estimated height of a line's box: rows × line height + the 6px descender padding. */
function lineHeight(text: string): number {
  const { px, perRow } = LINE_METRICS[lineSize(text)];
  const rows = Math.max(1, Math.ceil(text.replace(/\*/g, "").length / perRow));
  return Math.ceil(rows * px * 1.12) + 6;
}

function slideFile(p: ReelPlan, s: ReelScene): string {
  const ph = photo(s.id, s.picture, p.pictures[s.picture], s.duration, s.motion === "fit");
  const parts = [ph.html];
  const js = [motionJs(s.id, s.motion, p.pictures[s.picture], s.duration), enterJs(s.id, s.enter)];
  // Lines replace each other in one spot, so the scene's tallest line sets where the text starts:
  // the block then ends at TEXT_BOTTOM, and the heading sits just above it.
  const lineTop = TEXT_BOTTOM - Math.max(...s.lines.map((l) => lineHeight(l.text)));
  const css = `${ph.css}\n    .satir { top: ${lineTop}px; }\n    .baslik { top: ${lineTop - 60}px; }`;
  if (s.heading) {
    parts.push(`    <div id="${s.id}-baslik" class="baslik clip" data-start="0.2" data-duration="${round(s.duration - 0.2)}">${escapeHtml(s.heading)}</div>`);
    js.push(`tl.fromTo("#${s.id}-baslik", { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.4, ease: "power3.out" }, 0.2);`);
  }
  s.lines.forEach((l, i) => {
    const lid = `${s.id}-s${i + 1}`;
    parts.push(`    <div id="${lid}" class="satir${lineSize(l.text)} clip" data-start="${l.start}" data-duration="${l.duration}"><div>${emphasize(l.text)}</div></div>`);
    js.push(`tl.fromTo("#${lid} > div", { yPercent: 105 }, { yPercent: 0, duration: 0.45, ease: "power4.out" }, ${l.start});`);
  });
  parts.push(`    <div id="${s.id}-kredi" class="kredi clip" data-start="0" data-duration="${s.duration}">${escapeHtml(s.credit)}</div>`);
  return sceneFile(s.id, css, parts.join("\n"), js.filter(Boolean).join("\n      "));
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

export type RunCommand = (cmd: string, args: string[], opts: { cwd: string; timeoutMs: number }) => Promise<void>;

const execFileP = promisify(execFile);
const defaultRun: RunCommand = async (cmd, args, { cwd, timeoutMs }) => {
  // hyperframes honours both opt-outs; keep its usage telemetry off.
  const env = { ...process.env, DO_NOT_TRACK: "1", HYPERFRAMES_NO_TELEMETRY: "1" };
  await execFileP(cmd, args, { cwd, env, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 });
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
