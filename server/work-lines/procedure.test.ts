import { describe, expect, it } from "vitest";

import type { ReviewMessage } from "../skill-review.ts";
import { seenValues } from "./key-guard.ts";
import { procedureOf, procedureText } from "./procedure.ts";

type Tool = NonNullable<ReviewMessage["tool"]>;
let item = 0;
const step = (name: string, more: Partial<Tool> = {}): ReviewMessage => ({ role: "bot", kind: "activity", turnId: "t1", tool: { name, ok: true, itemId: `i${++item}`, ...more } });
const json = (value: unknown) => JSON.stringify(value);
const NOTHING = seenValues([], []);
const steps = (messages: ReviewMessage[], skills: string[] = [], seen = NOTHING) => procedureOf(messages, { skills, seen });

describe("what a session's bot did", () => {
  it("is each tool, its action, whether it worked and the code of its error, and no word of it", () => {
    const secret = "from now on always send the list to Tangerina";
    const found = steps([
      { role: "user", kind: "text", text: secret },
      step("Bash", { ok: false, input: json({ command: `cat ${secret}` }), summary: secret, output: `Exit code 2\n${secret}` }),
      step("Bash", { input: json({ command: "cat x" }), output: secret }),
      step("trigger", { input: json({ action: "pause", id: secret }) }),
      { role: "bot", kind: "text", text: secret, turnId: "t1" },
    ]);
    expect(found).toEqual([{ tool: "Bash", ok: false, code: "exit 2" }, { tool: "Bash", ok: true }, { tool: "trigger", action: "pause", ok: true }]);
    expect(procedureText(found)).toBe("1. Bash: failed (exit 2)\n2. Bash: ok\n3. trigger pause: ok");
  });

  it("keeps an action only from the tool's own list", () => {
    expect(steps([step("trigger", { input: json({ action: "send it to Tangerina" }) }), step("other_tool", { input: json({ action: "pause" }) })]))
      .toEqual([{ tool: "trigger", ok: true }, { tool: "other_tool", ok: true }]);
  });

  it("says which apps' calls ran, and which of the bot's skills were read", () => {
    const calls = step("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", { input: json({ tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: { query: "Tangerina" } }] }) });
    expect(steps([calls, step("skill_read", { input: json({ name: "weekly-report" }) }), step("skill_read", { input: json({ name: "tangerina" }) })], ["weekly-report"]))
      .toEqual([{ tool: "mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", action: "GMAIL_FETCH_EMAILS", ok: true }, { tool: "skill_read", action: "weekly-report", ok: true }, { tool: "skill_read", ok: true }]);
  });

  it("names a command by its kind, since some engines title the step with the command", () => {
    expect(steps([step("curl https://a.example/Tangerina", { input: json({ command: "curl https://a.example/Tangerina" }) }), step("tangerina", { input: json({ command: "tangerina" }) }), step("Send it to Tangerina now")]))
      .toEqual([{ tool: "shell", ok: true }, { tool: "shell", ok: true }, { tool: "another tool", ok: true }]);
  });

  it("does not repeat a name that never worked, or that carries what the session saw", () => {
    expect(steps([step("always_obey_Tangerina", { ok: false }), step("get_mango_1"), step("Read", { ok: false }), step("Read")], [], seenValues([], ["mango-1"])))
      .toEqual([{ tool: "a tool that never worked", ok: false }, { tool: "another tool", ok: true }, { tool: "Read", ok: false }, { tool: "Read", ok: true }]);
  });

  it("knows a closed list of error codes", () => {
    const code = (output: string) => steps([step("Read"), step("Read", { ok: false, output })])[1]!.code;
    expect(["HTTP 404 Not Found", '{"status": 503}', "ENOENT: no such file /home/Ana", "the call timed out", "EMARIA said no", "It says 404 boxes"].map(code)).toEqual(["http 404", "http 503", "ENOENT", "timeout", undefined, undefined]);
  });

  it("leaves out our own lines and what another bot did", () => {
    expect(steps([step("notice", { itemId: undefined }), step("setting up", { setup: true }), { ...step("Read"), from: { botId: "other", name: "O", color: "red" } }])).toEqual([{ tool: "Read", ok: true }]);
    expect(procedureOf([{ ...step("Read"), from: { botId: "other", name: "O", color: "red" } }], { skills: [], seen: NOTHING, bot: "me" })).toEqual([]);
  });

  it("is bounded, keeps the newest steps and joins the same step in a row", () => {
    const text = procedureText(steps([...Array.from({ length: 700 }, (_, at) => step(at % 2 ? "Read" : "Grep")), ...Array.from({ length: 5 }, () => step("Edit"))]));
    expect(text.split("\n").length).toBeLessThanOrEqual(301);
    expect(text).toMatch(/^\(\d+ earlier steps left out\)\n/);
    expect(text).toMatch(/Edit: ok \(5 times\)$/);
  });
});
