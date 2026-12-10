import { describe, it, expect, vi } from "vitest";
import { createAskJson, type RunClaude } from "../src/claude.js";
import { TopicSchema } from "../src/schemas.js";

const topic = { category: "solar_system", titleTr: "Satürn", searchQueryEn: "saturn rings", useApod: false, newsUrl: null };
const cli = (out: object | string, code = 0): RunClaude & ReturnType<typeof vi.fn> =>
  vi.fn(async () => ({ stdout: typeof out === "string" ? out : JSON.stringify(out), stderr: "", code })) as any;
const ok = (structured: unknown) => ({ type: "result", subtype: "success", is_error: false, result: "", stop_reason: "end_turn", structured_output: structured });

describe("createAskJson (claude -p)", () => {
  it("passes system prompt, schema and text-only flags; sends the user prompt on stdin", async () => {
    const run = cli(ok(topic));
    const ask = createAskJson(run);
    await expect(ask({ schema: TopicSchema, system: "SYS", user: "USER PROMPT" })).resolves.toEqual(topic);
    const [args, stdin] = run.mock.calls[0] as [string[], string];
    expect(args[0]).toBe("-p");
    expect(args[args.indexOf("--system-prompt") + 1]).toBe("SYS");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--output-format") + 1]).toBe("json");
    expect(args).toContain("--no-session-persistence");
    const schema = JSON.parse(args[args.indexOf("--json-schema") + 1]);
    expect(schema.required).toEqual(expect.arrayContaining(["category", "titleTr", "searchQueryEn", "useApod"]));
    expect(schema.properties.category.enum).toContain("black_holes");
    expect(schema).not.toHaveProperty("$schema"); // the CLI rejects zod's meta-schema URL
    expect(stdin).toBe("USER PROMPT");
    expect(args).not.toContain("USER PROMPT");
  });

  it("with readDirs, allows only the Read tool and only those folders", async () => {
    const run = cli(ok(topic));
    await createAskJson(run)({ schema: TopicSchema, system: "s", user: "u", readDirs: ["/tmp/posts/2026-12-05"] });
    const [args] = run.mock.calls[0] as [string[], string];
    expect(args[args.indexOf("--tools") + 1]).toBe("Read");
    expect(args[args.indexOf("--allowedTools") + 1]).toBe("Read");
    expect(args[args.indexOf("--add-dir") + 1]).toBe("/tmp/posts/2026-12-05");
  });

  it("surfaces CLI errors such as an expired token", async () => {
    const ask = createAskJson(cli({ ...ok(null), is_error: true, terminal_reason: "api_error", result: "Failed to authenticate: OAuth session expired" }, 1));
    await expect(ask({ schema: TopicSchema, system: "s", user: "u" })).rejects.toThrow("Failed to authenticate");
  });

  it("reports a refusal", async () => {
    const ask = createAskJson(cli({ ...ok(null), stop_reason: "refusal", result: "I can't help with that." }));
    await expect(ask({ schema: TopicSchema, system: "s", user: "u" })).rejects.toThrow("Claude refused");
  });

  it("reports max_tokens", async () => {
    const ask = createAskJson(cli({ ...ok(null), stop_reason: "max_tokens" }));
    await expect(ask({ schema: TopicSchema, system: "s", user: "u" })).rejects.toThrow("max_tokens");
  });

  it("fails when structured_output is missing", async () => {
    const ask = createAskJson(cli({ ...ok(undefined), result: "plain text" }));
    await expect(ask({ schema: TopicSchema, system: "s", user: "u" })).rejects.toThrow("no structured output");
  });

  it("validates the output with the zod schema", async () => {
    const ask = createAskJson(cli(ok({ ...topic, category: "comets" })));
    await expect(ask({ schema: TopicSchema, system: "s", user: "u" })).rejects.toThrow("does not match the schema");
  });

  it("explains non-JSON output with the exit code and stderr", async () => {
    const run: RunClaude = async () => ({ stdout: "", stderr: "claude: command not found", code: 127 });
    await expect(createAskJson(run)({ schema: TopicSchema, system: "s", user: "u" })).rejects.toThrow(/exit 127.*command not found/);
  });
});
