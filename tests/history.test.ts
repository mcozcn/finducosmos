import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadHistory, saveHistory, recentTitles, recentNewsUrls, lastCategory, isPublished, loadTitleList, nextFreeSlot } from "../src/history.js";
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

  it("nextFreeSlot gives the day, then <day>-2, then null when both are done", () => {
    expect(nextFreeSlot([], "2026-11-20", 2)).toBe("2026-11-20");
    expect(nextFreeSlot([entry("2026-11-20", "a")], "2026-11-20", 2)).toBe("2026-11-20-2");
    expect(nextFreeSlot([entry("2026-11-20", "a"), entry("2026-11-20-2", "b")], "2026-11-20", 2)).toBeNull();
    expect(nextFreeSlot([entry("2026-11-20", "a")], "2026-11-20", 1)).toBeNull();
  });

  it("recentNewsUrls returns the news links of the newest n entries; entries without one are ignored", () => {
    const list: HistoryEntry[] = [
      { ...entry("2026-11-18", "old"), newsUrl: "https://n/old" },
      entry("2026-11-19", "timeless"),
      { ...entry("2026-11-20", "new"), newsUrl: "https://n/new" },
    ];
    expect(recentNewsUrls(list)).toEqual(["https://n/new", "https://n/old"]);
    expect(recentNewsUrls(list, 2)).toEqual(["https://n/new"]);
  });
});

describe("loadTitleList", () => {
  it("reads a JSON array of titles, and is empty when the file is missing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fc-titles-"));
    try {
      expect(await loadTitleList(join(dir, "none.json"))).toEqual([]);
      await writeFile(join(dir, "t.json"), JSON.stringify([" Mimas ", "", "Pluto"]));
      expect(await loadTitleList(join(dir, "t.json"))).toEqual(["Mimas", "Pluto"]);
      await writeFile(join(dir, "bad.json"), JSON.stringify({ a: 1 }));
      await expect(loadTitleList(join(dir, "bad.json"))).rejects.toThrow(/array of titles/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
