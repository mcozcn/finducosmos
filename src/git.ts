import { execFileSync } from "node:child_process";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

export function commitAndPush(paths: string[], message: string): string {
  git("config", "user.name", "github-actions[bot]");
  git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
  git("add", "--", ...paths);
  // A same-day re-run can stage files identical to what is already committed; that is not an error.
  if (hasStagedChanges()) git("commit", "-m", message);
  else console.warn(`Nothing new to commit for "${message}"; pushing the current HEAD`);
  pushWithRetry();
  return git("rev-parse", "HEAD");
}

function hasStagedChanges(): boolean {
  try {
    execFileSync("git", ["diff", "--cached", "--quiet"]);
    return false;
  } catch (err) {
    if ((err as { status?: number }).status === 1) return true;
    throw err;
  }
}

/** Rebase onto the remote before each push so a concurrent commit cannot reject it; retry transient failures. */
function pushWithRetry(tries = 3): void {
  for (let i = 1; ; i++) {
    try {
      git("pull", "--rebase");
      git("push");
      return;
    } catch (err) {
      if (i >= tries) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000 * i);
    }
  }
}
