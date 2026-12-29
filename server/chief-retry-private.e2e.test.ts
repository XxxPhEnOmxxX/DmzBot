// A room's Chief cannot retry a thread that is private to someone else (ADR 0011, section 2): it is refused with 403,
// told the thread exists but is that person's own, and given nothing that names it. A thread that is not there stays 404.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

it("refuses a room's retry of another person's private thread with a 403 that names neither it nor its owner", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, []);
  const { url, dataDir } = fixture.info;
  const owner = async (method: string, path: string, body?: unknown, token?: string, expected = 200) => {
    const response = await fixtureFetch(url + path, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, fixture.auth!);
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(expected);
    return value;
  };
  const file = (threadId: string, extension: string) => join(dataDir, `${threadId}.${extension}`);
  const dump = async (threadId: string) => {
    await expect.poll(() => existsSync(file(threadId, "json")), { timeout: 20_000 }).toBe(true);
    return JSON.parse(readFileSync(file(threadId, "json"), "utf8"));
  };
  let reader: ((method: string, path: string) => Promise<{ status: number; body: any }>) | undefined;
  const messages = async (threadId: string) => (await reader!("GET", `/api/threads/${threadId}/messages?limit=100`)).body.messages as any[];
  const bots = async () => (await reader!("GET", "/api/bots")).body.bots as any[];
  try {
    const ana = seedFixturePerson(dataDir, url, { profile: "member", name: "Ana Souza", email: "ana@acme.test" });
    const rui = seedFixturePerson(dataDir, url, { profile: "member", name: "Rui Prado", email: "rui@acme.test" });
    reader = ana.api;
    const chief = (await owner("POST", "/api/bots", withOnly({ name: "Clive", section: "Ops", visibility: "everyone" }, "teamwork"), undefined, 201)).bot;
    const ada = (await owner("POST", "/api/bots", withOnly({ name: "Ada", section: "Ops", visibility: "everyone" }, "teamwork"), undefined, 201)).bot;
    // Clive coordinates the group both bots are in, which is what lets it retry a teammate's thread.
    const unit = (await owner("POST", "/api/org/units", { name: "Ops" })).unit.id as string;
    const me = (await owner("GET", "/api/identity/me")).person.id as string;
    await owner("PUT", `/api/org/units/${unit}/people/${me}`, { role: "responsible" });
    for (const id of [chief.id, ada.id]) await owner("PUT", `/api/bots/${id}/unit`, { unitId: unit });
    await owner("PUT", `/api/org/units/${unit}/coordinator`, { botId: chief.id });
    const room = (await owner("POST", "/api/groups", { name: "Ops room", memberIds: [chief.id, ada.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: chief.id } } }, undefined, 201)).group;

    const own = (await ana.api("POST", `/api/bots/${chief.id}/tasks`, { title: "Ana's private chat" })).body.task.threadId as string;
    const failing = join(dataDir, "ada-fails");
    const wrapper = join(dataDir, "retry-cli.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      'import { existsSync, readFileSync, rmSync } from "node:fs";',
      'import { join } from "node:path";',
      'const at = process.argv.indexOf("--mcp-config");',
      'const thread = at < 0 ? "probe" : JSON.parse(readFileSync(process.argv[at + 1], "utf8")).mcpServers?.agents?.env?.DMZ_THREAD_ID ?? "probe";',
      `process.env.FAKE_CLAUDE_MODE = thread === "probe" ? "happy" : thread === ${JSON.stringify(own)} || thread === ${JSON.stringify(room.threadId)} ? "slow" : existsSync(${JSON.stringify(failing)}) ? (rmSync(${JSON.stringify(failing)}), "exit-early") : "happy";`,
      `process.env.FAKE_CLAUDE_SLOW_FINISH_GATE = join(${JSON.stringify(dataDir)}, thread + ".gate");`,
      `process.env.FAKE_CLAUDE_DUMP = join(${JSON.stringify(dataDir)}, thread + ".json");`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    await owner("PATCH", "/api/instances/claude", { cli: wrapper });

    // Ana asks the Chief in her own conversation; the job it hands to Ada fails there, in a thread that is Ana's.
    expect((await ana.api("POST", `/api/bots/${chief.id}/messages`, { threadId: own, text: "Look after the invoices." })).status).toBe(202);
    const ownToken = (await dump(own)).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    writeFileSync(failing, "");
    const handed = await owner("POST", "/api/internal/coordinate-bots", { fromBotId: chief.id, fromThreadId: own, botIds: [ada.id], message: "Reconcile the September invoices.", thread: "new", reply: "resume" }, ownToken);
    const failed = handed.receipts[0].threadId as string;
    await expect.poll(async () => (await messages(failed)).some((m) => m.kind === "activity" && /exit_before_result|error/i.test(m.tool?.name ?? "")), { timeout: 20_000 }).toBe(true);
    await expect.poll(async () => (await bots()).find((b: any) => b.id === ada.id)?.tasks?.find((t: any) => t.threadId === failed)?.busy, { timeout: 30_000 }).toBe(false);
    const title = (await bots()).find((b: any) => b.id === ada.id).tasks.find((t: any) => t.threadId === failed).title as string;
    // Ana's retry, from her own conversation with the Chief, goes through; then her Chief's turn ends so the room's can start.
    const linesBeforeRetry = (await messages(failed)).length;
    const retried = await owner("POST", "/api/internal/retry-thread", { fromBotId: chief.id, fromThreadId: own, toBotId: ada.id, toThreadId: failed }, ownToken);
    expect(retried.message).toMatch(/is running again|queued/);
    await expect.poll(async () => (await messages(failed)).length, { timeout: 20_000 }).toBeGreaterThan(linesBeforeRetry);
    writeFileSync(file(own, "gate"), "finish");
    await expect.poll(async () => (await bots()).find((b: any) => b.id === ada.id)?.tasks?.find((t: any) => t.threadId === failed)?.busy, { timeout: 30_000 }).toBe(false);
    await expect.poll(async () => (await bots()).find((b: any) => b.id === chief.id)?.tasks?.every((t: any) => !t.busy), { timeout: 30_000 }).toBe(true);
    const linesBefore = (await messages(failed)).length;

    // Rui talks to the Chief in the room, and the Chief tries to retry Ana's thread from there.
    expect((await rui.api("POST", `/api/groups/${room.id}/messages`, { text: "Clive, how are the invoices going?" })).status).toBe(202);
    const inRoom = (await dump(room.threadId)).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const refused = await owner("POST", "/api/internal/retry-thread", { fromBotId: chief.id, fromThreadId: room.threadId, toBotId: ada.id, toThreadId: failed }, inRoom, 403);
    expect(refused.error).toMatch(/exists but is private to another person/);
    expect(refused.error).toMatch(/only from that person's own conversation with the lead bot/);
    const raw = JSON.stringify(refused);
    expect(title.length).toBeGreaterThan(3);
    expect(raw).not.toContain(title);
    expect(raw).not.toContain("Reconcile");
    expect(raw).not.toContain("Ana");
    expect(raw).not.toContain("Souza");
    expect(raw).not.toContain("ana@");
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await messages(failed)).toHaveLength(linesBefore);
    expect((await messages(room.threadId)).some((m) => m.kind === "activity" && (m.tool?.name ?? "").startsWith("Retried"))).toBe(false);

    // A thread that is not there is still a 404.
    const missing = await owner("POST", "/api/internal/retry-thread", { fromBotId: chief.id, fromThreadId: room.threadId, toBotId: ada.id, toThreadId: "no-such-thread" }, inRoom, 404);
    expect(missing.error).toBe("no such thread on that bot");
    writeFileSync(file(room.threadId, "gate"), "finish");
  } finally {
    await fixture.close();
  }
}, 150_000);
