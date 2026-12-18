import { readFile, rename, writeFile } from "node:fs/promises";
import { HISTORY_WINDOW } from "./config.js";
import type { Category, HistoryEntry } from "./types.js";

export async function loadHistory(path: string): Promise<HistoryEntry[]> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const data: unknown = JSON.parse(text);
  if (!Array.isArray(data)) throw new Error(`${path} must hold a JSON array of entries`);
  return data as HistoryEntry[];
}

export async function saveHistory(path: string, entries: HistoryEntry[]): Promise<void> {
  // Write beside the target, then rename: a crash mid-write cannot leave a truncated history.
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(entries, null, 2) + "\n", "utf8");
  await rename(tmp, path);
}

/** Entries are appended chronologically; newest is last. */
export function recentTitles(entries: HistoryEntry[], n = HISTORY_WINDOW): string[] {
  return entries.slice(-n).reverse().map((e) => e.title);
}

/** News links posted in the same window as recentTitles, newest first: a story is posted once. */
export function recentNewsUrls(entries: HistoryEntry[], n = HISTORY_WINDOW): string[] {
  return entries.slice(-n).reverse().flatMap((e) => (e.newsUrl ? [e.newsUrl] : []));
}

export function lastCategory(entries: HistoryEntry[]): Category | null {
  return entries.at(-1)?.category ?? null;
}

/** True when the day is already handled, whether posted by the bot or prepared for posting by hand. */
export function isPublished(entries: HistoryEntry[], date: string): boolean {
  return entries.some((e) => e.date === date && (e.status === "published" || e.status === "prepared"));
}

/**
 * The key of the day's first Reel not yet made: the day itself for the first, "<day>-2" for the second, and so
 * on up to perDay; null when all of them are done. The key names the posts folder, the release asset and the issue.
 */
export function nextFreeSlot(entries: HistoryEntry[], day: string, perDay: number): string | null {
  for (let slot = 1; slot <= perDay; slot++) {
    const key = slot === 1 ? day : `${day}-${slot}`;
    if (!isPublished(entries, key)) return key;
  }
  return null;
}

/**
 * A JSON array of topic titles, such as youtube-topics.json: Reels made outside the daily run (dry runs
 * uploaded to YouTube) that history.json does not know. Missing file → [].
 */
export async function loadTitleList(path: string): Promise<string[]> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const data: unknown = JSON.parse(text);
  if (!Array.isArray(data) || !data.every((t) => typeof t === "string")) throw new Error(`${path} must hold a JSON array of titles`);
  return data.map((t) => t.trim()).filter(Boolean);
}
