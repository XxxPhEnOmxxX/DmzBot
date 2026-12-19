// What the desktop's model-switch and approval smokes proved about the server's side, kept for the web (2026-12-14-26):
// a Custom thread cannot leave Custom through a model switch without bots.trust, a confirmed switch touches only its
// thread, and Full applies to one thread or, from bot settings, to all of them.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Shown = { id: string; threadId: string; approvalMode?: string; modelSelection?: { instanceId: string; model: string }; tasks?: { threadId: string; approvalMode?: string; modelSelection?: { instanceId: string; model: string } }[] };

let server: IdentityServer;
let admin: string, manager: string;

beforeAll(async () => {
  server = await startIdentityServer();
  await server.restart((dataDir) => {
    const path = join(dataDir, "config.json");
    const config = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { instances: {} };
    const fake = fileURLToPath(new URL("../testing/fake-codex-app-server.ts", import.meta.url));
    config.instances.codex = { driver: "codex", displayName: "Codex", config: { cli: fake } };
    writeFileSync(path, JSON.stringify(config));
  });
  admin = server.ownerCookie();
  manager = server.cookieFor(["bots.create", "bots.manage"]);
}, 90_000);

afterAll(async () => { await server?.stop(); });

const models = async () => ((await server.answer("GET", "/api/instances", admin)).body.instances as { instanceId: string; models: { default: string } }[]);
async function bot(name: string, instanceId: string): Promise<Shown> {
  const instance = (await models()).find((candidate) => candidate.instanceId === instanceId)!;
  const made = await server.answer("POST", "/api/bots", admin, {}, { name, modelSelection: { instanceId, model: instance.models.default } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const created = made.body.bot as Shown;
  expect((await server.answer("PUT", `/api/bots/${created.id}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
  return created;
}
const shown = async (cookie: string, id: string) => ((await server.answer("GET", "/api/bots?messages=0", cookie)).body.bots as Shown[]).find((candidate) => candidate.id === id)!;
const task = (candidate: Shown, threadId: string) => candidate.tasks!.find((entry) => entry.threadId === threadId)!;
const newTask = async (cookie: string, id: string, title: string) => (await server.answer("POST", `/api/bots/${id}/tasks`, cookie, {}, { title })).body.task as { threadId: string };

describe("model switches and approval levels over HTTP", () => {
  it("refuses a model switch that also leaves Custom, in either form, to someone without bots.trust", async () => {
    const created = await bot("Switch guard", "codex");
    expect((await server.answer("PATCH", `/api/bots/${created.id}`, admin, {}, { approvalMode: "custom" })).status).toBe(200);
    const { threadId } = await newTask(manager, created.id, "Managers thread");
    const claude = (await models()).find((candidate) => candidate.instanceId === "claude")!;
    const modelSelection = { instanceId: "claude", model: claude.models.default };
    for (const change of [{ approvalMode: "ask", modelSelection }, { resetApprovalToAsk: true, modelSelection }]) {
      const refused = await server.answer("PATCH", `/api/bots/${created.id}/tasks/${threadId}`, manager, {}, change);
      expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    }
    const after = task(await shown(manager, created.id), threadId);
    expect(after.approvalMode).toBe("custom");
    expect(after.modelSelection?.instanceId).toBe("codex");
  });

  it("scopes a confirmed switch to its thread: the bot, its sibling threads and their level stay, and a new thread starts on the last pick", async () => {
    const created = await bot("Scoped switch", "codex");
    expect((await server.answer("PATCH", `/api/bots/${created.id}`, admin, {}, { approvalMode: "custom" })).status).toBe(200);
    const sibling = await newTask(admin, created.id, "Unrelated custom conversation");
    const selected = await newTask(admin, created.id, "Research brief");
    const claude = (await models()).find((candidate) => candidate.instanceId === "claude")!;
    const modelSelection = { instanceId: "claude", model: claude.models.default };
    const switched = await server.answer("PATCH", `/api/bots/${created.id}/tasks/${selected.threadId}`, admin, {}, { modelSelection, resetApprovalToAsk: true });
    expect(switched.status, JSON.stringify(switched.body)).toBe(200);
    const thread = await shown(admin, created.id);
    expect(task(thread, selected.threadId)).toMatchObject({ approvalMode: "ask", modelSelection: { instanceId: "claude" } });
    expect(thread).toMatchObject({ approvalMode: "custom", modelSelection: { instanceId: "codex" } });
    expect(task(thread, sibling.threadId).approvalMode).toBe("custom");
    const fresh = (await server.answer("POST", `/api/bots/${created.id}/tasks`, admin, {}, { title: "Starts on the last pick" })).body.task as { modelSelection?: { instanceId: string }; approvalMode?: string };
    expect(fresh).toMatchObject({ modelSelection: { instanceId: "claude" }, approvalMode: "ask" });
    expect(await shown(admin, created.id)).toMatchObject({ approvalMode: "custom", modelSelection: { instanceId: "codex" } });
  });

  it("applies Full to one thread without moving the bot, and to every thread from the bot's settings", async () => {
    const created = await bot("Full levels", "claude");
    expect((await server.answer("PATCH", `/api/bots/${created.id}`, admin, {}, { approvalMode: "ask" })).status).toBe(200);
    const old = await newTask(admin, created.id, "Existing conversation");
    const only = await server.answer("PATCH", `/api/bots/${created.id}/tasks/${old.threadId}`, admin, {}, { approvalMode: "full" });
    expect(only.status, JSON.stringify(only.body)).toBe(200);
    let current = await shown(admin, created.id);
    expect(current.approvalMode).toBe("ask");
    expect(task(current, old.threadId).approvalMode).toBe("full");
    const all = await server.answer("PATCH", `/api/bots/${created.id}`, admin, {}, { approvalMode: "full", applyToAllThreads: true });
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    current = await shown(admin, created.id);
    expect(current.approvalMode).toBe("full");
    expect(current.tasks!.every((entry) => entry.approvalMode === "full")).toBe(true);
  });
});
