import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { Audience } from "../audience.ts";
import type { Viewer } from "../bot-visibility.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../sessions.ts";
import type { PresenceClock } from "../team-presence.ts";
import { createTeamPresenceHost, type PresenceStream } from "./team-presence-host.ts";

const ADA = "ada@acme.test", BEN = "ben@acme.test";
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

/** Timers run when the test says, not on their own. */
function manualClock() {
  let now = 1_000;
  const timers: Array<{ at: number; run: () => void; done: boolean }> = [];
  const clock: PresenceClock = { now: () => now, later: (run, ms) => { const timer = { at: now + ms, run, done: false }; timers.push(timer); return { cancel: () => { timer.done = true; } }; } };
  const advance = (ms: number) => {
    now += ms;
    for (const timer of timers) if (!timer.done && timer.at <= now) { timer.done = true; timer.run(); }
  };
  return { clock, advance };
}

type Role = "owner" | "admin" | "member";

/** The roster as presence reads it: who is in it, and a word for each change. */
function roster() {
  const roles = new Map<string, Role>();
  const listeners = new Set<(email: string, change: "joined" | "role" | "left") => void>();
  const tell = (email: string, change: "joined" | "role" | "left") => { for (const listener of listeners) listener(email, change); };
  return {
    seen(email: string, role: Role): void {
      const known = roles.get(email);
      roles.set(email, role);
      if (known !== role) tell(email, known ? "role" : "joined");
    },
    left(email: string): void { if (roles.delete(email)) tell(email, "left"); },
    list: () => [...roles].map(([email, role]) => ({ email, role })),
    onChange: (listener: (email: string, change: "joined" | "role" | "left") => void) => listeners.add(listener),
  };
}

const session = (email: string, extra: Partial<SessionRecord> = {}): SessionRecord => ({ id: `s-${email}`, tokenHash: "x".repeat(64), label: "", scopes: ["client"], createdAt: 0, lastSeenAt: 0, expiresAt: Infinity,
  email, membershipAuthority: "team", teamRole: "member", ...extra });

/** A team with a bot's shared chat, Ada's private chat with it, Ada's own DmzBot, a group chat with it and one Ben may
 * not read. */
function setup(team = true) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-presence-"));
  dirs.push(dir);
  const people = team ? roster() : null;
  people?.seen(ADA, "member");
  people?.seen(BEN, "admin");
  const audiences: Record<string, Audience> = { shared: "team", "ada-private": "member:p_ada", "ada-own": "team", room: "room:g1", "room-own": "room:g2", hidden: "team" };
  const bots: Record<string, { defaultBot?: { person?: string } }> = { scout: {}, dmzbot: { defaultBot: { person: ADA } } };
  const threadBots: Record<string, string> = { shared: "scout", "ada-private": "scout", "ada-own": "dmzbot", hidden: "scout" };
  const groups: Record<string, { memberIds: string[] }> = { room: { memberIds: ["scout"] }, "room-own": { memberIds: ["scout", "dmzbot"] } };
  const sent: Array<{ to: string; frame: Record<string, unknown> }> = [];
  const stream = (name: string, person?: SessionRecord): PresenceStream & { name: string } => ({
    name, person, send: (_kind, json) => { sent.push({ to: name, frame: JSON.parse(json) }); return true; },
  });
  const streams = [stream(ADA, session(ADA)), stream(BEN, session(BEN, { teamRole: "admin", scopes: ["admin", "client"] })),
    stream("move-in", session("mover@acme.test", { moveIn: "b1" })), stream("server")];
  const broadcasts: Array<Record<string, unknown>> = [];
  const { clock, advance } = manualClock();
  const host = createTeamPresenceHost<PresenceStream & { name: string }>({
    people,
    broadcast: (payload) => broadcasts.push(payload),
    audienceOf: (threadId) => audiences[threadId] ?? "team",
    store: () => ({ botByThread: (threadId: string) => (threadBots[threadId] ? bots[threadBots[threadId]!] : null), groupByThread: (threadId: string) => groups[threadId], bot: (id: string) => bots[id] ?? null }) as never,
    // Ben (an admin) sees every bot but not "hidden"'s chat in this test; everyone sees their own.
    visibleTo: (viewer: Viewer) => ({ thread: (threadId: string) => !(threadId === "hidden" && viewer.email === BEN) }),
    clock,
  });
  const post = async (email: string | null, body: unknown, extra: Partial<SessionRecord> = {}) => {
    const answers: Array<[number, unknown]> = [];
    const auth: RequestAuth = email ? { kind: "session", session: session(email, extra), via: "bearer", scopes: ["client"] } as RequestAuth : { kind: "loopback", scopes: ["admin", "client"] };
    await host.routes({ req: {} as never, res: {} as never, url: new URL("http://x/api/presence/here"), path: "/api/presence/here", method: "POST", auth,
      json: ((_res: unknown, status: number, value: unknown) => { answers.push([status, value]); }) as never, readBody: (async () => body) as never });
    return answers[0];
  };
  return { host, people, streams, sent, broadcasts, post, advance };
}

describe("the presence host", () => {
  it("counts team sessions' streams only, and tells every team stream", () => {
    const { host, streams, sent } = setup();
    for (const one of streams) host.streams.add(one);
    const arrivals = sent.filter((one) => one.frame.kind === "team.presence");
    // Each arrival reaches the team streams open by then: Ada's only her own, Ben's both.
    expect(arrivals.map((one) => [one.frame.email, one.to])).toEqual([[ADA, ADA], [BEN, ADA], [BEN, BEN]]);
    expect(host.of!(ADA)).toEqual({ here: true });
    expect(host.of!("mover@acme.test")).toMatchObject({ here: false });
    expect([...host.streams].map((one) => one.name)).toEqual([ADA, BEN, "move-in", "server"]);
  });

  it("starts a person's grace when their stream leaves the set, once", () => {
    const { host, streams, advance } = setup();
    host.streams.add(streams[0]!);
    expect(host.streams.delete(streams[0]!)).toBe(true);
    expect(host.streams.delete(streams[0]!)).toBe(false);
    host.streams.add(streams[0]!);
    advance(60_000);
    expect(host.of!(ADA).here, "the second delete did not count").toBe(true);
    host.streams.delete(streams[0]!);
    advance(60_000);
    expect(host.of!(ADA).here).toBe(false);
  });

  it("shows a person only in a conversation more than one person reads, and only to those who read it", async () => {
    const { host, streams, sent, post, advance } = setup();
    for (const one of streams) host.streams.add(one);
    sent.length = 0;
    for (const threadId of ["ada-private", "ada-own", "room-own", "hidden"]) {
      expect(await post(ADA, { tab: "t1", threadId })).toEqual([200, { ok: true }]);
      expect(await post(BEN, { tab: "t1", threadId })).toEqual([200, { ok: true }]);
      advance(1_000);
    }
    expect(sent.filter((one) => one.frame.kind === "thread.presence").map((one) => [one.to, one.frame.threadId, one.frame.people])).toEqual([[ADA, "hidden", [ADA]]]);
    sent.length = 0;
    await post(ADA, { tab: "t1", threadId: "shared" });
    await post(BEN, { tab: "t1", threadId: "shared" });
    advance(1_000);
    expect(sent.map((one) => [one.to, one.frame])).toEqual([
      [ADA, { kind: "thread.presence", threadId: "shared", people: [ADA, BEN] }],
      [BEN, { kind: "thread.presence", threadId: "shared", people: [ADA, BEN] }],
    ]);
    await post(ADA, { tab: "t1", threadId: "room" });
    advance(1_000);
    expect(sent.filter((one) => one.frame.threadId === "room").map((one) => one.to)).toEqual([ADA]);
    expect(JSON.stringify(sent)).not.toMatch(/ada-private|ada-own|room-own/);
  });

  it("refuses a request without a tab, and counts nothing for the server or a move-in sign-in", async () => {
    const { host, post } = setup();
    expect((await post(ADA, { threadId: "shared" }))?.[0]).toBe(400);
    expect(await post(null, { tab: "t1", threadId: "shared" })).toEqual([200, { ok: true }]);
    expect(await post("mover@acme.test", { tab: "t1", threadId: "shared" }, { moveIn: "b1" })).toEqual([200, { ok: true }]);
    expect(host.of!("mover@acme.test").here).toBe(false);
  });

  it("does nothing off a team", async () => {
    const { host, streams, sent, post } = setup(false);
    for (const one of streams) host.streams.add(one);
    expect(sent).toEqual([]);
    expect(host.of).toBeUndefined();
    expect((await post(ADA, { tab: "t1", threadId: "shared" }))?.[0]).toBe(404);
  });

  it("tells every app when someone joins, changes role or leaves, once, and forgets who left", () => {
    const { host, people, broadcasts, streams, advance } = setup();
    host.streams.add(streams[0]!);
    expect(host.of!(ADA).here).toBe(true);
    people!.seen("cy@acme.test", "member");
    people!.seen(ADA, "admin");
    people!.left(ADA);
    expect(host.of!(ADA).here).toBe(false);
    expect(broadcasts).toEqual([]);
    advance(1_000);
    expect(broadcasts).toEqual([{ kind: "team.people" }]);
    people!.seen(BEN, "admin");
    advance(1_000);
    expect(broadcasts).toHaveLength(1);
  });
});

describe("the presence host in server mode", () => {
  const ANA = { key: personKeyOf("p-ana"), id: "p-ana", name: "Ana", email: "ana@acme.test" };
  const BIA = { key: personKeyOf("p-bia"), id: "p-bia", name: "Bia", email: "bia@acme.test" };
  const GIL = { key: personKeyOf("p-gil"), id: "p-gil", name: "Gil", email: "gil@acme.test" };
  /** A person of identity.db: no membershipAuthority, and the account's id, not the address, is who they are. */
  const account = (one: { id: string; email: string }): SessionRecord => ({ id: `s-${one.id}`, tokenHash: "x".repeat(64), label: "", scopes: ["client"], createdAt: 0, lastSeenAt: 0, expiresAt: 0, userId: one.id, identityPerson: true, email: one.email });

  function server(active = [ANA, BIA, GIL]) {
    const { clock, advance } = manualClock();
    const sent: Array<{ to: string; frame: Record<string, unknown> }> = [];
    const stream = (one: { id: string; email: string }): PresenceStream & { name: string } => ({ name: one.id, person: account(one), send: (_kind, json) => { sent.push({ to: one.id, frame: JSON.parse(json) }); return true; } });
    const host = createTeamPresenceHost<PresenceStream & { name: string }>({
      people: null, directory: { active: () => active }, broadcast: () => {}, clock,
      audienceOf: (threadId) => (threadId === "ana-private" ? `member:${ANA.key}` : "room:g1"),
      store: () => ({ botByThread: () => null, groupByThread: () => ({ memberIds: ["scout"] }), bot: () => ({}) }) as never,
      // Gil reads no room here.
      visibleTo: (viewer: Viewer) => ({ thread: () => !(viewer.kind === "member" && viewer.person === GIL.key) }),
    });
    const post = async (one: { id: string; email: string }, threadId: string, tab = "t1") => {
      const auth = { kind: "session", session: account(one), via: "cookie", scopes: ["client"] } as RequestAuth;
      const answers: unknown[] = [];
      await host.routes({ req: {} as never, res: {} as never, url: new URL("http://x/api/presence/here"), path: "/api/presence/here", method: "POST", auth,
        json: ((_res: unknown, status: number) => { answers.push(status); }) as never, readBody: (async () => ({ tab, threadId })) as never });
      return answers[0];
    };
    return { host, sent, stream, post, advance };
  }

  it("counts a person of identity.db by their key, with no membershipAuthority, and names them by their address in the frames", () => {
    const { host, sent, stream } = server();
    host.streams.add(stream(ANA));
    expect(host.of!(ANA.key)).toEqual({ here: true });
    expect(host.of!(BIA.key)).toEqual({ here: false });
    expect(sent.filter((one) => one.frame.kind === "team.presence")).toEqual([{ to: ANA.id, frame: { kind: "team.presence", email: ANA.email, here: true } }]);
  });

  it("shows a room to those who read it and to nobody else, and never a private conversation", async () => {
    const { host, sent, stream, post, advance } = server();
    for (const one of [ANA, BIA, GIL]) host.streams.add(stream(one));
    sent.length = 0;
    await post(ANA, "room"); await post(BIA, "room"); await post(GIL, "room"); await post(ANA, "ana-private", "t2");
    advance(1_000);
    const frames = sent.filter((one) => one.frame.kind === "thread.presence");
    expect(frames.map((one) => one.to).sort()).toEqual([ANA.id, BIA.id]);
    expect(frames.every((one) => (one.frame.people as string[]).join() === [ANA.email, BIA.email].join() && one.frame.threadId === "room")).toBe(true);
    expect(JSON.stringify(sent)).not.toMatch(/ana-private|gil@acme/);
  });

  it("leaves out someone deactivated: they are not counted, and no frame names them", async () => {
    const { host, sent, stream, post, advance } = server([ANA, BIA]);
    host.streams.add(stream(GIL));
    await post(GIL, "room");
    advance(1_000);
    expect(sent).toEqual([]);
    expect(host.of!(GIL.key).here).toBe(true);
  });
});
