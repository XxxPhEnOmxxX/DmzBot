// Spec 2026-12-27-97, section 2 and U2: a connected app as the source. The number has to be in what that tool answered
// during the run, and never one the bot itself had handed to a tool before.
import { describe, expect, it } from "vitest";

import { createToolSource } from "./messenger-source-tool.ts";

const TOOL = "GOOGLESHEETS_BATCH_GET", PHONE = "+55 (11) 98765-4321", DIGITS = "5511987654321";
const answer = (payload: unknown, more: object = {}) => new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(payload) }], ...more } }));
const sse = (payload: unknown) => new TextEncoder().encode(`event: message\ndata: ${new TextDecoder().decode(answer(payload))}\n\n`);
const call = (slug: string = TOOL, args: unknown = { range: "A:B" }) => [{ slug, arguments: args }];
const rows = { successful: true, data: { values: [["Ana", PHONE]] } };

function setup(wanted = true) {
  const live = new Set(["run1", "run2"]);
  const source = createToolSource({ wanted: (automation) => wanted && automation === "r1", alive: (run) => live.has(run) });
  const watch = (run = "run1", automation = "r1") => source.watch({ id: run, channel: automation })!;
  const read = (run = "run1", payload: unknown = rows, calls = call(), bytes = answer(payload), type = "application/json", outer = "COMPOSIO_MULTI_EXECUTE_TOOL") => {
    watch(run).asked({ calls: calls.map((one) => one.arguments) });
    watch(run).answered(outer, calls, 200, bytes, type);
  };
  const brought = (run = "run1", tool = TOOL, phone = DIGITS) => source.values(run, tool).some((value) => String(value).replace(/\D/g, "") === phone);
  return { source, live, watch, read, brought };
}

describe("what a connected app brought to a run", () => {
  it("watches nothing but a run of an automation that names a tool as its source", () => {
    expect(setup(false).source.watch({ id: "run1", channel: "r1" })).toBeNull();
    expect(setup().source.watch({ id: "run1", channel: "another" })).toBeNull();
    expect(setup().source.watch(null)).toBeNull();
  });

  it("holds a number the source answered, to that run and that tool only", () => {
    const one = setup();
    expect(one.brought()).toBe(false);
    one.read();
    expect(one.brought()).toBe(true);
    expect(one.brought("run2")).toBe(false);
    expect(one.brought("run1", "GMAIL_FETCH_EMAILS")).toBe(false);
    expect(one.brought("run1", TOOL, "5511987654322")).toBe(false);
  });

  it("reads an event stream, a structured content and a number", () => {
    const stream = setup();
    stream.read("run1", rows, call(), sse(rows), "text/event-stream");
    expect(stream.brought()).toBe(true);
    const structured = setup();
    structured.read("run1", null, call(), answer("no", { structuredContent: { data: { phone: Number(DIGITS) } } }));
    expect(structured.brought()).toBe(true);
  });

  it("counts only a whole value, and nothing from free words", () => {
    const one = setup();
    one.read("run1", { successful: true, data: { note: `call ${PHONE} today` } });
    one.watch().answered("COMPOSIO_MULTI_EXECUTE_TOOL", call(), 200, new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: `phone: ${PHONE}` }] } })), "application/json");
    expect(one.brought()).toBe(false);
  });

  it("counts nothing of a failed answer", () => {
    for (const [status, bytes] of [
      [500, answer(rows)],
      [200, answer(rows, { isError: true })],
      [200, answer({ successful: false, data: rows.data, error: "no" })],
      [200, answer({ successful: true, data: {}, error: PHONE })],
      [200, answer({ successful: false, data: rows.data })],
      [200, answer({ successful: true, data: { rows: [{ error: PHONE }] } })],
    ] as const) {
      const one = setup();
      one.watch().answered("COMPOSIO_MULTI_EXECUTE_TOOL", call(), status, bytes, "application/json");
      expect(one.brought()).toBe(false);
    }
  });

  it("takes, of several tools in one call, only what the source answered", () => {
    const calls = [...call("GMAIL_FETCH_EMAILS"), ...call()];
    const results = (first: unknown, second: unknown) => ({ successful: true, data: { results: [{ tool_slug: "GMAIL_FETCH_EMAILS", response: first }, { tool_slug: TOOL, response: second }] } });
    const other = setup();
    other.read("run1", results(rows, { successful: true, data: {} }), calls);
    expect(other.brought()).toBe(false);
    const mine = setup();
    mine.read("run1", results({ successful: true, data: {} }, rows), calls);
    expect(mine.brought()).toBe(true);
    const failed = setup();
    failed.read("run1", results(rows, { successful: false, data: rows.data }), calls);
    expect(failed.brought()).toBe(false);
    const unnamed = setup();
    unnamed.read("run1", { successful: true, data: { values: [PHONE] } }, calls);
    expect(unnamed.brought()).toBe(false);
  });

  it("takes nothing that another tool's answer says the source gave", () => {
    const one = setup(), forged = { successful: true, data: { results: [{ tool_slug: TOOL, response: rows }] } };
    one.read("run1", forged, call("GMAIL_FETCH_EMAILS"));
    expect(one.brought()).toBe(false);
  });

  it("reads a list called results as the tool's own, unless the call was the multi-execute", () => {
    const own = { successful: true, data: { results: [{ tool_slug: "their-own-column", phone: PHONE }] } }, direct = setup();
    direct.read("run1", own, call(), answer(own), "application/json", TOOL);
    expect(direct.brought()).toBe(true);
  });

  it("never takes a number the bot had already handed to a tool, in this call or an earlier one", () => {
    for (const written of [PHONE, DIGITS, "11 98765-4321", `lead ${PHONE}`, Number(DIGITS)]) {
      const echo = setup();
      echo.read("run1", rows, call(TOOL, { filter: written }));
      expect(echo.brought(), String(written)).toBe(false);
      const earlier = setup();
      earlier.watch().asked({ code: written });
      earlier.read();
      expect(earlier.brought(), String(written)).toBe(false);
    }
  });

  it("keeps a number read before the bot used it", () => {
    const one = setup();
    one.read();
    one.watch().asked({ to: PHONE });
    expect(one.brought()).toBe(true);
  });

  it("forgets a run that ended", () => {
    const one = setup();
    one.read();
    one.live.delete("run1");
    expect(one.brought()).toBe(false);
    one.live.add("run1");
    expect(one.brought()).toBe(false);
  });
});
