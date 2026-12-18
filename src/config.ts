export const CLAUDE_MODEL = process.env.CLAUDE_MODEL ?? "claude-opus-5-5";
/** Used by the CLI when the main model is overloaded; set CLAUDE_FALLBACK_MODEL="" to turn off. */
export const CLAUDE_FALLBACK_MODEL = process.env.CLAUDE_FALLBACK_MODEL ?? "claude-sonnet-5-5";
export const CLAUDE_EFFORT = process.env.CLAUDE_EFFORT ?? "medium";
export const ACCOUNT_HANDLE = "@finducosmos";
export const HISTORY_WINDOW = 60;
/** Reels made per day: the first under the date, the others under <date>-2, <date>-3 … */
export const REELS_PER_DAY = 2;

export function todayIstanbul(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now);
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

/** Safe default: anything other than the literal "false" is a dry run. */
export function isDryRun(): boolean {
  return process.env.DRY_RUN !== "false";
}

/**
 * The clock a run works from. POST_DATE=YYYY-MM-DD prepares that day instead of today (noon Istanbul,
 * so the date cannot slip), which lets several days be made ahead; later scheduled runs skip them.
 */
export function runClock(postDate: string | undefined, now: Date = new Date()): Date {
  const day = postDate?.trim();
  if (!day) return now;
  const clock = new Date(`${day}T12:00:00+03:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(clock.getTime()) || todayIstanbul(clock) !== day) {
    throw new Error(`POST_DATE must be a real date as YYYY-MM-DD, got "${day}"`);
  }
  return clock;
}
