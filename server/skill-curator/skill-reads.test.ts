import { describe, expect, it } from "vitest";

import { codexChildCall, noteChildToolCall, skillsReadByText, skillsReadByTools, takeChildToolCalls } from "./skill-reads.ts";

const HASH = "ab".repeat(32), OLD = "cd".repeat(32), ROOT = "/data/workspaces/maus-1";
const skills = new Map<string, readonly string[]>([
  ["invoice", [`${ROOT}/skills/.revisions/${HASH}`, `${ROOT}/skills/.revisions/${OLD}`, `${ROOT}/tasks/t-1/.claude/skills/invoice`, ".claude/skills/invoice"]],
  ["invoice-long", [`${ROOT}/skills/invoice-long`, ".claude/skills/invoice-long"]],
]);
const read = (name: string, input: unknown) => skillsReadByTools([{ name, input: typeof input === "string" ? input : JSON.stringify(input, null, 2) }], skills);

describe("which learned skills a turn's tools opened", () => {
  it("counts any file of the folder, by each path that reaches it", () => {
    expect(read("Read", { file_path: `${ROOT}/skills/.revisions/${HASH}/SKILL.md` })).toEqual(["invoice"]);
    expect(read("Read", { file_path: `${ROOT}/skills/.revisions/${HASH}/references/fields.md` })).toEqual(["invoice"]);
    expect(read("Glob", { path: `${ROOT}/skills/.revisions/${HASH}` })).toEqual(["invoice"]);
    expect(read("Read", { file_path: `${ROOT}/tasks/t-1/.claude/skills/invoice/SKILL.md` })).toEqual(["invoice"]);
    expect(read("Bash", { command: `cat '${ROOT}/skills/invoice-long/SKILL.md' | head` })).toEqual(["invoice-long"]);
  });

  it("counts a folder a skill had before it was corrected in the same turn", () => {
    expect(read("Read", { file_path: `${ROOT}/skills/.revisions/${OLD}/SKILL.md` })).toEqual(["invoice"]);
  });

  it("counts a relative link, and never another folder that ends the same way", () => {
    expect(read("Bash", { command: "cat .claude/skills/invoice/SKILL.md" })).toEqual(["invoice"]);
    expect(read("Bash", { command: "cat ./.claude/skills/invoice/SKILL.md" })).toEqual(["invoice"]);
    expect(read("Bash", { command: "cat /data/workspaces/maus-2/tasks/t-9/.claude/skills/invoice/SKILL.md" })).toEqual([]);
  });

  it("does not take a longer name for a shorter one", () => {
    expect(read("Read", { file_path: `${ROOT}/tasks/t-1/.claude/skills/invoice-long/SKILL.md` })).toEqual([]);
    expect(read("Bash", { command: "ls .claude/skills/invoice-long" })).toEqual(["invoice-long"]);
  });

  it("counts the engine's own skill tool by name, and that name in no other tool", () => {
    expect(read("Skill", { skill: "invoice" })).toEqual(["invoice"]);
    expect(read("Skill", { skill: "/invoice", args: "july" })).toEqual(["invoice"]);
    expect(read("Skill", { skill: "unknown" })).toEqual([]);
    expect(read("WebSearch", { query: "invoice" })).toEqual([]);
  });

  it("reads an input that was cut, up to the cut, and nothing past it", () => {
    const whole = JSON.stringify({ command: `cat ${ROOT}/skills/.revisions/${HASH}/SKILL.md ${"x".repeat(50)}` }, null, 2);
    expect(read("Bash", `${whole.slice(0, -20)}\n[… preview shortened]`)).toEqual(["invoice"]);
    expect(read("Bash", `${whole.slice(0, 40)}\n[… preview shortened]`)).toEqual([]);
  });

  it("names a skill once however many times it was opened, and nothing without an input", () => {
    const one = { name: "Read", input: JSON.stringify({ file_path: `${ROOT}/skills/.revisions/${HASH}/SKILL.md` }) };
    expect(skillsReadByTools([one, one, { name: "Bash" }], skills)).toEqual(["invoice"]);
  });

  it("reads Windows paths in either separator and case", () => {
    const windows = new Map([["invoice", ["C:\\Data\\workspaces\\maus-1\\skills\\invoice"]]]);
    expect(skillsReadByTools([{ name: "Read", input: JSON.stringify({ file_path: "c:\\data\\workspaces\\maus-1\\skills\\invoice\\SKILL.md" }) }], windows)).toEqual(["invoice"]);
  });
});

describe("which learned skills a message makes the engine load by itself", () => {
  it("counts $name, whole, and a path of the skill", () => {
    expect(skillsReadByText("Please do $invoice now.", skills)).toEqual(["invoice"]);
    expect(skillsReadByText("$invoice-long, please", skills)).toEqual(["invoice-long"]);
    expect(skillsReadByText(`see @${ROOT}/skills/invoice-long/SKILL.md`, skills)).toEqual(["invoice-long"]);
    expect(skillsReadByText("the invoice costs $5", skills)).toEqual([]);
  });
});

describe("tool calls of an engine's child agents", () => {
  it("counts a skill the child's own request names, and leaves its other items out", () => {
    const asked = codexChildCall({ type: "userMessage", content: [{ type: "text", text: "Do $invoice for July", text_elements: [] }] });
    expect(skillsReadByTools([asked!], skills)).toEqual(["invoice"]);
    expect(codexChildCall({ type: "agentMessage" })).toBeNull();
    expect(codexChildCall(undefined)).toBeNull();
  });

  it("are kept per conversation until taken, once", () => {
    noteChildToolCall("t-1", { name: "shell", input: "a" });
    noteChildToolCall("t-1", { name: "shell", input: "b" });
    noteChildToolCall("t-2", { name: "shell", input: "c" });
    expect(takeChildToolCalls("t-1").map((call) => call.input)).toEqual(["a", "b"]);
    expect(takeChildToolCalls("t-1")).toEqual([]);
    expect(takeChildToolCalls("t-2")).toHaveLength(1);
  });
});
