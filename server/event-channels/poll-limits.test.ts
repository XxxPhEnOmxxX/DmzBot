import { expect, it } from "vitest";

import { sentCursor, startCursor } from "./poll-since.ts";
import { askedWait } from "./poll-wait.ts";
import { pollWorld } from "./testing/poll-world.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE, NOW = Date.UTC(2026, 11, 23, 12);
const refusing = (status: number, headers: Record<string, string> = {}, everyMinutes = 5) => pollWorld({}, () => new Response("{}", { status, headers }), { poll: { everyMinutes } });

it("waits what a busy system asks for, never less than its interval or its own wait, nor more than a day", async () => {
  expect(await refusing(429, { "retry-after": "3600" }).round()).toBe(HOUR);
  expect(await refusing(503, { "retry-after": new Date(NOW + 2 * HOUR).toUTCString() }).round()).toBe(2 * HOUR);
  expect(await refusing(503, { "retry-after": "1" }).round()).toBe(15 * MINUTE);
  expect(await refusing(429, { "retry-after": "1800" }, 60).round()).toBe(HOUR);
  expect(await refusing(429, { "retry-after": "999999" }).round()).toBe(24 * HOUR);
});

it("says apart a system that is busy and one that refuses the credential", async () => {
  for (const [status, headers, why] of [[429, {}, "busy"], [503, {}, "busy"], [403, { "retry-after": "1800" }, "busy"], [401, {}, "denied"], [403, {}, "denied"], [500, {}, "status"]] as const) {
    const one = refusing(status, headers);
    await one.round();
    expect(one.whys(), String(status)).toEqual([why]);
  }
});

it("is paused after three refusals of the credential in a row, within an hour, and its owner is told", async () => {
  const one = refusing(401);
  for (let at = 0; at < 3; at++) await one.round();
  expect(one.store.get(one.id)).toMatchObject({ state: "paused", pausedReason: "poll-failing" });
  expect(one.told.map(({ tell }) => tell)).toEqual([false, false, true]);
  expect(one.clock.now - NOW).toBe(45 * MINUTE);
});

it("counts only refusals in a row, and from none again once it is turned on", async () => {
  let status = 401;
  const one = pollWorld({}, () => new Response("{\"data\":[]}", { status }));
  for (status of [401, 401, 500, 401, 401]) await one.round();
  expect(one.store.get(one.id)!.state).toBe("on");
  await one.round();
  expect(one.store.get(one.id)!.state).toBe("paused");
  one.store.setState(one.id, "on");
  for (status of [401, 401, 200, 401, 401]) await one.round();
  expect(one.store.get(one.id)!.state).toBe("on");
});

it("tells its owner once when it keeps failing, long before it is paused", async () => {
  const one = refusing(500);
  for (let at = 0; at < 8; at++) await one.round();
  expect(one.told.map(({ tell }) => tell)).toEqual([false, false, false, true, false, false, false, false]);
});

it("keeps nothing of what the system said when it refused", async () => {
  const one = pollWorld({ secret: "orders-key" }, () => new Response("palavra-da-resposta", { status: 429, headers: { "retry-after": "7213", "x-why": "palavra-do-cabecalho" } }));
  one.store.setCallSecret(one.id, "orders-key", "https://api.example.com", "segredo-sintetico-7");
  await one.round();
  expect(one.asked[0]!.headers.authorization).toBe("segredo-sintetico-7");
  for (const word of ["palavra-da-resposta", "palavra-do-cabecalho", "segredo-sintetico-7"]) expect(one.kept(), word).not.toContain(word);
  // Sealed bytes may hold four digits by chance, so a number is looked for only in what is read.
  expect(JSON.stringify(one.store.trail(one.id))).not.toContain("7213");
});

it("reads the wait a system asks for, in seconds or as a date", () => {
  expect(askedWait("120", NOW)).toBe(2 * MINUTE);
  expect(askedWait(new Date(NOW + HOUR).toUTCString(), NOW)).toBe(HOUR);
  for (const none of [null, "", "0", "soon", "-5", new Date(NOW - HOUR).toUTCString()]) expect(askedWait(none, NOW), String(none)).toBeNull();
});

it("goes back a little from a time, in the form the system wrote it", () => {
  expect(sentCursor("2026-12-23T10:00:00.250Z", "date")).toBe("2026-12-23T09:55:00.250Z");
  expect(sentCursor("2026-12-23T07:00:00-03:00", "date")).toBe("2026-12-23T09:55:00Z");
  expect(sentCursor(NOW / 1000, "epoch-seconds")).toBe(NOW / 1000 - 300);
  expect(sentCursor(String(NOW), "epoch-ms")).toBe(String(NOW - 5 * MINUTE));
  expect([sentCursor("yesterday", "date"), sentCursor("id-9", "epoch-ms")]).toEqual([null, null]);
  expect([sentCursor("id-9", "value"), sentCursor(null, "value")]).toEqual(["id-9", null]);
  expect([startCursor("date", NOW), startCursor("epoch-seconds", NOW), startCursor("epoch-ms", NOW), startCursor("value", NOW)]).toEqual(["2026-12-23T12:00:00Z", NOW / 1000, NOW, null]);
});

it("starts a time cursor from the first reading, however long the next one takes, and wakes for a change written late", async () => {
  const data: object[] = [];
  const one = pollWorld({ args: { since: "@cursor" } }, () => new Response(JSON.stringify({ data })), { poll: { cursorAs: "date", everyMinutes: 60 } });
  const since = () => one.asked.at(-1)!.url.searchParams.get("since");
  await one.round();
  expect(since()).toBe("2026-12-23T11:55:00Z");
  await one.round();
  expect(since()).toBe("2026-12-23T11:55:00Z");
  expect(one.woken()).toEqual([]);
  data.push({ id: 1, status: "new", assigneeId: null, updatedAt: "2026-12-23T13:30:00Z" });
  await one.round();
  expect(one.woken()).toHaveLength(1);
  data.push({ id: 2, status: "new", assigneeId: null, updatedAt: "2026-12-23T13:28:00Z" });
  await one.round();
  expect(since()).toBe("2026-12-23T13:25:00Z");
  expect(one.woken()).toHaveLength(1);
});

it("fails in sight when the cursor is not the time its flow says it is", async () => {
  const one = pollWorld({ args: { since: "@cursor" } }, () => new Response(JSON.stringify({ data: [{ id: 1, status: "new", assigneeId: null, updatedAt: "yesterday" }] })), { poll: { cursorAs: "date" } });
  const { id } = one.flow.nodes[0]!.event as { id: string[] };
  expect(id).toContain("id");
  await one.round();
  expect(one.whys()).toEqual(["cursor"]);
});
