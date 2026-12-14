import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractFrames } from "../src/render/frames.js";
import type { ReelFrame } from "../src/render/reel.js";

const frames: ReelFrame[] = [
  { time: 1, what: "cover", text: "Title" },
  { time: 4.6, what: "scene", scene: 1, text: "A line" },
  { time: 10.3, what: "closing", text: "closing card" },
];

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))); });

describe("extractFrames", () => {
  it("grabs one scaled still per frame time with ffmpeg", async () => {
    const run = vi.fn(async () => {});
    const root = await mkdtemp(join(tmpdir(), "fc-frames-"));
    dirs.push(root);
    const out = join(root, "frames");
    const r = await extractFrames("/v/reel.mp4", frames, out, run);
    expect(run).toHaveBeenCalledTimes(3);
    const [cmd, args, opts] = run.mock.calls[1] as any;
    expect(cmd).toBe("ffmpeg");
    expect(args).toEqual(["-v", "error", "-y", "-ss", "4.6", "-i", "/v/reel.mp4", "-frames:v", "1", "-vf", "scale=540:-2", join(out, "frame-2.jpg")]);
    expect(opts.timeoutMs).toBe(30_000);
    expect(r.map((f) => f.file)).toEqual([1, 2, 3].map((i) => join(out, `frame-${i}.jpg`)));
    expect(r[1]).toMatchObject({ what: "scene", scene: 1, text: "A line", time: 4.6 });
    expect(r[2]).toMatchObject({ what: "closing", text: "closing card" });
  });
});
