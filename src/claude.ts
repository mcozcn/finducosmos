import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { z } from "zod";
import { CLAUDE_EFFORT, CLAUDE_FALLBACK_MODEL, CLAUDE_MODEL } from "./config.js";

/** readDirs: folders Claude may open files from (read-only), e.g. to look at stills from the rendered Reel. */
export type AskJson = <S extends z.ZodType>(args: { schema: S; system: string; user: string; readDirs?: string[] }) => Promise<z.infer<S>>;

/** Runs the Claude Code CLI with the prompt on stdin; resolves with stdout whatever the exit code. */
export type RunClaude = (args: string[], stdin: string) => Promise<{ stdout: string; stderr: string; code: number | null }>;

const TIMEOUT_MS = 5 * 60_000;

export const runClaudeCli: RunClaude = (args, stdin) =>
  new Promise((resolve, reject) => {
    // Run outside the repo so no CLAUDE.md, project settings or hooks leak into the prompt.
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"], timeout: TIMEOUT_MS });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.on("error", (err) => reject(new Error(`Could not start the claude CLI: ${err.message}`)));
    child.on("close", (code, signal) => {
      if (signal) reject(new Error(`claude CLI stopped by ${signal} (timeout ${TIMEOUT_MS / 1000}s?)`));
      else resolve({ stdout, stderr, code });
    });
    child.stdin.end(stdin, "utf8");
  });

export function claudeArgs(system: string, jsonSchema: object, readDirs: string[] = []): string[] {
  return [
    "-p",
    "--model", CLAUDE_MODEL,
    ...(CLAUDE_FALLBACK_MODEL ? ["--fallback-model", CLAUDE_FALLBACK_MODEL] : []),
    "--effort", CLAUDE_EFFORT,
    // Text only by default; with readDirs, only the Read tool, pre-approved, limited to those folders.
    ...(readDirs.length ? ["--tools", "Read", "--allowedTools", "Read", "--add-dir", ...readDirs] : ["--tools", ""]),
    "--strict-mcp-config",
    "--no-session-persistence",
    "--system-prompt", system,
    "--output-format", "json",
    "--json-schema", JSON.stringify(jsonSchema),
  ];
}

interface CliResult {
  type?: string;
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  stop_reason?: string;
  terminal_reason?: string;
}

/**
 * Asks Claude through the Claude Code CLI, which authenticates with the subscription token
 * in CLAUDE_CODE_OAUTH_TOKEN (from `claude setup-token`), and validates the answer with zod.
 */
export function createAskJson(run: RunClaude = runClaudeCli): AskJson {
  return async ({ schema, system, user, readDirs }) => {
    // The CLI's validator does not know the draft 2020-12 meta-schema URL zod adds, so drop it.
    const { $schema: _meta, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
    const { stdout, stderr, code } = await run(claudeArgs(system, jsonSchema, readDirs), user);
    let out: CliResult;
    try {
      out = JSON.parse(stdout) as CliResult;
    } catch {
      throw new Error(`claude CLI returned no JSON (exit ${code}): ${(stderr || stdout).trim().slice(0, 500)}`);
    }
    if (out.is_error) throw new Error(`Claude failed (${out.terminal_reason ?? "error"}): ${out.result ?? "no message"}`);
    if (out.stop_reason === "refusal") throw new Error(`Claude refused: ${out.result ?? ""}`.trim());
    if (out.stop_reason === "max_tokens") throw new Error("Claude hit max_tokens");
    if (out.structured_output == null) throw new Error("Claude returned no structured output");
    const parsed = schema.safeParse(out.structured_output);
    if (!parsed.success) throw new Error(`Claude output does not match the schema: ${parsed.error.message.slice(0, 500)}`);
    return parsed.data as z.infer<typeof schema>;
  };
}
