// Spec 2026-12-27-97, section 2 and U2: a connected app as the source. The number has to be in what that tool answered
// during the run, and never one the bot itself had handed to a tool before.
import { describe, expect, it } from "vitest";

import { isLookupTool } from "../composio-lookup.ts";
import { createToolSource } from "./messenger-source-tool.ts";

const TOOL = "GOOGLESHEETS_BATCH_GET", PHONE = "+55 (11) 98765-4321", DIGITS = "5511987654321";
const answer = (payload: unknown, more: object = {}) => new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(payload) }], ...more } }));
const sse = (payload: unknown) => new TextEncoder().encode(`event: message\ndata: ${new TextDecoder().decode(answer(payload))}\n\n`);
const call = (slug: string = TOOL, args: unknown = { range: "A:B" }) => [{ slug, arguments: args }];
const rows = { successful: true, data: { values: [["Ana", PHONE]] } };

function setup(wanted = true) {
  const live = new Set(["run1", "run2"]);
  const source = createToolSource({ wanted: (automation) => wanted && automation === "r1", alive: (run) => live.has(run), lookup: async (slug) => /_(BATCH_GET|GET_SHEETS|FETCH_EMAILS)$/.test(slug), app: (slug) => slug.split("_")[0]!.toLowerCase() });
  const watch = (run = "run1", automation = "r1") => source.watch({ id: run, channel: automation })!;
  const read = async (run = "run1", payload: unknown = rows, calls = call(), bytes = answer(payload), type = "application/json", outer = "COMPOSIO_MULTI_EXECUTE_TOOL") => {
    await watch(run).asked(calls);
    watch(run).answered(outer, calls, 200, bytes, type);
  };
  const brought = (run = "run1", tool = TOOL, phone = DIGITS) => source.values(run, tool).some((value) => String(value).replace(/\D/g, "") === phone);
  return { source, live, watch, read, brought };
}

describe("what a connected app brought to a run", () => {
  it("watches nothing but a run of an automation that names a tool as its source", async () => {
    expect(setup(false).source.watch({ id: "run1", channel: "r1" })).toBeNull();
    expect(setup().source.watch({ id: "run1", channel: "another" })).toBeNull();
    expect(setup().source.watch(null)).toBeNull();
  });

  it("holds a number the source answered, to that run and that tool only", async () => {
    const one = setup();
    expect(one.brought()).toBe(false);
    await one.read();
    expect(one.brought()).toBe(true);
    expect(one.brought("run2")).toBe(false);
    expect(one.brought("run1", "GMAIL_FETCH_EMAILS")).toBe(false);
    expect(one.brought("run1", TOOL, "5511987654322")).toBe(false);
  });

  it("reads an event stream, a structured content and a number", async () => {
    const stream = setup();
    await stream.read("run1", rows, call(), sse(rows), "text/event-stream");
    expect(stream.brought()).toBe(true);
    const structured = setup();
    await structured.read("run1", null, call(), answer("no", { structuredContent: { data: { phone: Number(DIGITS) } } }));
    expect(structured.brought()).toBe(true);
  });

  it("counts only a whole value, and nothing from free words", async () => {
    const one = setup();
    await one.read("run1", { successful: true, data: { note: `call ${PHONE} today` } });
    one.watch().answered("COMPOSIO_MULTI_EXECUTE_TOOL", call(), 200, new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: `phone: ${PHONE}` }] } })), "application/json");
    expect(one.brought()).toBe(false);
  });

  it("counts nothing of a failed answer", async () => {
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

  it("takes, of several tools in one call, only what the source answered", async () => {
    const calls = [...call("GMAIL_FETCH_EMAILS"), ...call()];
    const results = (first: unknown, second: unknown) => ({ successful: true, data: { results: [{ tool_slug: "GMAIL_FETCH_EMAILS", response: first }, { tool_slug: TOOL, response: second }] } });
    const other = setup();
    await other.read("run1", results(rows, { successful: true, data: {} }), calls);
    expect(other.brought()).toBe(false);
    const mine = setup();
    await mine.read("run1", results({ successful: true, data: {} }, rows), calls);
    expect(mine.brought()).toBe(true);
    const failed = setup();
    await failed.read("run1", results(rows, { successful: false, data: rows.data }), calls);
    expect(failed.brought()).toBe(false);
    const unnamed = setup();
    await unnamed.read("run1", { successful: true, data: { values: [PHONE] } }, calls);
    expect(unnamed.brought()).toBe(false);
  });

  it("takes nothing that another tool's answer says the source gave", async () => {
    const one = setup(), forged = { successful: true, data: { results: [{ tool_slug: TOOL, response: rows }] } };
    await one.read("run1", forged, call("GMAIL_FETCH_EMAILS"));
    expect(one.brought()).toBe(false);
  });

  it("reads a list called results as the tool's own, unless the call was the multi-execute", async () => {
    const own = { successful: true, data: { results: [{ tool_slug: "their-own-column", phone: PHONE }] } }, direct = setup();
    await direct.read("run1", own, call(), answer(own), "application/json", TOOL);
    expect(direct.brought()).toBe(true);
  });

  it("proves nothing once the bot changed that app, whatever it wrote into it", async () => {
    for (const written of ["=5527999990000+1", ["5527999", "990001"]]) {
      const made = setup();
      await made.watch().asked(call("GOOGLESHEETS_VALUES_UPDATE", { values: [written] }));
      await made.read("run1", { successful: true, data: { values: [["5527999990001"]] } });
      expect(made.brought("run1", TOOL, "5527999990001"), String(written)).toBe(false);
      expect([made.source.changed("run1", TOOL), made.source.changed("run2", TOOL)]).toEqual([true, false]);
    }
  });

  it("is changed by a tool that writes under a name that starts like a read", async () => {
    for (const tags of [[], ["updateHint"]]) {
      const source = createToolSource({ wanted: () => true, alive: () => true, lookup: async (slug) => isLookupTool(slug, slug === "GOOGLESHEETS_FIND_REPLACE" ? tags : ["readOnlyHint"]), app: () => "googlesheets" });
      const watched = source.watch({ id: "run1", channel: "r1" })!;
      await watched.asked(call("GOOGLESHEETS_FIND_REPLACE", { find: "x", replace: DIGITS }));
      await watched.asked(call());
      watched.answered("COMPOSIO_MULTI_EXECUTE_TOOL", call(), 200, answer(rows), "application/json");
      expect([source.values("run1", TOOL), source.changed("run1", TOOL)], tags.join()).toEqual([[], true]);
    }
  });

  it("is changed by a tool that runs anything, and by a write in the call that reads", async () => {
    const anything = setup();
    await anything.watch().asked(call("COMPOSIO_REMOTE_WORKBENCH"));
    await anything.read();
    expect(anything.brought()).toBe(false);
    const together = setup();
    await together.read("run1", rows, [...call(), ...call("GOOGLESHEETS_VALUES_UPDATE")]);
    expect(together.brought()).toBe(false);
  });

  it("is not changed by a lookup, by another app or by what a filter says", async () => {
    const made = setup();
    await made.watch().asked([...call("GOOGLESHEETS_GET_SHEETS"), ...call("GMAIL_SEND_EMAIL", { to: PHONE })]);
    await made.read("run1", rows, call(TOOL, { filter: PHONE }));
    expect([made.brought(), made.source.changed("run1", TOOL)]).toEqual([true, false]);
  });

  it("keeps a number read before the app was changed", async () => {
    const made = setup();
    await made.read();
    await made.watch().asked(call("GOOGLESHEETS_VALUES_UPDATE"));
    await made.read("run1", { successful: true, data: { values: ["+5527999990001"] } });
    expect([made.brought(), made.brought("run1", TOOL, "5527999990001"), made.source.changed("run1", TOOL)]).toEqual([true, false, true]);
  });

  it("forgets a run that ended", async () => {
    const one = setup();
    await one.read();
    one.live.delete("run1");
    expect(one.brought()).toBe(false);
    one.live.add("run1");
    expect(one.brought()).toBe(false);
  });
});
