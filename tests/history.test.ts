import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadHistory, saveHistory, recentTitles, lastCategory, isPublished } from "../src/history.js";
import type { HistoryEntry } from "../src/types.js";

const entry = (date: string, title: string, category: HistoryEntry["category"] = "solar_system"): HistoryEntry =>
  ({ date, title, category, status: "published", mediaId: `m-${date}` });

const dirs: string[] = [];
const tempDir = async () => { const d = await mkdtemp(join(tmpdir(), "fc-")); dirs.push(d); return d; };
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))); });

describe("history", () => {
  it("rejects a file that is not a JSON array", async () => {
    const p = join(await tempDir(), "history.json");
    await writeFile(p, JSON.stringify({ date: "2026-11-20" }));
    await expect(loadHistory(p)).rejects.toThrow("JSON array");
  });

  it("saves via a temp file and leaves nothing else behind", async () => {
    const dir = await tempDir();
    const p = join(dir, "history.json");
    await writeFile(p, "[]");
    await saveHistory(p, [entry("2026-11-20", "Satürn")]);
    expect(await readdir(dir)).toEqual(["history.json"]);
    expect(await loadHistory(p)).toEqual([entry("2026-11-20", "Satürn")]);
  });

  it("returns [] when the file does not exist", async () => {
    const dir = await tempDir();
    expect(await loadHistory(join(dir, "nope.json"))).toEqual([]);
  });

  it("round-trips entries as pretty JSON", async () => {
    const dir = await tempDir();
    const p = join(dir, "history.json");
    await saveHistory(p, [entry("2026-11-20", "Satürn")]);
    expect(await loadHistory(p)).toEqual([entry("2026-11-20", "Satürn")]);
    expect(await readFile(p, "utf8")).toContain('\n  {');
  });

  it("recentTitles returns the newest n titles", () => {
    const list = Array.from({ length: 70 }, (_, i) => entry(`2026-01-${String(i).padStart(2, "0")}`, `t${i}`));
    const titles = recentTitles(list, 60);
    expect(titles).toHaveLength(60);
    expect(titles[0]).toBe("t69");
    expect(titles).not.toContain("t9");
  });

  it("lastCategory is the category of the newest entry or null", () => {
    expect(lastCategory([])).toBeNull();
    expect(lastCategory([entry("2026-11-19", "a", "scale"), entry("2026-11-20", "b", "apod")])).toBe("apod");
  });

  it("isPublished matches the date", () => {
    const list = [entry("2026-11-20", "a")];
    expect(isPublished(list, "2026-11-20")).toBe(true);
    expect(isPublished(list, "2026-11-21")).toBe(false);
  });
});
