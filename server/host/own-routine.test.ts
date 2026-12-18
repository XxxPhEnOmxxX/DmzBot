import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { personKeyOf } from "../person-key.ts";
import { routineSource } from "../routine-authority.ts";
import { RoutineManager, type RoutineInput } from "../routines.ts";
import { createAutomationAuthority } from "./automation-authority.ts";
import { createOwnRoutine } from "./own-routine.ts";

const ANA = personKeyOf("ana"), BIA = personKeyOf("bia");
const PRIVATE: Record<string, string> = { "ana-chat": ANA, "bia-chat": BIA };
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function world() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-own-routine-"));
  dirs.push(dir);
  const people = new Map<string, Set<Permission> | null>([[ANA, new Set<Permission>(["routines.create"])], [BIA, new Set<Permission>(["routines.create"])]]);
  const levels = new Map<string, "edit" | "chat" | "none">([[ANA, "chat"], [BIA, "edit"]]);
  const authority = createAutomationAuthority({ people: { permissionsOf: (key) => people.get(key) ?? null }, level: (person) => levels.get(person) ?? "none" });
  let runs = 0;
  let resultsChat = (): string => `run-${++runs}`;
  const manager = new RoutineManager({
    file: join(dir, "routines.json"), authority, botState: () => "ready",
    createTask: () => ({ threadId: resultsChat() }), startTurn: async () => {},
  });
  authority.register(routineSource(manager));
  const chats = new Map<string, string>();
  const own = createOwnRoutine({
    run: (id) => manager.runById(id), routine: (id) => manager.routineById(id),
    blocked: (routine) => authority.blocked("routine", routine),
    privateTo: (threadId) => chats.get(threadId) ?? PRIVATE[threadId] ?? null,
  });
  let asked = 0;
  /** `bornIn`: asked for in that conversation; absent, made on screen. */
  const make = (bornIn?: string, more: Partial<RoutineInput> = {}) => manager.create(
    { name: "Mail", prompt: "Read my mail", botId: "shared", schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 }, ...more },
    bornIn ? { requestId: `q${++asked}`, messageId: "m", botId: "shared", threadId: bornIn, action: "create", fingerprintVersion: 1, fingerprint: `f${asked}` } : undefined, { person: ANA });
  /** A run of it, started by hand by `by`, in a conversation private to `at`. */
  const fire = async (routineId: string, by = ANA, at: string | null = ANA) => {
    const before = new Set(manager.listRuns().map((run) => run.id));
    manager.runNow(routineId, undefined, { person: by });
    await manager.tick();
    const run = manager.listRuns().find((one) => !before.has(one.id))!;
    const threadId = run.threadId!;
    if (at) chats.set(threadId, at);
    return { run, threadId };
  };
  return { manager, own, make, fire, people, levels, chats };
}

describe("the person a routine's run may use the connections of", () => {
  it("is its author for one made on screen or in their own private chat, in its own conversation alone", async () => {
    const w = world();
    for (const routine of [w.make(), w.make("ana-chat")]) {
      const { run, threadId } = await w.fire(routine.id);
      expect(w.own(run.id)).toBe(ANA);
      expect(w.own(run.id, threadId)).toBe(ANA);
      expect(w.own(run.id, "ana-chat"), "another conversation").toBeNull();
    }
  });

  it("is nobody for one born in a room or a shared chat, or running where others read", async () => {
    const w = world();
    const shared = await w.fire(w.make("room-chat").id);
    expect(w.own(shared.run.id)).toBeNull();
    const biaBorn = await w.fire(w.make("bia-chat").id);
    expect(w.own(biaBorn.run.id)).toBeNull();
    const open = await w.fire(w.make().id, ANA, null);
    expect(w.own(open.run.id), "a shared conversation").toBeNull();
    const elsewhere = await w.fire(w.make().id, ANA, BIA);
    expect(w.own(elsewhere.run.id), "another person's conversation").toBeNull();
    expect(w.own("no-such-run")).toBeNull();
  });

  it("is nobody when someone else pressed Run now, and the run keeps who did", async () => {
    const w = world();
    const routine = w.make();
    const byBia = await w.fire(routine.id, BIA);
    expect(byBia.run.firedBy).toBe(BIA);
    expect(w.own(byBia.run.id)).toBeNull();
    w.manager.handleRuntimeEvent({ eventId: "done", provider: "fake", threadId: byBia.threadId, createdAt: new Date().toISOString(), type: "turn.completed", ok: true });
    const byAna = await w.fire(routine.id);
    expect(w.own(byAna.run.id)).toBe(ANA);
  });

  it("is nobody once the author is off, lacks routines.create or may not use the bot, asked each time", async () => {
    const w = world();
    const { run } = await w.fire(w.make().id);
    expect(w.own(run.id)).toBe(ANA);
    for (const [now, what] of [[null, "deactivated"], [new Set<Permission>(), "no routines.create"]] as const) {
      w.people.set(ANA, now);
      expect(w.own(run.id), what).toBeNull();
    }
    w.people.set(ANA, new Set<Permission>(["routines.create"]));
    w.levels.set(ANA, "none");
    expect(w.own(run.id), "no access to the bot").toBeNull();
  });
});
