// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { SubagentRecord } from "../../shared/subagents";
import { setLocale } from "@/lib/i18n";
import { ToolActivity } from "./ToolActivity";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SIGNATURE = "Synthetic%2FValue9";
const ADDRESS = `https://files.example/a.csv?expires=60&signature=${SIGNATURE}`;
const MASKED = `https://files.example/a.csv?expires=60&signature=«redacted ${SIGNATURE.length} chars»`;

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setLocale("en");
  vi.unstubAllGlobals();
});

type Tool = Parameters<typeof ToolActivity>[0]["tool"];
const render = (tool: Tool, more: Partial<Parameters<typeof ToolActivity>[0]> = {}) => act(() => root.render(createElement(ToolActivity, { tool, ...more })));
const buttons = (name: string) => [...host.querySelectorAll("button")].filter((button) => button.textContent === name);
const open = (summary: Element) => act(() => (summary as HTMLElement).click());

it("masks a signature in the input and the result, open or not, and one button shows both", () => {
  render({ name: "Bash", ok: true, input: `curl "${ADDRESS}"`, output: `saved ${ADDRESS}` });
  expect(host.innerHTML).not.toContain(SIGNATURE);
  open(host.querySelector("summary")!);
  expect(host.textContent).toContain(`curl "${MASKED}"`);
  expect(host.textContent).toContain(`saved ${MASKED}`);
  const [show, ...others] = buttons("Show full address");
  expect(others).toEqual([]);
  expect(show!.type).toBe("button");
  act(() => show!.click());
  expect(host.textContent).toContain(`curl "${ADDRESS}"`);
  expect(host.textContent).toContain(`saved ${ADDRESS}`);
  act(() => buttons("Hide part of the address")[0]!.click());
  expect(host.innerHTML).not.toContain(SIGNATURE);
});

it("hides it again once the details are closed", () => {
  render({ name: "Bash", ok: true, input: ADDRESS });
  const summary = host.querySelector("summary")!;
  open(summary);
  act(() => buttons("Show full address")[0]!.click());
  expect(host.innerHTML).toContain(SIGNATURE);
  open(summary);
  expect(host.innerHTML).not.toContain(SIGNATURE);
});

it("offers no button when no address is signed", () => {
  render({ name: "Read", ok: true, input: "https://files.example/a.csv?page=2", output: "done" });
  open(host.querySelector("summary")!);
  expect(host.querySelectorAll("button")).toHaveLength(0);
});

it("masks the whole result fetched for a clipped step", async () => {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ output: `all of it ${ADDRESS}` }), { headers: { "content-type": "application/json" } }));
  render({ name: "Read", ok: true, input: "a", output: "all", clipped: true } as Tool, { source: { threadId: "t", messageId: "m" } });
  open(host.querySelector("summary")!);
  await vi.waitFor(async () => { await act(async () => {}); expect(host.textContent).toContain(`all of it ${MASKED}`); });
  expect(host.innerHTML).not.toContain(SIGNATURE);
});

it("masks a subagent's texts, each record with its own button", () => {
  const record = (agentId: string): SubagentRecord => ({
    agentId, parentItemId: "p", description: `Fetch ${agentId}`, prompt: `prompt ${ADDRESS}`, status: "done", startedAt: 1, completedAt: 2, output: `report ${ADDRESS}`, liveText: `live ${ADDRESS}`,
    entries: [{ kind: "text", text: `says ${ADDRESS}` }, { kind: "tool", itemId: "i", name: "Bash", input: `input ${ADDRESS}`, output: `output ${ADDRESS}`, ok: true }],
  });
  render({ name: "Agent", ok: true, input: "go" }, { subagents: [record("one"), record("two")] });
  for (const summary of host.querySelectorAll("summary")) open(summary);
  const records = [...host.querySelectorAll("[data-testid=subagent-record]")];
  for (const word of ["prompt", "report", "live", "says", "input", "output"]) expect(records[0]!.textContent).toContain(`${word} ${MASKED}`);
  expect(host.innerHTML).not.toContain(SIGNATURE);
  expect(buttons("Show full address")).toHaveLength(2);
  act(() => records[0]!.querySelector("button")!.click());
  expect(records[0]!.textContent).toContain(`input ${ADDRESS}`);
  expect(records[1]!.innerHTML).not.toContain(SIGNATURE);
});

it("names the button in Portuguese", () => {
  setLocale("pt-br");
  render({ name: "Bash", ok: true, input: ADDRESS });
  open(host.querySelector("summary")!);
  act(() => buttons("Mostrar endereço completo")[0]!.click());
  expect(buttons("Ocultar parte do endereço")).toHaveLength(1);
});
