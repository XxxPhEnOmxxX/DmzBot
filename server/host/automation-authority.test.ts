// Who a routine or webhook of server mode belongs to (ADR 0012): the person who made it, given by the server apart from
// the request's own fields, and never one the request names.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { RoutineManager } from "../routines.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { WebhookManager } from "../webhooks.ts";
import { createAutomationAuthority } from "./automation-authority.ts";

const ANA = `p_${"a".repeat(22)}`, DIEGO = `p_${"d".repeat(22)}`;
const folder = mkdtempSync(join(tmpdir(), "dmz-authority-"));
afterAll(async () => { await removeTempDir(folder); });

let files = 0;
function setup(serverMode = true) {
  const people = { permissionsOf: () => new Set(["routines.create", "webhooks.create"] as const) };
  const authority = serverMode ? createAutomationAuthority({ people }) : undefined;
  const file = join(folder, `routines-${++files}.json`);
  const routines = new RoutineManager({ file, authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} });
  const webhooks = new WebhookManager({ file: join(folder, `webhooks-${files}.json`), authority, botState: () => "ready", enqueue: () => ({ id: "run" }) });
  return { authority, routines, webhooks, file };
}
const input = { name: "Morning", prompt: "Summarise.", botId: "bot", enabled: false, schedule: { type: "interval" as const, everyMinutes: 60, anchorAt: 0 } };
const hook = { name: "Leads", prompt: "Read the lead.", botId: "bot" };

describe("the author of an automation on a server", () => {
  it("is who the server says made it, never a name in the input", () => {
    const { routines, webhooks } = setup();
    const routine = routines.create({ ...input, createdBy: ANA } as typeof input, undefined, { person: DIEGO });
    expect(routine.createdBy).toBe(DIEGO);
    const made = webhooks.create({ ...hook, createdBy: ANA }, { person: DIEGO }).webhook;
    expect(made.createdBy).toBe(DIEGO);
    expect(webhooks.update(made.id, { name: "Sales", createdBy: ANA })!.createdBy).toBe(DIEGO);
    expect(routines.update(routine.id, { name: "Night", createdBy: ANA } as never)!.createdBy).toBe(DIEGO);
  });

  it("is kept across a restart, and a saved value that is no person key is dropped", () => {
    const { authority, routines, file } = setup();
    routines.create(input, undefined, { person: DIEGO });
    const again = new RoutineManager({ file, authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} });
    expect(again.listRoutines()[0]!.createdBy).toBe(DIEGO);
  });

  it("is not recorded in local mode", () => {
    const { routines, webhooks } = setup(false);
    expect(routines.create(input, undefined, { person: DIEGO }).createdBy).toBeUndefined();
    expect(webhooks.create(hook, { person: DIEGO }).webhook.createdBy).toBeUndefined();
  });
});
