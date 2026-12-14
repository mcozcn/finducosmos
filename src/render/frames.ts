import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { defaultRun, type ReelFrame, type RunCommand } from "./reel.js";

const FRAME_TIMEOUT_MS = 30_000;

/** Grabs each frame of the rendered Reel as a half-size JPEG (frame-1.jpg, …) for the review. */
export async function extractFrames(
  video: string, frames: ReelFrame[], outDir: string, run: RunCommand = defaultRun,
): Promise<Array<ReelFrame & { file: string }>> {
  const dir = resolve(outDir);
  await mkdir(dir, { recursive: true });
  const out: Array<ReelFrame & { file: string }> = [];
  for (const [i, f] of frames.entries()) {
    const file = join(dir, `frame-${i + 1}.jpg`);
    await run("ffmpeg", ["-v", "error", "-y", "-ss", String(f.time), "-i", video, "-frames:v", "1", "-vf", "scale=540:-2", file], { cwd: dir, timeoutMs: FRAME_TIMEOUT_MS });
    out.push({ ...f, file });
  }
  return out;
}
