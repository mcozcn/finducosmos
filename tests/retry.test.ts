import { describe, it, expect, vi } from "vitest";
import { httpError, isPermanentError, withRetry } from "../src/retry.js";

describe("withRetry", () => {
  it("returns on first success", async () => {
    const fn = vi.fn().mockResolvedValue(42);
    await expect(withRetry(fn, { baseMs: 1 })).resolves.toBe(42);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("retries then succeeds", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue("ok");
    await expect(withRetry(fn, { baseMs: 1 })).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it("throws the last error after all attempts", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("down"));
    await expect(withRetry(fn, { attempts: 3, baseMs: 1, label: "nasa" })).rejects.toThrow("nasa failed after 3 attempts: down");
    expect(fn).toHaveBeenCalledTimes(3);
  });
});

describe("withRetry permanent errors", () => {
  it("does not retry a 4xx error", async () => {
    const fn = vi.fn().mockRejectedValue(httpError("HTTP 404", 404));
    await expect(withRetry(fn, { attempts: 3, baseMs: 1, label: "nasa" })).rejects.toThrow("nasa failed (not retried): HTTP 404");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("still retries 408, 429 and 5xx", async () => {
    for (const status of [408, 429, 503]) {
      const fn = vi.fn().mockRejectedValueOnce(httpError(`HTTP ${status}`, status)).mockResolvedValue("ok");
      await expect(withRetry(fn, { baseMs: 1 })).resolves.toBe("ok");
      expect(fn).toHaveBeenCalledTimes(2);
    }
  });

  it("an explicit permanent flag wins over the status code", async () => {
    expect(isPermanentError(httpError("x", 400, false))).toBe(false);
    expect(isPermanentError(httpError("x", 500, true))).toBe(true);
    expect(isPermanentError(new Error("network"))).toBe(false);
    expect(isPermanentError({ status: 401 })).toBe(true);
  });

  it("keeps the original error as the cause", async () => {
    const original = httpError("HTTP 403", 403);
    const err = await withRetry(() => Promise.reject(original), { baseMs: 1 }).catch((e) => e);
    expect(err.cause).toBe(original);
  });
});
