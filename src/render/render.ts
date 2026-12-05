import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Page } from "playwright";
import { slideHtml, slidePictureFile, type Crop, type RenderInput } from "./editorial.js";

/** Every face the slides use, checked with Turkish letters so a missing latin-ext subset is caught too. */
export const REQUIRED_FONTS = [
  "400 64px 'Instrument Serif'",
  "italic 400 64px 'Instrument Serif'",
  "400 28px 'Inter Tight'",
  "500 28px 'Inter Tight'",
];
const SAMPLE = "Ağ ışığı göç, ŞÜÖÇİ";

async function assertFontsLoaded(page: Page): Promise<void> {
  const missing = await page.evaluate(async ({ fonts, sample }) => {
    await document.fonts.ready;
    const bad: string[] = [];
    for (const f of fonts) {
      const loaded = await document.fonts.load(f, sample);
      if (loaded.length === 0 || !document.fonts.check(f, sample)) bad.push(f);
    }
    return bad;
  }, { fonts: REQUIRED_FONTS, sample: SAMPLE });
  if (missing.length) throw new Error(`Fonts not loaded in the slide page: ${missing.join(", ")}`);
}

/** The info strip is about 952x600 px; zoom so the picture is upscaled at most this much. */
const STRIP = { w: 952, h: 600 };
const MAX_UPSCALE = 1.6;
const MAX_ZOOM = 2.2;

/**
 * Picks the n most detailed, well separated regions of the picture (brightness and contrast on a 6x6 grid)
 * and a zoom that keeps it sharp, so each info slide shows a different part of the same picture.
 */
export async function infoCrops(page: Page, image: Buffer, n: number): Promise<Crop[]> {
  // A data URL on a blank page keeps the canvas readable (a file:// image would taint it).
  await page.goto("about:blank");
  const r = await page.evaluate(async ({ n, src }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const G = 6, W = 96, H = Math.max(1, Math.round((96 * img.naturalHeight) / img.naturalWidth));
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d")!;
    ctx.drawImage(img, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    const cells: { gx: number; gy: number; score: number }[] = [];
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
      let sum = 0, sq = 0, k = 0;
      for (let y = Math.floor((gy * H) / G); y < Math.floor(((gy + 1) * H) / G); y++)
        for (let x = Math.floor((gx * W) / G); x < Math.floor(((gx + 1) * W) / G); x++) {
          const o = (y * W + x) * 4;
          const l = 0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2];
          sum += l; sq += l * l; k++;
        }
      const mean = sum / Math.max(1, k);
      const std = Math.sqrt(Math.max(0, sq / Math.max(1, k) - mean * mean));
      // Keep away from the edges: a crop centred there is mostly border.
      const edge = gx === 0 || gy === 0 || gx === G - 1 || gy === G - 1 ? 0.6 : 1;
      cells.push({ gx, gy, score: (std + 0.4 * mean) * edge });
    }
    cells.sort((a, b) => b.score - a.score);
    const picked: typeof cells = [];
    for (const c of cells) {
      if (picked.length >= n) break;
      if (picked.every((p) => Math.max(Math.abs(p.gx - c.gx), Math.abs(p.gy - c.gy)) >= 2)) picked.push(c);
    }
    return { w: img.naturalWidth, h: img.naturalHeight, points: picked.map((c) => ({ x: ((c.gx + 0.5) / G) * 100, y: ((c.gy + 0.5) / G) * 100 })) };
  }, { n, src: `data:image/jpeg;base64,${image.toString("base64")}` });
  const cover = Math.max(STRIP.w / r.w, STRIP.h / r.h);
  const zoom = Math.round(Math.min(MAX_ZOOM, Math.max(1, MAX_UPSCALE / cover)) * 100) / 100;
  const points = [...r.points];
  while (points.length < n) points.push({ x: 50, y: 50 });
  return points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), zoom }));
}

export async function renderCarousel(input: RenderInput, outDir: string): Promise<string[]> {
  const dir = resolve(outDir);
  const htmlDir = join(dir, "html");
  await mkdir(htmlDir, { recursive: true });
  await writeFile(join(htmlDir, "bg.jpg"), input.image);
  for (const [i, p] of (input.slidePictures ?? []).entries()) if (p.kind === "own") await writeFile(join(htmlDir, slidePictureFile(i + 1)), p.image);

  const kinds: ("cover" | "info" | "closing")[] = ["cover", ...input.content.slides.map(() => "info" as const), "closing"];
  const total = kinds.length;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
    // Only "detail" slides take regions of the cover picture, each a different one; "whole" shows all of it.
    const detailSlides = input.content.slides.map((_, i) => i).filter((i) => (input.slidePictures?.[i]?.kind ?? "detail") === "detail");
    const crops = await infoCrops(page, input.image, detailSlides.length);
    const regions = input.content.slides.map((_, i) => detailSlides.indexOf(i));
    const out: string[] = [];
    for (let i = 0; i < total; i++) {
      const htmlPath = join(htmlDir, `${String(i + 1).padStart(2, "0")}.html`);
      const region = kinds[i] === "info" ? regions[i - 1] : -1;
      const crop = region >= 0 ? crops[region] : undefined;
      await writeFile(htmlPath, slideHtml(kinds[i], input, i, total, crop), "utf8");
      await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
      await assertFontsLoaded(page);
      const jpg = join(dir, `${String(i + 1).padStart(2, "0")}.jpg`);
      await page.screenshot({ path: jpg, type: "jpeg", quality: 90, clip: { x: 0, y: 0, width: 1080, height: 1350 } });
      out.push(jpg);
    }
    return out;
  } finally {
    await browser.close();
  }
}
