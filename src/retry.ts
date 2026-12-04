/** An error that retrying cannot fix (bad request, auth, not found, content blocked). */
export function isPermanentError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { permanent?: unknown; status?: unknown };
  if (e.permanent === true) return true;
  if (e.permanent === false) return false;
  // 408 (timeout) and 429 (rate limit) are client codes that do clear up with time.
  return typeof e.status === "number" && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
}

/** Attach the HTTP status (and optionally a retry verdict) to an error for withRetry. */
export function httpError(message: string, status: number, permanent?: boolean): Error {
  return Object.assign(new Error(message), { status, ...(permanent === undefined ? {} : { permanent }) });
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { attempts?: number; baseMs?: number; label?: string } = {},
): Promise<T> {
  const attempts = opts.attempts ?? 3;
  const baseMs = opts.baseMs ?? 1000;
  let lastError: unknown;
  let tried = 0;
  for (let i = 0; i < attempts; i++) {
    tried++;
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (isPermanentError(err)) break;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, baseMs * 2 ** i));
    }
  }
  const msg = lastError instanceof Error ? lastError.message : String(lastError);
  const what = tried === 1 && attempts > 1 ? "failed (not retried)" : `failed after ${tried} attempts`;
  throw new Error(`${opts.label ?? "operation"} ${what}: ${msg}`, { cause: lastError });
}
