import { createAskJson } from "./claude.js";
import { isDryRun, requireEnv, runClock } from "./config.js";
import { createIssueClient } from "./github.js";
import { commitAndPush } from "./git.js";
import { fetchNews } from "./news.js";
import { createNasaClient } from "./nasa.js";
import { runDailyPipeline, type PipelineDeps } from "./pipeline.js";
import { redoDay } from "./redo.js";
import { createReleaseClient } from "./release.js";
import { extractFrames } from "./render/frames.js";
import { renderReel } from "./render/reel.js";

const dryRun = isDryRun();
// A dry run opens no issue and uploads nothing, so a local run does not need the Actions variable.
const repo = dryRun ? null : requireEnv("GITHUB_REPOSITORY");
const deps: PipelineDeps = {
  askJson: createAskJson(),
  nasa: createNasaClient(requireEnv("NASA_API_KEY")),
  news: () => fetchNews({ now: new Date() }),
  issues: repo ? createIssueClient({ repo, token: requireEnv("GITHUB_TOKEN") }) : null,
  releases: repo ? createReleaseClient({ repo, token: requireEnv("GITHUB_TOKEN") }) : null,
  renderReel,
  extractFrames,
  git: { commitAndPush },
  // POST_DATE=YYYY-MM-DD makes that day's Reel ahead of time; unset, it is today.
  now: runClock(process.env.POST_DATE),
  root: process.cwd(),
  dryRun,
  // EXCLUDE_TOPICS="title one | title two" (dry runs): topics the picker must avoid, to make several sample Reels.
  excludeTopics: (process.env.EXCLUDE_TOPICS ?? "").split("|").map((t) => t.trim()).filter(Boolean),
};
// REDO_DATE=YYYY-MM-DD re-illustrates an already prepared day instead of making a new one.
const redo = process.env.REDO_DATE?.trim();
const result = redo ? await redoDay(deps, redo) : await runDailyPipeline(deps);
console.log(JSON.stringify(result, null, 2));
