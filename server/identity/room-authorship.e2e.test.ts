// Whose a room's work is in server mode (2026-12-16-07): a goal's steps act for whoever set the goal, and work handed on
// into a room is whoever's asked for it, to stop it and to add to it. Two people, on the real server.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Launch = { url: string; token: string; threadId: string };
type Room = { id: string; threadId: string };

let server: IdentityServer;
let folder: string, release: string;
let owner: string, ana: string, bia: string, caio: string;
let nova: { id: string }, mira: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-room-authorship-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  ana = server.cookieFor(["rooms.create"]);
  bia = server.cookieFor([]);
  caio = server.cookieFor(["bots.manage"]);
  const make = async (name: string) => {
    const bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, visibility: "everyone" }, "teamwork", "credentials"))).body.bot as { id: string };
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    return bot;
  };
  nova = await make("Nova");
  mira = await make("Mira");
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });
// A failed test must not leave the engine letting every later turn end at once.
beforeEach(() => rmSync(release, { force: true }));

async function newRoom(members: { id: string }[]): Promise<Room> {
  const made = await server.answer("POST", "/api/groups", owner, {}, { name: `Hall ${randomUUID().slice(0, 6)}`, memberIds: members.map((bot) => bot.id) });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return made.body.group as Room;
}

const say = (room: Room, cookie: string, text: string, mode: "chat" | "goal" = "chat") =>
  server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text, mode, threadId: room.threadId, sendId: randomUUID() });

/** The turn whose prompt holds `text`, once the engine has it; it stays open until `finish`. */
async function turnWith(text: string): Promise<Launch> {
  let dump: { prompt: unknown; systemPrompt?: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await vi.waitFor(() => {
    dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    expect(JSON.stringify([dump!.prompt, dump!.systemPrompt])).toContain(text);
  }, { timeout: 30_000, interval: 50 });
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token, DMZ_THREAD_ID: threadId } = dump!.mcpConfig.mcpServers.agents.env;
  return { url: url!, token: token!, threadId: threadId! };
}

async function call(launch: Launch, path: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${launch.url}/api/internal/${path}`, {
    method: "POST", headers: { authorization: `Bearer ${launch.token}`, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, unknown> };
}

// The member list is empty on purpose: the permission gate answers first, so no room is made either way.
const mayCreateRooms = async (launch: Launch) => (await call(launch, "create-room", {})).body.code !== "agent_permission";

const stop = (room: Room, cookie: string) => server.answer("POST", `/api/groups/${room.id}/interrupt`, cookie, {}, { threadId: room.threadId });

const steer = (room: Room, cookie: string, queued: { body: Record<string, unknown> }) =>
  server.answer("POST", `/api/groups/${room.id}/queue/${queued.body.queueId as string}/steer`, cookie, {}, { threadId: room.threadId });
const unqueue = (room: Room, cookie: string, queued: { body: Record<string, unknown> }) =>
  server.answer("DELETE", `/api/groups/${room.id}/queue/${queued.body.queueId as string}`, cookie);
const NOT_YOURS = { status: 403, body: { code: "stop_not_yours" } };
const WAITS = { status: 403, body: { code: "waits_its_turn" } };
const live = async (launch: Launch) => (await fetch(`${launch.url}/api/internal/agents`, { headers: { authorization: `Bearer ${launch.token}` } })).status === 200;

/** Whom the server saved handed-on work as being for: what lends that person's apps and computer. */
const handedPeople = (): number => {
  try { return Object.keys((JSON.parse(readFileSync(join(dirname(server.dumpPath), "handed-people.json"), "utf8")) as { work: object }).work).length; } catch { return 0; }
};

async function handOn(from: Launch, to: Room, message: string): Promise<void> {
  const handed = await call(from, "coordinate-bots", { groupId: to.id, botIds: [mira.id], message, reply: "none" });
  expect(handed.status, JSON.stringify(handed.body)).toBe(200);
}

const setPermissions = async (cookie: string, permissions: string[]) => {
  const id = server.profileOf(cookie);
  const { profiles } = (await server.answer("GET", "/api/identity/profiles", owner)).body as { profiles: { id: string; name: string; updatedAt: number }[] };
  const profile = profiles.find((one) => one.id === id)!;
  const saved = await server.answer("PATCH", `/api/identity/profiles/${id}`, owner, {}, { name: profile.name, requiresCode: false, permissions, updatedAt: profile.updatedAt });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
};

describe("a goal set in a room", () => {
  it("acts for whoever set it, asking for their permissions again on each call and each step", async () => {
    const room = await newRoom([nova]);
    expect((await say(room, ana, "stack the chairs by colour", "goal")).status).toBeLessThan(300);
    const first = await turnWith("stack the chairs by colour");
    expect(await mayCreateRooms(first)).toBe(true);

    await setPermissions(ana, []);
    expect(await mayCreateRooms(first)).toBe(false);
    writeFileSync(release, "");
    // "released" is no control envelope, so the lead is asked again: the goal's next step.
    const second = await turnWith("valid control envelope");
    rmSync(release);
    expect(await mayCreateRooms(second)).toBe(false);
    await setPermissions(ana, ["rooms.create"]);
    expect(await mayCreateRooms(second)).toBe(true);
    expect((await stop(room, owner)).status).toBe(200);

    expect((await say(room, bia, "count the stools", "goal")).status).toBeLessThan(300);
    expect(await mayCreateRooms(await turnWith("count the stools"))).toBe(false);
    expect((await stop(room, owner)).status).toBe(200);
  }, 180_000);
});

describe("who decides about a goal that is running", () => {
  it("is whoever set it: their line joins it without ending it, another's waits, and only they or a manager stop it", async () => {
    const room = await newRoom([nova]);
    expect((await say(room, ana, "fold the blankets", "goal")).status).toBeLessThan(300);
    const step = await turnWith("fold the blankets");

    const theirs = await say(room, bia, "also the curtains");
    const hers = await say(room, ana, "and the towels");
    expect(hers.body.queued).toBe(true);
    expect(await steer(room, bia, theirs)).toMatchObject(WAITS);
    expect((await unqueue(room, bia, theirs)).status).toBe(200);
    expect(await steer(room, ana, hers)).toMatchObject({ status: 200, body: { steered: true } });
    expect(await live(step)).toBe(true);
    // Her line went into the step; the goal goes on to its next one.
    writeFileSync(release, "");
    await turnWith("valid control envelope");
    rmSync(release);
    expect(await stop(room, bia)).toMatchObject(NOT_YOURS);
    expect((await stop(room, ana)).status).toBe(200);

    expect((await say(room, ana, "roll the carpets", "goal")).status).toBeLessThan(300);
    await turnWith("roll the carpets");
    expect((await stop(room, caio)).status).toBe(200);
  }, 180_000);

  it("keeps work a step handed on theirs to stop, and lends it nothing of theirs", async () => {
    const asked = await newRoom([nova, mira]);
    const room = await newRoom([nova, mira]);
    const before = handedPeople();
    expect((await say(asked, ana, "tidy the loft", "goal")).status).toBeLessThan(300);
    await handOn(await turnWith("tidy the loft"), room, "Count the crates.");
    await turnWith("Count the crates.");
    expect(handedPeople()).toBe(before);
    expect(await stop(room, bia)).toMatchObject(NOT_YOURS);
    expect((await stop(room, ana)).status).toBe(200);
    expect((await stop(asked, owner)).status).toBe(200);
  }, 180_000);
});

describe("work handed on into a room", () => {
  it("does not take Stop from whoever's run it waits behind", async () => {
    const asked = await newRoom([nova, mira]);
    const room = await newRoom([nova, mira]);
    expect((await say(room, bia, "water the ferns", "goal")).status).toBeLessThan(300);
    await turnWith("water the ferns");
    expect((await say(asked, ana, "@Nova have Mira feed the fish")).status).toBeLessThan(300);
    await handOn(await turnWith("have Mira feed the fish"), room, "Feed the fish.");
    expect(await stop(room, ana)).toMatchObject(NOT_YOURS);
    expect((await stop(room, bia)).status).toBe(200);
    expect((await stop(asked, owner)).status).toBe(200);
  }, 180_000);

  it("is whoever's asked for it: only they or a manager stop it, their line joins it and another's waits", async () => {
    const asked = await newRoom([nova, mira]);
    const room = await newRoom([nova, mira]);
    expect((await say(asked, ana, "@Nova have Mira sweep the hall")).status).toBeLessThan(300);
    const asking = await turnWith("have Mira sweep the hall");
    const before = handedPeople();
    await handOn(asking, room, "Sweep the far corner.");
    await turnWith("Sweep the far corner.");
    expect(handedPeople()).toBeGreaterThan(before);

    const theirs = await say(room, bia, "also the windows");
    const hers = await say(room, ana, "and the door");
    expect(await steer(room, bia, theirs)).toMatchObject(WAITS);
    expect((await unqueue(room, bia, theirs)).status).toBe(200);
    expect((await steer(room, ana, hers)).status).toBe(200);

    expect(await stop(room, bia)).toMatchObject(NOT_YOURS);
    expect((await stop(room, ana)).status).toBe(200);
    expect((await stop(asked, owner)).status).toBe(200);
    // Her waiting line runs after her Stop: its turn has to be in before the next one, or its prompt lands over that one's.
    await turnWith("and the door");
    expect((await stop(room, ana)).status).toBe(200);

    const hall = await newRoom([nova, mira]), yard = await newRoom([nova, mira]);
    expect((await say(hall, ana, "@Nova have Mira mop the hall")).status).toBeLessThan(300);
    await handOn(await turnWith("have Mira mop the hall"), yard, "Mop the stairs.");
    await turnWith("Mop the stairs.");
    expect((await stop(yard, caio)).status).toBe(200);
    expect((await stop(hall, owner)).status).toBe(200);
  }, 180_000);
});

describe("stopping a room's run", () => {
  const parked = async (room: Room, brief: string) => {
    const db = new DatabaseSync(join(dirname(server.dumpPath), "runtime.db"), { readOnly: true });
    try { return (db.prepare("SELECT json FROM assignments").all() as { json: string }[]).map((row) => JSON.parse(row.json) as { brief: string; status: string; assignee: { destination: { threadId: string } } }).find((one) => one.brief === brief && one.assignee.destination.threadId === room.threadId)?.status; } finally { db.close(); }
  };

  it("leaves what another person has waiting behind it to run next, and a manager's Stop ends that too", async () => {
    const asked = await newRoom([nova, mira]);
    const room = await newRoom([nova, mira]);
    expect((await say(room, bia, "prune the roses", "goal")).status).toBeLessThan(300);
    await turnWith("prune the roses");
    expect((await say(asked, ana, "@Nova have Mira oil the hinges")).status).toBeLessThan(300);
    await handOn(await turnWith("have Mira oil the hinges"), room, "Oil the hinges.");
    expect((await stop(room, bia)).status).toBe(200);
    await turnWith("Oil the hinges.");
    expect(await stop(room, bia)).toMatchObject(NOT_YOURS);
    expect((await stop(room, ana)).status).toBe(200);
    expect((await stop(asked, owner)).status).toBe(200);

    expect((await say(room, bia, "trim the ivy", "goal")).status).toBeLessThan(300);
    await turnWith("trim the ivy");
    expect((await say(asked, ana, "@Nova have Mira grease the lock")).status).toBeLessThan(300);
    await handOn(await turnWith("have Mira grease the lock"), room, "Grease the lock.");
    expect((await stop(room, caio)).status).toBe(200);
    expect(await parked(room, "Grease the lock.")).toBe("cancelled");
    expect((await stop(asked, owner)).status).toBe(200);
  }, 180_000);

  it("still ends the stopper's own waiting work", async () => {
    const asked = await newRoom([nova, mira]);
    const room = await newRoom([nova, mira]);
    expect((await say(room, bia, "stack the logs", "goal")).status).toBeLessThan(300);
    await turnWith("stack the logs");
    expect((await say(asked, bia, "@Nova have Mira split the kindling")).status).toBeLessThan(300);
    await handOn(await turnWith("have Mira split the kindling"), room, "Split the kindling.");
    expect((await stop(room, bia)).status).toBe(200);
    expect(await parked(room, "Split the kindling.")).toBe("cancelled");
    expect((await stop(asked, owner)).status).toBe(200);
  }, 180_000);

  it("leaves another person's waiting line to run next", async () => {
    const room = await newRoom([nova]);
    expect((await say(room, bia, "rake the gravel", "goal")).status).toBeLessThan(300);
    await turnWith("rake the gravel");
    expect((await say(room, ana, "paint the gate")).body.queued).toBe(true);
    expect((await stop(room, bia)).status).toBe(200);
    await turnWith("paint the gate");
    expect((await stop(room, ana)).status).toBe(200);
  }, 180_000);

  it("in a room at rest, leaves another person's work and card that wait for an answer", async () => {
    const room = await newRoom([nova]);
    expect((await say(room, ana, "label the jars")).status).toBeLessThan(300);
    const asking = await turnWith("label the jars");
    const carded = await call(asking, "request-credential", { label: "Jar label key", reason: "To print the labels", delivery: "file" });
    expect(carded.status, JSON.stringify(carded.body)).toBeLessThan(300);
    writeFileSync(release, "");
    await vi.waitFor(async () => expect(await parked(room, "label the jars")).toBe("needs_input"), { timeout: 30_000, interval: 100 });
    rmSync(release);
    const card = async () => ((await server.answer("GET", `/api/threads/${room.threadId}/messages?limit=50`, ana)).body.messages as { secret?: { stopped?: boolean } }[]).find((line) => line.secret)?.secret;
    expect((await stop(room, bia)).status).toBe(200);
    expect(await parked(room, "label the jars")).toBe("needs_input");
    expect((await card())?.stopped).toBeUndefined();
    expect((await stop(room, ana)).status).toBe(200);
    expect(await parked(room, "label the jars")).toBe("cancelled");
    expect((await card())?.stopped).toBe(true);
  }, 180_000);
});

describe("work handed on, after a restart", () => {
  for (const mode of ["chat", "goal"] as const) {
    it(`from a ${mode} is still whoever's asked for it, and a goal's still lends nothing`, async () => {
      const asked = await newRoom([nova, mira]);
      const room = await newRoom([nova, mira]);
      const before = handedPeople();
      expect((await say(asked, ana, `@Nova air the ${mode} rooms`, mode)).status).toBeLessThan(300);
      await handOn(await turnWith(`air the ${mode} rooms`), room, `Open the ${mode} windows.`);
      await turnWith(`Open the ${mode} windows.`);
      await server.restart(() => rmSync(server.dumpPath, { force: true }));
      const again = await turnWith(`Open the ${mode} windows.`);
      expect(await mayCreateRooms(again)).toBe(true);
      expect(handedPeople() > before).toBe(mode === "chat");
      expect(await stop(room, bia)).toMatchObject(NOT_YOURS);
      expect((await stop(room, ana)).status).toBe(200);
      await stop(asked, owner);
    }, 180_000);
  }
});
