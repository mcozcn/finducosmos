/**
 * Dev tool, not run in tests or CI: renders a sample English Reel and pulls three stills
 * (cover, a scene line, closing) to judge the type design.
 * Usage: npx tsx scripts/style-frames.ts <outDir>
 */
import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { reelPlan, renderReel, type ReelInput } from "../src/render/reel.js";

const execFileP = promisify(execFile);
const env = { ...process.env, DO_NOT_TRACK: "1", HYPERFRAMES_NO_TELEMETRY: "1" };
const HYPERFRAMES_BIN = fileURLToPath(new URL("../node_modules/.bin/hyperframes", import.meta.url));
// The source picture of posts/2026-12-14 (Crab Nebula, Hubble).
const PICTURE_URLS = [
  "https://images-assets.nasa.gov/image/PIA03606/PIA03606~orig.jpg",
  "https://images-assets.nasa.gov/image/PIA03606/PIA03606~large.jpg",
];

async function download(): Promise<Buffer> {
  for (const url of PICTURE_URLS) {
    const res = await fetch(url);
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    console.warn(`${url}: HTTP ${res.status}`);
  }
  throw new Error("Could not download the NASA picture");
}

async function main(): Promise<void> {
  const arg = process.argv[2];
  if (!arg) throw new Error("Usage: npx tsx scripts/style-frames.ts <outDir>");
  const outDir = resolve(arg);
  await mkdir(outDir, { recursive: true });

  const input: ReelInput = {
    content: {
      title: "The star that *Chinese* astronomers saw in daylight",
      slides: [
        { heading: "A guest star", body: "b", reel: ["In 1054 a new star appeared in Taurus", "It blazed in the sky for 23 days"] },
        { heading: "Seen by day", body: "b", reel: ["Visible even at *noon*", "Brighter than every star in the night sky"] },
        { heading: "Still growing", body: "b", reel: ["What it left behind is still expanding", "About 1,500 kilometres every second"] },
      ],
      caption: "c",
      hashtags: [],
    },
    subject: "Crab Nebula · M1",
    category: "stars_galaxies",
    credit: "NASA, ESA, J. Hester (ASU)",
    image: await download(),
  };

  const plan = reelPlan(input);
  const video = await renderReel(input, outDir);
  try {
    const { stdout } = await execFileP(HYPERFRAMES_BIN, ["check", "."], { cwd: join(outDir, "reel"), env, maxBuffer: 32 * 1024 * 1024 });
    console.log(stdout);
  } catch (err) {
    // check exits non-zero on findings; show them and still pull the stills.
    const e = err as { stdout?: string; stderr?: string };
    console.log(e.stdout ?? "", e.stderr ?? "");
  }

  const scene2 = plan.scenes[1];
  const line = scene2.lines[0];
  const stills: [string, number][] = [
    ["frame-cover.jpg", 1.0],
    ["frame-scene.jpg", scene2.start + line.start + line.duration / 2],
    ["frame-closing.jpg", plan.closing.start + 1.5],
  ];
  for (const [name, t] of stills) {
    const out = join(outDir, name);
    await execFileP("ffmpeg", ["-y", "-loglevel", "error", "-ss", t.toFixed(2), "-i", video, "-frames:v", "1", "-q:v", "2", out]);
    console.log(out);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
