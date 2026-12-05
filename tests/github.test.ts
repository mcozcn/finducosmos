import { describe, it, expect, vi } from "vitest";
import { createIssueClient } from "../src/github.js";

describe("createIssueClient", () => {
  it("posts title and body with the token and returns the issue URL", async () => {
    const fetchFn = vi.fn(async (_u: string, _i: RequestInit) => new Response(JSON.stringify({ html_url: "https://github.com/o/r/issues/3", number: 3 }), { status: 201 }));
    const issues = createIssueClient({ repo: "o/r", token: "T", fetchFn: fetchFn as any });
    expect(await issues.create("Başlık", "Gövde")).toEqual({ url: "https://github.com/o/r/issues/3", number: 3 });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/o/r/issues");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer T");
    expect(JSON.parse(String(init.body))).toEqual({ title: "Başlık", body: "Gövde", assignees: ["o"] });
  });

  it("does not retry a 403 (missing issues: write permission)", async () => {
    const fetchFn = vi.fn(async () => new Response("Resource not accessible by integration", { status: 403 }));
    const issues = createIssueClient({ repo: "o/r", token: "T", fetchFn: fetchFn as any });
    await expect(issues.create("t", "b")).rejects.toThrow("HTTP 403");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("issue update", () => {
  it("PATCHes the body of the given issue", async () => {
    const fetchFn = vi.fn(async (_u: string, _i: RequestInit) => new Response("{}", { status: 200 }));
    await createIssueClient({ repo: "o/r", token: "T", fetchFn: fetchFn as any }).update(2, "Yeni gövde");
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/o/r/issues/2");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({ body: "Yeni gövde" });
  });
});
