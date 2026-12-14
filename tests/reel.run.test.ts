import { describe, it, expect, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The default runner's env is invisible to the fake-run tests, so stub execFile here.
const calls: { args: string[]; opts: { env?: NodeJS.ProcessEnv } }[] = [];
vi.mock("node:child_process", () => ({
  execFile: (_cmd: string, args: string[], opts: { env?: NodeJS.ProcessEnv }, cb: (e: Error | null, out?: unknown) => void) => {
    calls.push({ args, opts });
    writeFile(args[args.indexOf("-o") + 1], "mp4").then(() => cb(null, { stdout: "", stderr: "" }), cb);
  },
}));

const { renderReel } = await import("../src/render/reel.js");

describe("renderReel default runner", () => {
  it("renders with hyperframes telemetry turned off", async () => {
    const out = await mkdtemp(join(tmpdir(), "fc-reel-"));
    try {
      await renderReel({
        content: { title: "t", subject: "s", scenes: [{ label: "A", lines: ["One."] }, { label: "B", lines: ["Two."] }], caption: "c", hashtags: [] },
        category: "stars_galaxies", credit: "NASA", image: Buffer.from("img"),
      }, out);
      expect(calls[0].opts.env).toMatchObject({ DO_NOT_TRACK: "1", HYPERFRAMES_NO_TELEMETRY: "1" });
      expect(calls[0].opts.env?.PATH).toBe(process.env.PATH);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
