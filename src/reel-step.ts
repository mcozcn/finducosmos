import type { ReleaseClient } from "./release.js";
import type { ReelInput, renderReel } from "./render/reel.js";

export const REEL_RENDER_TIMEOUT_MS = 330_000;
const ATTEMPTS = 2;

const short = (err: unknown) => String((err as Error)?.message ?? err).replace(/\s+/g, " ").slice(0, 200);

/** Renders the day's Reel, trying once more after a failure or a hung render. The Reel is the post, so a second failure throws. */
export async function renderWithRetry(
  render: typeof renderReel, input: ReelInput, outDir: string, timeoutMs = REEL_RENDER_TIMEOUT_MS,
): Promise<string> {
  let last: unknown;
  for (let i = 1; i <= ATTEMPTS; i++) {
    let timer: NodeJS.Timeout | undefined;
    try {
      // execFile's own timeout can be defeated by a grandchild holding stdio open; bound the whole render here.
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
      });
      return await Promise.race([render(input, outDir), timeout]);
    } catch (err) {
      last = err;
      console.warn(`Reel render attempt ${i} failed: ${short(err)}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Reel render failed twice: ${short(last)}`);
}

export async function uploadReel(releases: ReleaseClient, date: string, file: string): Promise<string> {
  return releases.uploadAsset(`reel-${date}.mp4`, file);
}

/** How to post the Reel, then the link to download it. */
export function reelSection(url: string): string[] {
  return [
    "### Nasıl paylaşılır",
    "1. Aşağıdaki linkten videoyu telefona indir.",
    "2. Instagram → + → Reel → videoyu seç.",
    "3. İstersen müzik ekle.",
    "4. Caption'ı kopyalayıp yapıştır → Paylaş.",
    "5. Paylaştıktan sonra bu issue'yu kapat.",
    "",
    "### Reel",
    "",
    `[🎬 Reel videosunu indir](${url})`,
    "",
  ];
}
