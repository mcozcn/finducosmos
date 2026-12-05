import { httpError, withRetry } from "./retry.js";

export interface IssueClient {
  create(title: string, body: string): Promise<{ url: string; number: number }>;
  update(issueNumber: number, body: string): Promise<void>;
}

/**
 * Opens issues with the workflow's GITHUB_TOKEN (needs `issues: write`). Each issue is assigned to `assignee`
 * (the repo owner by default): GitHub notifies assignees even when they do not watch the repo.
 */
export function createIssueClient(opts: { repo: string; token: string; assignee?: string; fetchFn?: typeof fetch }): IssueClient {
  const assignees = [opts.assignee ?? opts.repo.split("/")[0]];
  const fetchFn = opts.fetchFn ?? fetch;
  return {
    // One attempt only on success-unknown errors would be safer, but a duplicate issue is harmless.
    create: (title, body) =>
      withRetry(async () => {
        const res = await fetchFn(`https://api.github.com/repos/${opts.repo}/issues`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${opts.token}`,
            accept: "application/vnd.github+json",
            "content-type": "application/json",
            "x-github-api-version": "2022-11-28",
          },
          body: JSON.stringify({ title, body, assignees }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) throw httpError(`GitHub issue: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`, res.status);
        const json = (await res.json()) as { html_url: string; number: number };
        return { url: json.html_url, number: json.number };
      }, { label: "GitHub issue", baseMs: 2000 }),
    update: (issueNumber, body) =>
      withRetry(async () => {
        const res = await fetchFn(`https://api.github.com/repos/${opts.repo}/issues/${issueNumber}`, {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${opts.token}`,
            accept: "application/vnd.github+json",
            "content-type": "application/json",
            "x-github-api-version": "2022-11-28",
          },
          body: JSON.stringify({ body }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) throw httpError(`GitHub issue update: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`, res.status);
      }, { label: "GitHub issue update", baseMs: 2000 }),
  };
}
