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
