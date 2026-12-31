// What a turn's trigger_info is told of one automation's unattended work, by the level its person sees it at (2026-12-13-10 F6).
import { describe, expect, it } from "vitest";

import { personKey } from "../person-key.ts";
import { PASS } from "../routes/table.ts";
import type { RoutineRun } from "../routines.ts";
import { createMandateSurface, type MandateSurfaceDeps } from "./mandate-surface.ts";

const subject = { kind: "routine" as const, id: "r1" };
const surface = createMandateSurface({
  routines: () => [{ id: "r1", botId: "bot", createdBy: "p_ana" }], webhooks: () => [], apps: () => null,
  runs: () => [{ id: "run-1", routineId: "r1", createdBy: "p_marta", status: "completed", output: "OUTPUT-HIDDEN", scheduledFor: 1 } as unknown as RoutineRun],
  log: { events: () => [{ at: 1, type: "mandate-refused", subject, cls: "delete", tool: "TOOL-HIDDEN", source: "mcp:SOURCE-HIDDEN", reason: "outside-mandate", needsAttention: false, count: 3 }] },
  mandates: { pendings: () => [{ id: "p1", subject, state: "waiting", cls: "send-pay", tool: "TOOL-HIDDEN", target: "TARGET-HIDDEN", reason: "outside-mandate", responsible: "p_ana", at: 1, expiresAt: 2 }] },
  turns: {}, authority: {}, store: {},
} as unknown as MandateSurfaceDeps);

describe("trigger_info's follow-up", () => {
  it("is the two counts to who sees the automation only in summary: no tool, target, source, reason or answer", () => {
    expect(surface.followUp("r1", () => ({ person: "p_marta", summary: true, sees: () => false }))).toEqual({ waiting: 1, refused: 3 });
  });

  it("is nothing where the turn has nobody to tell", () => {
    expect(surface.followUp("r1", () => null)).toBeNull();
  });

  it("lists what waits and was refused to who sees it whole, with their own unlisted results", () => {
    const told = surface.followUp("r1", () => ({ person: "p_marta", summary: false, sees: () => false }));
    expect(told).toMatchObject({ results: [{ status: "completed", answer: "OUTPUT-HIDDEN" }] });
    expect(JSON.stringify(told)).not.toContain("TARGET-HIDDEN");
  });
});

describe("who answers what the work of a channel trigger waits for (2026-12-27-99)", () => {
  const answered: unknown[] = [], session = (name: string) => ({ id: name, email: `${name}@example.test`, userId: name, identityPerson: true as const });
  const trigger = { id: "t1", name: "Leaks", botId: "bot", createdBy: personKey(session("ana")), enabled: true };
  const wait = { id: "p1", subject: { kind: "messenger-trigger", id: "t1" }, state: "waiting", cls: "write", tool: "save", reason: "outside-mandate", responsible: personKey(session("ana")), at: 1, expiresAt: 9 };
  const ran = { id: "run-t", routineId: "t1", botId: "bot", createdBy: trigger.createdBy, threadId: "hidden", status: "completed", output: "GROUP-WORDS", scheduledFor: 1 };
  const made = (botShown = true, asked = wait.responsible) => createMandateSurface({
    routines: () => [], webhooks: () => [], apps: () => null, runs: () => [ran], channels: { get: () => undefined },
    visible: () => ({ bot: () => botShown, automationLevel: () => "whole", routineShown: () => true, hides: () => true }),
    authority: { item: (id: string) => (id === "t1" ? trigger : undefined), subjectOf: (id: string) => (id === "t1" ? { kind: "messenger-trigger", id } : undefined) },
    mandates: { pendings: () => [{ ...wait, responsible: asked }], answer: (...given: unknown[]) => { answered.push(given); return true; }, get: () => undefined },
    log: { events: () => [] }, turns: {}, store: {},
  } as unknown as MandateSurfaceDeps);
  let said: unknown;
  const call = async (surface: ReturnType<typeof made>, account: string, path: string, body?: unknown) => {
    let status = 0;
    const context = { req: {}, res: {}, path, method: body ? "POST" : "GET", auth: { kind: "session", session: session(account) }, json: (_res: unknown, code: number, out: unknown) => { status = code; said = out; }, readBody: async () => body };
    for (const route of surface.routes) if (await route(context as never) !== PASS) break;
    return status;
  };

  it("takes the answer of the responsible, and of nobody else or of one who no longer sees the bot", async () => {
    const answer = { allow: true }, path = "/api/automations/t1/pendings/p1";
    expect(await call(made(), "ana", path, answer)).toBe(200);
    expect(answered).toHaveLength(1);
    expect(await call(made(), "bia", path, answer), "another is not even told there is one").toBe(404);
    expect(await call(made(true, personKey(session("bia"))), "ana", path, answer), "a wait asked of who answered for it before").toBe(403);
    expect(await call(made(true, personKey(session("bia"))), "bia", path, answer)).toBe(404);
    expect(await call(made(false), "ana", path, answer), "who no longer sees the bot").toBe(403);
    expect(answered).toHaveLength(1);
  });

  it("gives who only answers what waits, and nothing its runs said", async () => {
    expect(await call(made(), "ana", "/api/automations/t1/activity")).toBe(200);
    expect(said).toMatchObject({ pendings: [{ id: "p1", mine: true }] });
    expect(said).not.toHaveProperty("runs");
    expect(JSON.stringify(said)).not.toContain("GROUP-WORDS");
  });

  it("opens no other way to change what the trigger may do alone", async () => {
    expect(made().sees({ kind: "session", session: session("ana") } as never, "t1")).toBe(false);
  });
});
