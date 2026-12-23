import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { Channel } from "./channels.ts";
import { checkDraft, testDraft } from "./draft.ts";
import { applyEdits } from "./edits.ts";
import { createChannelRequests, needsCard } from "./requests.ts";
import { simulate } from "./simulate.ts";
import { openEventChannels } from "./store.ts";

const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
function frozen<T>(value: T): T {
  if (value && typeof value === "object") { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
}
const channel = (more: Partial<Channel> = {}): Channel => frozen({ id: "c1", revision: 3, state: "on", wasOn: false, connected: true, flow: load("contact-form"), slots: { sales: { bots: ["a"] }, press: { bots: ["b"] } }, log: true, ...more } as Channel);
const requests = [{ body: "form_id=1&sent_at=2026-12-23T10:00:00Z&topic=sales&phone=0&message=Hello" }], now = Date.UTC(2026, 11, 23);
const build = [{ channel: { name: "Contact" } }, ...load("contact-form").nodes.map((add) => ({ add })), ...load("contact-form").links.map((link) => ({ link }))];
const moved = [{ slot: "sales", to: { bots: ["c"] } }];

afterEach(() => { vi.unstubAllGlobals(); });

it("says of a draft what saving it would: its problems, or what a person confirms", () => {
  const one = channel(), broken = [{ remove: "gone" }, { nonsense: true }], saved = applyEdits(one, moved);
  expect(checkDraft(one, broken)).toEqual({ problems: (applyEdits(one, broken) as { problems: unknown }).problems, lines: [], after: null });
  if (!saved.ok) throw new Error("the change is valid");
  const { ok: _ok, ...after } = saved;
  expect(checkDraft(one, moved)).toEqual({ problems: [], lines: needsCard(one, { change: after }), after });
  expect(checkDraft(one, moved).lines).toMatchObject([{ case: "destination" }]);
  expect(checkDraft(one, [{ channel: { name: "Contact" } }]).lines).toEqual([]);
});

it("says what is wrong with each edit in the order they were sent, the unreadable among them", () => {
  const { problems } = checkDraft(channel(), [{ nonsense: true }, { remove: "gone" }, { channel: { name: "Contact" } }, { nonsense: true }, { unlink: ["in", "gone"] }]);
  expect(problems.map(({ node, message }) => node ?? message.slice(0, 6))).toEqual(["Edit 1", "gone", "Edit 4", "in"]);
});

it("asks nothing of a channel that is not there yet", () => {
  expect(checkDraft(null, build)).toMatchObject({ problems: [], lines: [], after: { flow: { name: "Contact" } } });
  expect(checkDraft(null, []).problems[0]).toMatchObject({ code: "shape", message: "Send from 1 to 200 edits." });
});

it("tests the draft and not what is saved, or what is saved when nothing changed", () => {
  const one = channel(), silent = load("contact-form").nodes.filter(({ type }) => type === "wake").map(({ id }) => ({ set: id, options: { fields: ["topic"] } }));
  expect(testDraft(one, [], requests, { now })).toEqual({ problems: [], tested: simulate(one.flow, requests, { now }) });
  const edited = applyEdits(one, silent);
  if (!edited.ok) throw new Error(JSON.stringify(edited.problems));
  expect(testDraft(one, silent, requests, { now })).toEqual({ problems: [], tested: simulate(edited.flow, requests, { now }) });
  expect(testDraft(one, silent, requests, { now })).not.toEqual(testDraft(one, [], requests, { now }));
  expect(testDraft(null, build, requests, { now }).tested).toEqual(testDraft(one, [], requests, { now }).tested);
});

it("tests nothing of a draft with a problem, or of no draft at all", () => {
  expect(testDraft(channel(), [{ remove: "gone" }], requests, { now })).toMatchObject({ problems: [{ node: "gone" }], tested: null });
  expect(testDraft(null, [], requests, { now })).toEqual({ problems: checkDraft(null, []).problems, tested: null });
});

it("has no effect: it calls nobody, changes nothing it was given, and has no way to the store, the poll or the runs", () => {
  const call = vi.fn();
  vi.stubGlobal("fetch", call);
  const polled = channel({ flow: load("poll-orders") });
  checkDraft(polled, moved);
  testDraft(polled, [], requests, { now });
  expect(call).not.toHaveBeenCalled();
  const used = (file: string): string[] => [...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/^import (?!type\b)[^;]*?from "([^"]+)"/gm)].map(([, from]) => from!);
  expect(used("./draft.ts").sort()).toEqual(["./edits.ts", "./requests.ts", "./simulate.ts"]);
});

it("trusts no draft a page made up: what is saved is edited again, and only what fits it is saved", () => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-draft-")), store = openEventChannels(dir, { now: () => now });
  try {
    const { id } = store.create({ flow: load("contact-form"), slots: { sales: { bots: ["a"] }, press: { bots: ["b"] } }, log: true, by: "ana" }), saved = structuredClone(store.get(id)!);
    const made = { ...saved.flow, nodes: [...saved.flow.nodes, { id: "extra", type: "state", set: "noted" }] };
    for (const edits of [
      [{ set: "extra", options: { set: "closed" } }],
      [{ link: ["in", "extra"] }],
      [{ channel: { name: "Contact" }, flow: made }],
      [{ flow: made }],
      [{ set: "in", options: {}, after: { flow: saved.flow } }],
    ]) {
      expect(checkDraft(store.get(id)!, edits), JSON.stringify(edits)).toMatchObject({ lines: [], after: null });
      expect(createChannelRequests(store, { readiness: () => [], now: () => now }).change({ person: "ana", bot: "helper", thread: "t1", outside: false }, { channel: id, revision: saved.revision, edits })).toMatchObject({ is: "refused", why: "invalid" });
    }
    expect(store.get(id)).toEqual(saved);
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});
