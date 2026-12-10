import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { buildCaption } from "./caption.js";
import { loadHistory } from "./history.js";
import { illustrate, issueBody, slideCredits, type PipelineDeps } from "./pipeline.js";
import { makeReel } from "./reel-step.js";
import { downloadPicture } from "./sources.js";

/**
 * Re-illustrates an already prepared day with the current pipeline: same text, new slide pictures, cards and review.
 * In a live run it commits the new cards and points the day's issue at them.
 */
export async function redoDay(d: PipelineDeps, date: string): Promise<{ status: "dry_run" | "redone"; date: string; files: string[]; issueUrl?: string }> {
  const relDir = `posts/${date}`;
  const outDir = join(d.root, relDir);
  const saved = JSON.parse(await readFile(join(outDir, "content.json"), "utf8"));
  const id = /images\.nasa\.gov\/details\/([^/?#]+)/.exec(saved.source.sourceUrl)?.[1];
  if (!id) throw new Error(`Redo supports NASA Image Library posts only, not ${saved.source.sourceUrl}`);
  const image = await downloadPicture(id, `https://images-assets.nasa.gov/image/${id}/collection.json`, d.nasa, d.sizeOf);
  if (!image) throw new Error(`Could not download the picture of ${id}`);
  const source = { text: saved.source.text, sourceUrl: saved.source.sourceUrl, credit: saved.source.credit, image };

  const { files, review, pictures } = await illustrate(d, saved.topic, source, saved.content, outDir);
  const caption = buildCaption(saved.content, { credit: slideCredits(source, pictures), sourceUrl: source.sourceUrl });
  await writeFile(join(outDir, "content.json"), JSON.stringify({ ...saved, slidePictures: pictures.map((p) => p.meta), review, caption }, null, 2) + "\n");
  await writeFile(join(outDir, "caption.txt"), caption + "\n");
  const reel = await makeReel(d, {
    content: saved.content, category: saved.topic.category, credit: source.credit, image,
    slidePictures: pictures.map((p) => p.picture),
  }, outDir, date);
  if (d.dryRun) return { status: "dry_run", date, files };

  const relFiles = files.map((f) => `${relDir}/${basename(f)}`);
  const sha = d.git.commitAndPush([...relFiles, `${relDir}/content.json`, `${relDir}/caption.txt`], `post: ${date} redo pictures`);
  const urls = relFiles.map((p) => d.git.rawUrl(d.repo, sha, p));
  for (const u of urls) await d.git.waitForUrl(u);

  const issueUrl = (await loadHistory(join(d.root, "history.json"))).find((e) => e.date === date)?.issueUrl;
  const issueNumber = Number(/\/issues\/(\d+)/.exec(issueUrl ?? "")?.[1]);
  if (!d.issues || !issueUrl || !issueNumber) {
    console.warn(`No issue recorded for ${date}; new cards are committed at ${sha}`);
    return { status: "redone", date, files };
  }
  await d.issues.update(issueNumber, issueBody({ content: saved.content, topic: saved.topic, caption, urls, sourceUrl: source.sourceUrl, review, reel }));
  console.log(`Updated ${issueUrl}`);
  return { status: "redone", date, files, issueUrl };
}
