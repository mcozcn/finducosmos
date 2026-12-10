import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReleaseClient } from "../src/release.js";

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))); });
async function mp4() {
  const d = await mkdtemp(join(tmpdir(), "fc-rel-"));
  dirs.push(d);
  const f = join(d, "reel.mp4");
  await writeFile(f, "video");
  return f;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("uploadAsset", () => {
  it("creates the reels release when missing and uploads the file", async () => {
    const calls: string[] = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/releases/tags/reels")) return json(404, { message: "Not Found" });
      if (url.endsWith("/releases") && init?.method === "POST") return json(201, { id: 5 });
      if (url.includes("/releases/5/assets?per_page=100")) return json(200, []);
      if (url.startsWith("https://uploads.github.com/")) return json(201, { browser_download_url: "https://github.com/o/r/releases/download/reels/reel-2026-12-10.mp4" });
      throw new Error(`unexpected ${url}`);
    });
    const url = await createReleaseClient({ repo: "o/r", token: "t", fetchFn: fetchFn as any }).uploadAsset("reel-2026-12-10.mp4", await mp4());
    expect(url).toBe("https://github.com/o/r/releases/download/reels/reel-2026-12-10.mp4");
    const create = fetchFn.mock.calls.find(([u, i]) => u.endsWith("/releases") && i?.method === "POST")!;
    expect(JSON.parse(String(create[1]!.body))).toMatchObject({ tag_name: "reels", prerelease: true });
    const upload = fetchFn.mock.calls.find(([u]) => u.startsWith("https://uploads.github.com/"))!;
    expect(upload[0]).toBe("https://uploads.github.com/repos/o/r/releases/5/assets?name=reel-2026-12-10.mp4");
    expect((upload[1]!.headers as Record<string, string>)["content-type"]).toBe("video/mp4");
  });

  it("replaces an asset with the same name", async () => {
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/releases/tags/reels")) return json(200, { id: 5 });
      if (url.includes("/releases/5/assets?per_page=100")) return json(200, [{ id: 77, name: "reel-2026-12-10.mp4" }]);
      if (url.endsWith("/releases/assets/77") && init?.method === "DELETE") return new Response(null, { status: 204 });
      if (url.startsWith("https://uploads.github.com/")) return json(201, { browser_download_url: "https://x/reel.mp4" });
      throw new Error(`unexpected ${url}`);
    });
    await createReleaseClient({ repo: "o/r", token: "t", fetchFn: fetchFn as any }).uploadAsset("reel-2026-12-10.mp4", await mp4());
    const order = fetchFn.mock.calls.map(([u, i]) => `${i?.method ?? "GET"} ${u.split("?")[0]}`);
    expect(order.indexOf("DELETE https://api.github.com/repos/o/r/releases/assets/77")).toBeLessThan(
      order.indexOf("POST https://uploads.github.com/repos/o/r/releases/5/assets"));
  });

  it("throws on a failed upload", async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.endsWith("/releases/tags/reels")) return json(200, { id: 5 });
      if (url.includes("/assets?per_page=100")) return json(200, []);
      return json(422, { message: "bad" });
    });
    await expect(createReleaseClient({ repo: "o/r", token: "t", fetchFn: fetchFn as any }).uploadAsset("a.mp4", await mp4())).rejects.toThrow(/HTTP 422/);
  });
});
