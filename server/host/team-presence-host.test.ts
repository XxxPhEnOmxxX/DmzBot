import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { Audience } from "../audience.ts";
import type { Viewer } from "../bot-visibility.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../identity/session-record.ts";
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


const session = (email: string, extra: Partial<SessionRecord> = {}): SessionRecord => ({ id: `s-${email}`, tokenHash: "x".repeat(64), label: "", scopes: ["client"], createdAt: 0, lastSeenAt: 0, expiresAt: Infinity,
  email, membershipAuthority: "team", teamRole: "member", ...extra });

/** A team with a bot's shared chat, Ada's private chat with it, Ada's own DmzBot, a group chat with it and one Ben may
 * not read. */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-presence-"));
  dirs.push(dir);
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
  const { clock } = manualClock();
  const host = createTeamPresenceHost<PresenceStream & { name: string }>({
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
  return { host, streams, sent, post };
}

describe("the presence host off server mode", () => {




  it("does nothing", async () => {
    const { host, streams, sent, post } = setup();
    for (const one of streams) host.streams.add(one);
    expect(sent).toEqual([]);
    expect(host.of).toBeUndefined();
    expect((await post(ADA, { tab: "t1", threadId: "shared" }))?.[0]).toBe(404);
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
      directory: { active: () => active }, clock,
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
