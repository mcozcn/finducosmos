import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { buildCaption } from "./caption.js";
import type { AskJson } from "./claude.js";
import { todayIstanbul } from "./config.js";
import { isPublished, lastCategory, loadHistory, recentTitles, saveHistory } from "./history.js";
import { generateFallbackImage, type ImageModel } from "./imagegen.js";
import type { IssueClient } from "./github.js";
import type { InstagramClient } from "./instagram.js";
import type { NasaClient } from "./nasa.js";
import type { renderCarousel } from "./render/render.js";
import { findSource } from "./sources.js";
import { pickTopic, TopicRuleError } from "./topic.js";
import { CATEGORY_LABEL_TR, type CarouselContent, type SourceMaterial, type TopicChoice } from "./types.js";
import { writeVerifiedCarousel } from "./write.js";

export interface PipelineDeps {
  askJson: AskJson;
  nasa: NasaClient;
  sizeOf?: (b: Buffer) => { width?: number; height?: number };
  imageModel: ImageModel;
  /** instagram: the bot posts; manual: the bot opens a GitHub issue with the cards and caption to post by hand. */
  publishMode: "instagram" | "manual";
  instagram: InstagramClient | null; // needed only for a live instagram run
  issues: IssueClient | null; // needed only for a live manual run
  render: typeof renderCarousel;
  git: {
    commitAndPush(paths: string[], message: string): string;
    rawUrl(repo: string, sha: string, path: string): string;
    waitForUrl(url: string): Promise<void>;
  };
  repo: string; // "owner/name"
  now: Date;
  root: string; // repo root on disk
  dryRun: boolean;
}

const MAX_TOPIC_TRIES = 3;

export async function runDailyPipeline(d: PipelineDeps): Promise<{ status: "skipped" | "dry_run" | "published" | "prepared"; date: string; files: string[]; issueUrl?: string }> {
  const date = todayIstanbul(d.now);
  const historyPath = join(d.root, "history.json");
  const history = await loadHistory(historyPath);
  if (isPublished(history, date)) return { status: "skipped", date, files: [] };

  const apod = await d.nasa.apod().catch(() => null);
  let imageApod = apod && apod.media_type === "image" && !apod.copyright ? apod : null;

  let topic: TopicChoice | null = null;
  let source: SourceMaterial | null = null;
  const tried: string[] = [];
  const failures: string[] = [];
  for (let i = 0; i < MAX_TOPIC_TRIES && !source; i++) {
    let pick: TopicChoice;
    try {
      pick = await pickTopic({
        askJson: d.askJson, recent: recentTitles(history), last: lastCategory(history),
        apodTitle: imageApod?.title ?? null, exclude: tried,
      });
    } catch (err) {
      if (!(err instanceof TopicRuleError)) throw err;
      console.warn(`Topic ${i + 1} rejected: ${err.message}`);
      tried.push(err.topic.titleTr);
      failures.push(`${err.topic.titleTr} (${err.message})`);
      continue;
    }
    topic = pick;
    tried.push(pick.titleTr);
    source = await findSource(pick, { nasa: d.nasa, apod: imageApod, sizeOf: d.sizeOf });
    if (!source) {
      console.warn(`Topic ${i + 1} has no usable NASA source: ${pick.titleTr}`);
      failures.push(`${pick.titleTr} (no NASA source)`);
      if (pick.useApod) imageApod = null; // its image was unusable; do not offer APOD again today
    }
  }
  if (!topic || !source) throw new Error(`No usable topic after ${MAX_TOPIC_TRIES} tries: ${failures.join("; ")}`);

  const aiImage = source.image === null;
  const image = source.image ?? (await generateFallbackImage(topic, source.text, d.imageModel));
  const { content, verification } = await writeVerifiedCarousel({ askJson: d.askJson, topic, source });
  const caption = buildCaption(content, { credit: source.credit, sourceUrl: source.sourceUrl, aiImage });

  const relDir = `posts/${date}`;
  const outDir = join(d.root, relDir);
  await mkdir(outDir, { recursive: true });
  const files = await d.render({ content, category: topic.category, credit: source.credit, image, aiImage }, outDir);
  await writeFile(
    join(outDir, "content.json"),
    JSON.stringify({ date, topic, source: { text: source.text, sourceUrl: source.sourceUrl, credit: source.credit }, aiImage, content, verification, caption }, null, 2) + "\n",
  );

  await writeFile(join(outDir, "caption.txt"), caption + "\n");

  if (d.dryRun) return { status: "dry_run", date, files };
  if (d.publishMode === "instagram" && !d.instagram) throw new Error("Instagram client missing for a live run");
  if (d.publishMode === "manual" && !d.issues) throw new Error("GitHub issue client missing for a manual run");

  const relFiles = files.map((f) => `${relDir}/${basename(f)}`);
  const sha = d.git.commitAndPush([...relFiles, `${relDir}/content.json`, `${relDir}/caption.txt`], `post: ${date} ${topic.titleTr}`);
  const urls = relFiles.map((p) => d.git.rawUrl(d.repo, sha, p));
  for (const u of urls) await d.git.waitForUrl(u);

  if (d.publishMode === "manual") {
    const issue = await d.issues!.create(
      `📸 ${date} · ${topic.titleTr}`,
      issueBody({ content, topic, caption, urls, sourceUrl: source.sourceUrl, aiImage }),
    );
    const entry = { date, category: topic.category, title: topic.titleTr, status: "prepared" as const, issueUrl: issue.url };
    history.push(entry);
    try {
      await saveHistory(historyPath, history);
      d.git.commitAndPush(["history.json"], `history: ${date} prepared`);
    } catch (err) {
      console.error(`::error::Opened ${issue.url} for ${date} but history push failed; add this entry to history.json by hand: ${JSON.stringify(entry)}`);
      throw err;
    }
    console.log(`Ready to post: ${issue.url}`);
    return { status: "prepared", date, files, issueUrl: issue.url };
  }

  let published: { mediaId: string; permalink?: string };
  try {
    published = await d.instagram!.publishCarousel(urls, caption);
  } catch (err) {
    const e = err as { stage?: string; creationId?: string };
    if (e.stage === "publish") {
      console.error(`::error::Publish outcome unknown for ${date} — check Instagram before re-running (creation ${e.creationId ?? "unknown"})`);
    }
    throw err;
  }
  const { mediaId, permalink } = published;
  const entry = { date, category: topic.category, title: topic.titleTr, status: "published" as const, mediaId, ...(permalink ? { permalink } : {}) };
  history.push(entry);
  try {
    await saveHistory(historyPath, history);
    d.git.commitAndPush(["history.json"], `history: ${date} published`);
  } catch (err) {
    // The post is live but unrecorded: a re-run would double-post, so surface what to add by hand.
    console.error(`::error::Published ${date} (mediaId ${mediaId}, ${permalink ?? "no permalink"}) but history push failed; add this entry to history.json by hand: ${JSON.stringify(entry)}`);
    throw err;
  }
  return { status: "published", date, files };
}

export function issueBody(p: { content: CarouselContent; topic: TopicChoice; caption: string; urls: string[]; sourceUrl: string; aiImage: boolean }): string {
  const cards = p.urls.map((u, i) => `**${i + 1}/${p.urls.length}**\n\n![Kart ${i + 1}](${u})`).join("\n\n");
  return [
    `**${p.content.title.replace(/\*/g, "")}** · ${CATEGORY_LABEL_TR[p.topic.category]}`,
    "",
    "### Nasıl paylaşılır",
    `1. Aşağıdaki ${p.urls.length} kartı sırayla kaydet (telefonda görsele uzun bas → Kaydet).`,
    "2. Caption'ı kopyala (kutunun sağ üstündeki kopyala düğmesi).",
    "3. Instagram → + → Gönderi → kartları 1'den başlayarak sırayla seç → caption'ı yapıştır → Paylaş.",
    "4. Paylaştıktan sonra bu issue'yu kapat.",
    ...(p.aiImage ? ["", "> ⚠️ Arka plan görseli yapay zekâ ile üretildi; caption'da bu not zaten var."] : []),
    "",
    "### Kartlar",
    "",
    cards,
    "",
    "### Caption",
    "",
    "```text",
    p.caption,
    "```",
    "",
    `Kaynak: ${p.sourceUrl}`,
  ].join("\n");
}
