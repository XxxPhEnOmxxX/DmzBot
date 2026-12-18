// While an update holds this server's restart, a message to a room, or the new thread a room feed line starts, is refused
// in plain words before it is accepted, on an isolated fixture; once the hold is let go the room takes both.
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-dmz.ts";
import { RESTARTING_REFUSAL } from "./restart-hold.ts";

let fixture: VerificationServer;

beforeAll(async () => {
  fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
}, 90_000);
afterAll(async () => {
  await fixture?.close();
});

/** As the fixture's owner through the proxy: the server takes nobody's request. */
const call = async (method: string, path: string, body?: unknown) => fixture.api!(method, path, body) as Promise<{ status: number; body: any }>;

it("refuses a room message while the restart is held, and takes it once the hold is let go", async () => {
  const { body: { bots } } = await call("GET", "/api/bots");
  const created = await call("POST", "/api/groups", { name: "Garage", memberIds: [bots[0].id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bots[0].id } } });
  expect(created.status, JSON.stringify(created.body)).toBeLessThan(300);
  const room = created.body.group as { id: string; threadId: string };
  const lines = async () => (await call("GET", `/api/threads/${room.threadId}/messages`)).body.messages.length as number;
  const before = await lines();

  expect(await call("POST", "/api/updates/hold", { by: "update-all" })).toMatchObject({ status: 200, body: { held: true } });
  const refused = await call("POST", `/api/groups/${room.id}/messages`, { text: "Sort the shelf list", threadId: room.threadId });
  expect(refused).toMatchObject({ status: 409, body: { error: RESTARTING_REFUSAL } });
  expect(await lines()).toBe(before);
  const threads = async () => (await call("GET", `/api/groups/${room.id}/threads/summary`)).body.threads.length as number;
  const threadsBefore = await threads();
  const noThread = await call("POST", `/api/groups/${room.id}/tasks`, { activate: false });
  expect(noThread).toMatchObject({ status: 409, body: { error: RESTARTING_REFUSAL, code: "restarting" } });
  expect(await threads()).toBe(threadsBefore);

  expect(await call("DELETE", "/api/updates/hold", { by: "update-all" })).toMatchObject({ status: 200, body: { held: false } });
  const taken = await call("POST", `/api/groups/${room.id}/messages`, { text: "Sort the shelf list", threadId: room.threadId });
  expect(taken.status, JSON.stringify(taken.body)).toBeLessThan(300);
  expect((await call("POST", `/api/groups/${room.id}/tasks`, { activate: false })).status).toBe(201);
}, 90_000);
