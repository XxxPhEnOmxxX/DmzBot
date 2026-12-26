// What leaving a group takes from a person in its room, on the real server in server mode (ADR 0014, item 3.1;
// 2026-12-13-11 F5b): the room's frames and notifications, and its memory in their turns.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { personKeyOf } from "../person-key.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-unit-room-e2e-"));
const dump = join(folder, "spawn.json");
const reply = join(folder, "reply");
let server: IdentityServer;
let owner: string, rita: string, caio: string;

type Heard = { event: string; data: Record<string, unknown> };

const me = async (cookie: string) => (await server.answer("GET", "/api/identity/me", cookie)).body.person as { id: string };
const messages = async (cookie: string, threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body.messages as { role: string; text?: string }[];
/** Says it in the conversation and waits for the engine's answer to be there. */
async function turn(cookie: string, path: string, threadId: string, text: string, answer: string) {
  writeFileSync(reply, answer);
  rmSync(dump, { force: true });
  const sent = await server.answer("POST", path, cookie, {}, { text, threadId });
  expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
  await vi.waitFor(async () => expect((await messages(cookie, threadId)).some((one) => one.role === "bot" && one.text?.includes(answer))).toBe(true), { timeout: 30_000, interval: 100 });
  expect(existsSync(dump)).toBe(true);
  return readFileSync(dump, "utf8");
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_REPLY_FILE: reply });
  owner = server.ownerCookie();
  rita = server.cookieFor(["rooms.create", "bots.manage", "bots.create"]);
  caio = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("leaving a group", () => {
  it("takes the room's frames, its notifications and its memory in the person's turns", async () => {
    const west = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Oeste" })).body.unit as { id: string }).id;
    const put = async (cookie: string, role: string) => expect((await server.answer("PUT", `/api/org/units/${west}/people/${(await me(cookie)).id}`, owner, {}, { role })).status).toBe(200);
    await put(rita, "responsible");
    await put(caio, "member");
    const bot = ((await server.answer("POST", "/api/bots", rita, {}, { name: "Oeste um" })).body.bot as { id: string }).id;
    expect((await server.answer("PUT", `/api/bots/${bot}/unit`, rita, {}, { unitId: west })).status).toBe(200);
    // Given by the group alone: a bot shared past the room's people is not fed by it, whoever is in the group.
    const given = await server.answer("PUT", `/api/bots/${bot}/access`, rita, {}, { everyone: "none", people: {} });
    expect(given.status, JSON.stringify(given.body)).toBe(200);

    const hears = server.stream(caio);
    await hears.waitFor((one) => one.event === "hello");
    const room = (await server.answer("POST", "/api/groups/default", rita, {}, { kind: "unit", unitId: west })).body.group as { id: string; threadId: string };
    // The member's open screen learns of the room the moment someone opens it.
    const about = (one: Heard) => JSON.stringify(one.data).includes(room.id) || JSON.stringify(one.data).includes(room.threadId);
    await hears.waitFor((one) => one.event === "group" && about(one));

    const said = (answer: string) => turn(rita, `/api/groups/${room.id}/messages`, room.threadId, "count the animals", answer);
    await said("@you the zebrafish count is quokka, please look at it");
    const notified = async (cookie: string) => ((await server.answer("GET", "/api/notifications", cookie)).body.notifications as { threadId: string }[]).some((one) => one.threadId === room.threadId);
    await vi.waitFor(async () => expect(await notified(caio)).toBe(true), { timeout: 15_000 });
    await hears.waitFor((one) => one.event === "notify" && about(one));

    // A room's words reach only the room's own turns (audience.ts): a member's own conversation never carries them, so
    // leaving takes away the room's turns, which are the only ones that do.
    const own = async (cookie: string) => {
      const threadId = ((await server.answer("POST", `/api/bots/${bot}/tasks`, cookie, {}, { title: "asking" })).body.task as { threadId: string }).threadId;
      return (await turn(cookie, `/api/bots/${bot}/messages`, threadId, "what was the zebrafish count of animals", "noted")).includes("quokka");
    };
    // Also shared with them by name, so the bot stays theirs after the group.
    const shared = await server.answer("PUT", `/api/bots/${bot}/access`, rita, {}, { everyone: "none", people: { [personKeyOf((await me(caio)).id)]: "chat" } });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    expect(await own(caio)).toBe(false);
    const posts = (cookie: string, text: string) => server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text });
    writeFileSync(reply, "three animals");
    rmSync(dump, { force: true });
    expect((await posts(caio, "count again, the member says")).status).toBeLessThan(300);
    await vi.waitFor(() => expect(readFileSync(dump, "utf8")).toContain("quokka"), { timeout: 30_000, interval: 100 });
    await vi.waitFor(async () => expect((await messages(rita, room.threadId)).some((one) => one.text === "three animals")).toBe(true), { timeout: 30_000, interval: 100 });

    // Whoever joins later reads the room from its start: a room's history belongs to who reads the room now.
    const nina = server.cookieFor([]);
    expect((await server.answer("GET", `/api/threads/${room.threadId}/messages`, nina)).status).toBe(404);
    await put(nina, "member");
    expect((await messages(nina, room.threadId)).map((one) => one.text ?? "").join("\n")).toContain("quokka");

    expect((await server.answer("DELETE", `/api/org/units/${west}/people/${(await me(caio)).id}`, owner)).status).toBe(200);
    await hears.closed();
    expect(await notified(caio)).toBe(false);
    expect((await posts(caio, "count once more")).status).toBe(404);
    expect(await own(caio)).toBe(false);

    const after = server.stream(caio), still = server.stream(rita);
    for (const stream of [after, still]) await stream.waitFor((one) => one.event === "hello");
    await said("@you a second zebrafish note, okapi, please look at it");
    await still.waitFor((one) => one.event === "notify" && about(one));
    expect(after.events.filter(about)).toEqual([]);
    expect(await notified(caio)).toBe(false);
    after.close();
    still.close();
  }, 180_000);
});

describe("a group's coordinator", () => {
  it("leads the group's room, and whoever replaces it takes its place there", async () => {
    const north = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Norte" })).body.unit as { id: string }).id;
    expect((await server.answer("PUT", `/api/org/units/${north}/people/${(await me(rita)).id}`, owner, {}, { role: "responsible" })).status).toBe(200);
    const bot = async (name: string) => {
      const id = ((await server.answer("POST", "/api/bots", rita, {}, { name })).body.bot as { id: string }).id;
      expect((await server.answer("PUT", `/api/bots/${id}/unit`, rita, {}, { unitId: north })).status).toBe(200);
      return id;
    };
    const first = await bot("Norte um"), second = await bot("Norte dois");
    const coordinate = async (botId: string) => expect((await server.answer("PUT", `/api/org/units/${north}/coordinator`, rita, {}, { botId })).status).toBe(200);
    const opened = async () => (await server.answer("POST", "/api/groups/default", rita, {}, { kind: "unit", unitId: north })).body.group as { threadId: string; defaultResponder: unknown };
    await coordinate(first);
    expect((await opened()).defaultResponder).toEqual({ kind: "member", botId: first });
    await coordinate(second);
    const room = await opened();
    expect(room.defaultResponder).toEqual({ kind: "member", botId: second });
    expect(JSON.stringify(await messages(rita, room.threadId))).toContain("Norte dois coordinates the group now");
    // Automatic, once somebody chose it, is theirs: no coordinator takes it.
    const roomId = (await opened() as unknown as { id: string }).id;
    const chose = await server.answer("PATCH", `/api/groups/${roomId}`, rita, {}, { defaultResponder: { kind: "auto" } });
    expect(chose.status, JSON.stringify(chose.body)).toBeLessThan(300);
    await coordinate(first);
    expect((await opened()).defaultResponder).toEqual({ kind: "auto" });
  }, 120_000);
});
