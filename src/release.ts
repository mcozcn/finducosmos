import { readFile } from "node:fs/promises";
import { httpError, withRetry } from "./retry.js";

export const REELS_TAG = "reels";

export interface ReleaseClient {
  /** Uploads (or replaces) an asset on the reels release and returns its public download URL. */
  uploadAsset(name: string, file: string): Promise<string>;
}

/** Uses the workflow's GITHUB_TOKEN (needs `contents: write`). One prerelease holds every day's video. */
export function createReleaseClient(opts: { repo: string; token: string; fetchFn?: typeof fetch }): ReleaseClient {
  const fetchFn = opts.fetchFn ?? fetch;
  const api = `https://api.github.com/repos/${opts.repo}`;
  const headers = { authorization: `Bearer ${opts.token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };

  const call = (label: string, url: string, init: RequestInit = {}, ok: (s: number) => boolean = (s) => s >= 200 && s < 300, timeoutMs = 30_000) =>
    withRetry(async () => {
      const res = await fetchFn(url, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(timeoutMs) });
      if (!ok(res.status)) throw httpError(`GitHub ${label}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`, res.status);
      return res;
    }, { label: `GitHub ${label}`, baseMs: 2000 });

  async function releaseId(): Promise<number> {
    const found = await call("release lookup", `${api}/releases/tags/${REELS_TAG}`, {}, (s) => s === 200 || s === 404);
    if (found.status === 200) return ((await found.json()) as { id: number }).id;
    const created = await call("release create", `${api}/releases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tag_name: REELS_TAG, name: "Günlük Reel videoları", body: "Botun her gün hazırladığı Reel videoları.", prerelease: true }),
    });
    return ((await created.json()) as { id: number }).id;
  }

  async function findAsset(id: number, name: string): Promise<number | null> {
    for (let page = 1; ; page++) {
      const res = await call("asset list", `${api}/releases/${id}/assets?per_page=100&page=${page}`);
      const assets = (await res.json()) as { id: number; name: string }[];
      const hit = assets.find((a) => a.name === name);
      if (hit) return hit.id;
      if (assets.length < 100) return null;
    }
  }

  return {
    async uploadAsset(name, file) {
      const id = await releaseId();
      const existing = await findAsset(id, name);
      if (existing !== null) await call("asset delete", `${api}/releases/assets/${existing}`, { method: "DELETE" });
      const data = await readFile(file);
      const res = await call("asset upload", `https://uploads.github.com/repos/${opts.repo}/releases/${id}/assets?name=${encodeURIComponent(name)}`, {
        method: "POST",
        headers: { "content-type": "video/mp4", "content-length": String(data.length) },
        body: data,
      }, undefined, 300_000);
      return ((await res.json()) as { browser_download_url: string }).browser_download_url;
    },
  };
}
