import { expect, it } from "vitest";

import { validateFlow } from "./format.ts";
import { MAX_POLL_ITEMS } from "./poll-diff.ts";
import { MAX_POLL_PAGES } from "./poll-pages.ts";
import { MAX_POLL_BYTES } from "./poll-run.ts";
import { type Asked, pollWorld } from "./testing/poll-world.ts";

const order = (id: number, status = "new", minute = id % 60) => ({ id, status, assigneeId: null, updatedAt: `2026-12-23T12:${String(minute).padStart(2, "0")}:00Z` });
const page = (ids: number[], more: object = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify({ data: ids.map((id) => order(id)), ...more }), { headers });
const at = ({ url }: Asked) => `${url.pathname}${url.search}`;
/** The pages a round asks for when each answer comes in its turn. */
async function round(call: Record<string, unknown>, ...answers: (() => Response)[]) {
  const one = pollWorld(call, (_asked, count) => answers[Math.min(count, answers.length) - 1]!());
  await one.round();
  return { ...one, urls: one.asked.map(at), why: one.whys()[0] ?? null };
}

it("follows the Link header to its next page, and stops without one", async () => {
  const link = '<https://api.example.com/orders?p=1>; rel="prev", </orders?p=3>; rel="next"';
  const got = await round({ pages: { kind: "link" }, args: { limit: 2 } }, () => page([1], {}, { link }), () => page([2]));
  expect([got.urls, got.why]).toEqual([["/orders?limit=2", "/orders?p=3"], null]);
});

it("follows an address in the answer until it is empty", async () => {
  const got = await round({ pages: { kind: "url", at: "paging.next" } }, () => page([1], { paging: { next: "https://api.example.com/orders?after=1" } }), () => page([2], { paging: { next: null } }));
  expect([got.urls, got.why]).toEqual([["/orders", "/orders?after=1"], null]);
});

it("sends back the code that asks for the next page, in the address or in the body", async () => {
  const answers = [() => page([1], { next: "abc" }), () => page([2], { next: "" })];
  const inAddress = await round({ pages: { kind: "token", at: "next" }, args: { after: "@page" } }, ...answers);
  expect([inAddress.urls, inAddress.why]).toEqual([["/orders", "/orders?after=abc"], null]);
  const inBody = await round({ pages: { kind: "token", at: "next" }, args: { page: { after: "@page" }, limit: 5 }, method: "POST" }, ...answers);
  expect(inBody.asked.map(({ body }) => JSON.parse(body!) as unknown)).toEqual([{ page: {}, limit: 5 }, { page: { after: "abc" }, limit: 5 }]);
});

it("counts pages up from the first until one comes empty", async () => {
  const got = await round({ pages: { kind: "number", first: 0 }, args: { p: "@page" } }, () => page([1]), () => page([2]), () => page([]));
  expect([got.urls, got.why]).toEqual([["/orders?p=0", "/orders?p=1", "/orders?p=2"], null]);
});

it("wakes for a change on a later page, and counts an item that moved between pages once", async () => {
  let status = "new";
  const one = pollWorld({ pages: { kind: "number" }, args: { p: "@page" } }, ({ url }) => new Response(JSON.stringify({ data: { 1: [order(1), order(2)], 2: [order(2), order(3, status)] }[url.searchParams.get("p")!] ?? [] })));
  await one.round();
  expect([one.whys(), one.woken()]).toEqual([[], []]);
  await one.round();
  expect(one.woken()).toEqual([]);
  status = "doing";
  await one.round();
  expect(one.woken().map(([event]) => event!.fields)).toEqual([[{ name: "order", value: "3" }, { name: "status", value: "doing" }]]);
});

it.each(["https://elsewhere.example/orders", "http://api.example.com/orders", "https://api.example.com:8443/orders", "https://a:b@api.example.com/", "file:///etc/hosts", "/%zz\\\\elsewhere.example:x", { at: 1 }])("never follows a next page to %j", async (next) => {
  const got = await round({ pages: { kind: "url", at: "next" } }, () => page([1], { next }), () => page([2]));
  if (typeof next === "string" && next.startsWith("/")) { expect(got.asked.every(({ url }) => url.origin === "https://api.example.com")).toBe(true); return; }
  expect([got.urls, got.why]).toEqual([["/orders"], "page-elsewhere"]);
});

it("sends its secret with every page of the same origin", async () => {
  const one = pollWorld({ secret: "orders-key", secretHeader: "x-api-key", pages: { kind: "url", at: "next" } }, (_asked, count) => page([count], { next: count < 3 ? `/orders?p=${count}` : "https://elsewhere.example/" }));
  one.store.setCallSecret(one.id, "orders-key", "https://api.example.com", "segredo-sintetico-7");
  await one.round();
  expect(one.asked.map(({ url, headers }) => [url.origin, headers["x-api-key"]])).toEqual(Array(3).fill(["https://api.example.com", "segredo-sintetico-7"]));
  expect(one.whys()).toEqual(["page-elsewhere"]);
});

it("stops when a page comes again, or when nothing sends the page it asks for", async () => {
  const again = await round({ pages: { kind: "token", at: "next" }, args: { after: "@page" } }, () => page([1], { next: "abc" }));
  expect([again.asked.length, again.why]).toEqual([2, "same-page"]);
  const unsent = await round({ pages: { kind: "token", at: "next" }, args: { limit: 5 } }, () => page([1], { next: "abc" }));
  expect([unsent.asked.length, unsent.why]).toEqual([1, "page-not-sent"]);
});

it("keeps the limits of a round over all its pages: how many, items, size and time", async () => {
  const numbered = { pages: { kind: "number" }, args: { p: "@page" } }, ids = (count: number, from: number) => Array.from({ length: count }, (_one, n) => from + n);
  const many = await round(numbered, () => page([1]));
  expect([many.asked.length, many.why]).toEqual([MAX_POLL_PAGES, "too-many-pages"]);
  expect((await round(numbered, () => page(ids(MAX_POLL_ITEMS, 1)), () => page([]))).why).toBeNull();
  expect((await round(numbered, () => page(ids(MAX_POLL_ITEMS, 1)), () => page([501]), () => page([]))).why).toBe("too-many-items");
  const half = "x".repeat(MAX_POLL_BYTES / 2);
  expect((await round(numbered, () => page([1], { half }), () => page([2], { half }), () => page([]))).why).toBe("too-large");
  const slow = pollWorld(numbered, async (_asked, count) => { await new Promise((done) => { setTimeout(done, 60); }); return page([count]); }, { timeoutMs: 150 });
  await slow.round();
  expect(slow.whys()).toEqual(["timeout"]);
  expect(slow.asked.length).toBeLessThan(MAX_POLL_PAGES);
});

it("keeps nothing of a round that fails on a later page", async () => {
  let broken = false, status = "new";
  const one = pollWorld({ pages: { kind: "number" }, args: { p: "@page", since: "@cursor" } }, ({ url }) => {
    const p = url.searchParams.get("p");
    if (broken && p === "2") return new Response("", { status: 500 });
    return new Response(JSON.stringify({ data: p === "1" ? [order(1, status, status === "new" ? 1 : 30)] : [] }));
  });
  await one.round();
  [broken, status] = [true, "doing"];
  await one.round();
  expect([one.whys(), one.woken()]).toEqual([["status"], []]);
  broken = false;
  await one.round();
  expect(one.asked.at(-1)!.url.searchParams.get("since")).toBe("2026-12-23T12:01:00Z");
  expect(one.woken()).toHaveLength(1);
});

it("refuses a key in the address or in what is sent, and says what to do instead", () => {
  const { flow } = pollWorld({}, () => page([]));
  for (const call of [{ url: "https://api.example.com/orders?api_key=abc" }, { args: { api_key: "abc" } }]) {
    const edited = structuredClone(flow);
    Object.assign((edited.nodes[0]!.poll as { call: object }).call, call);
    expect(validateFlow(edited), JSON.stringify(call)).toMatchObject({ ok: false, problems: [{ code: "secret", message: expect.stringMatching(/"secret".*connected app/) as string }] });
  }
});
