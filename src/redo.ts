import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildCaption } from "./caption.js";
import { loadHistory } from "./history.js";
import { illustrate, issueBody, slideCredits, type PipelineDeps } from "./pipeline.js";
import { uploadReel } from "./reel-step.js";
import type { SourceMaterial } from "./types.js";

/**
 * Re-illustrates an already prepared day with the current pipeline: same text, new scene pictures, Reel and review.
 * Only days in the Reel format (with scenes) can be redone. A news article's other pictures are not restored:
 * the scenes pick again from the NASA Image Library.
 * In a live run it uploads the new Reel, commits the day's content and points the day's issue at them.
 */
export async function redoDay(d: PipelineDeps, date: string): Promise<{ status: "dry_run" | "redone"; date: string; files: string[]; issueUrl?: string }> {
  const relDir = `posts/${date}`;
  const outDir = join(d.root, relDir);
  const saved = JSON.parse(await readFile(join(outDir, "content.json"), "utf8"));
  if (!Array.isArray(saved.content?.scenes)) throw new Error(`${date}: eski carousel biçimi, redo desteklenmiyor`);
  const imageUrl: string | undefined = saved.source?.imageUrl;
  if (!imageUrl) throw new Error(`${date}: content.json has no source.imageUrl to download the cover picture from`);
  const image = await d.nasa.download(imageUrl);
  const source: SourceMaterial = { text: saved.source.text, sourceUrl: saved.source.sourceUrl, credit: saved.source.credit, image, imageUrl };

  const { video, review, pictures } = await illustrate(d, saved.topic, source, saved.content, outDir);
  const caption = buildCaption(saved.content, { credit: slideCredits(source, pictures), sourceUrl: source.sourceUrl });
  await writeFile(join(outDir, "content.json"), JSON.stringify({ ...saved, slidePictures: pictures.map((p) => p.meta), review, caption }, null, 2) + "\n");
  await writeFile(join(outDir, "caption.txt"), caption + "\n");
  if (d.dryRun) return { status: "dry_run", date, files: [video] };
  if (!d.releases) throw new Error("GitHub release client is needed for a live redo");

  const reelUrl = await uploadReel(d.releases, date, video);
  const sha = d.git.commitAndPush([`${relDir}/content.json`, `${relDir}/caption.txt`], `post: ${date} redo pictures`);

  const issueUrl = (await loadHistory(join(d.root, "history.json"))).find((e) => e.date === date)?.issueUrl;
  const issueNumber = Number(/\/issues\/(\d+)/.exec(issueUrl ?? "")?.[1]);
  if (!d.issues || !issueUrl || !issueNumber) {
    console.warn(`No issue recorded for ${date}; the new Reel is at ${reelUrl}, its content committed at ${sha}`);
    return { status: "redone", date, files: [video] };
  }
  await d.issues.update(issueNumber, issueBody({ content: saved.content, topic: saved.topic, caption, reelUrl, sourceUrl: source.sourceUrl, review }));
  console.log(`Updated ${issueUrl}`);
  return { status: "redone", date, files: [video], issueUrl };
}
