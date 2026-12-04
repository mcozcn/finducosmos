import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Page } from "playwright";
import { slideHtml, slideImageFile, type RenderInput } from "./editorial.js";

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

export async function renderCarousel(input: RenderInput, outDir: string): Promise<string[]> {
  const dir = resolve(outDir);
  const htmlDir = join(dir, "html");
  await mkdir(htmlDir, { recursive: true });
  await writeFile(join(htmlDir, "bg.jpg"), input.image);
  for (const [i, s] of (input.slideImages ?? []).entries()) if (s) await writeFile(join(htmlDir, slideImageFile(i + 1)), s.image);

  const kinds: ("cover" | "info" | "closing")[] = ["cover", ...input.content.slides.map(() => "info" as const), "closing"];
  const total = kinds.length;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
    const out: string[] = [];
    for (let i = 0; i < total; i++) {
      const htmlPath = join(htmlDir, `${String(i + 1).padStart(2, "0")}.html`);
      await writeFile(htmlPath, slideHtml(kinds[i], input, i, total), "utf8");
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
