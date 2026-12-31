// The admin activity log, for the changes that are not a settings field or a bot's own setup: the skill library, the
// team's memory, a secret replaced, and a secret or login saved or lent from a card in a shared conversation.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const dump = join(mkdtempSync(join(tmpdir(), "dmz-activity-more-")), "spawn.json");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
let server: IdentityServer;
let owner: string, auditor: string;
let botId: string, otherId: string, roomId: string, roomThread: string;

type Json = Record<string, any>;
type Row = { type: string; action?: string; target?: Json; changed?: string[] };
const ok = async (method: string, path: string, body?: unknown, status?: number) => {
  const answered = await server.answer(method, path, owner, {}, body);
  if (status === undefined) expect(answered.status, `${method} ${path} ${JSON.stringify(answered.body)}`).toBeLessThan(300);
  else expect(answered.status, `${method} ${path} ${JSON.stringify(answered.body)}`).toBe(status);
  return answered.body as Json;
};
/** The rows the owner reads, oldest first, of the changes made after `from` of them. */
const rows = async () => (((await server.answer("GET", "/api/admin-activity?what=all", owner)).body.entries ?? []) as Row[]).filter((row) => row.type === "admin").reverse();
const added = async (from: number, work: () => Promise<unknown>) => {
  await work();
  await new Promise((resolve) => setTimeout(resolve, 300));
  return (await rows()).slice(from);
};
const count = async () => (await rows()).length;

const roomTurn = () => turnOf(botId, roomThread, `/api/groups/${roomId}`);

/** A turn left running in a conversation, and its bot's own tools. */
async function turnOf(botId: string, threadId: string, home: string) {
  const marker = `TURN-${randomUUID()}`;
  rmSync(dump, { force: true });
  await ok("POST", `${home}/messages`, { text: marker, threadId, sendId: randomUUID() });
  let raw = "";
  await vi.waitFor(() => {
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    expect(raw).toContain(marker);
    expect(raw).toContain("DMZ_COMMS_TOKEN");
  }, { timeout: 30_000, interval: 100 });
  const token = (JSON.parse(raw) as Json).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN as string;
  const tool = async (path: string, body: object) => {
    const answered = await server.answer("POST", path, undefined, { authorization: `Bearer ${token}` }, { botId, threadId, fromBotId: botId, fromThreadId: threadId, ...body });
    expect(answered.status, `${path} ${JSON.stringify(answered.body)}`).toBeLessThan(300);
  };
  const card = async (kind: "signIn" | "secret", skip: string[] = []) => {
    const messages = (await ok("GET", `/api/threads/${threadId}/messages`)).messages as Json[];
    return messages.filter((one) => one[kind] && !skip.includes(one.id)).at(-1)!.id as string;
  };
  const stop = () => server.answer("POST", `${home}/interrupt`, owner, {}, { threadId });
  return { threadId, tool, card, stop };
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  auditor = server.cookieFor(["audit.view"]);
  const bot = async (name: string) => ((await ok("POST", "/api/bots", withOnly({ name, modelSelection: MODEL }, "browser", "credentials", "setup"))).bot as Json).id as string;
  botId = await bot("Card Wren");
  otherId = await bot("Spare Tern");
  await ok("PUT", `/api/bots/${botId}/access`, { everyone: "chat", people: {} });
  const room = (await ok("POST", "/api/groups", { name: "Ops room", memberIds: [botId] })).group as Json;
  roomId = room.id as string;
  roomThread = room.threadId as string;
  await ok("PUT", "/api/config", { features: { skillsLibrary: true } });
}, 120_000);
afterAll(async () => { await server?.stop(); rmSync(dirname(dump), { recursive: true, force: true }); });

const NOTE = "library-fixture-text-14142135";

describe("the admin activity log, the server's library and the team's memory", () => {
  it("records a library skill imported and changed, and a team memory, never their text", async () => {
    const seen = await added(await count(), async () => {
      await ok("POST", "/api/skills-library", { text: `---\nname: audit-lib\ndescription: fixture\n---\n${NOTE}\n` }, 201);
      await ok("PATCH", "/api/skills-library/audit-lib", { enabled: true });
      const made = await ok("POST", "/api/team-memory?section=", { kind: "term", name: "ZEBRAFACT", detail: NOTE }, 201);
      const entry = (made.entries as Json[]).find((one) => one.name === "ZEBRAFACT")!;
      await ok("PATCH", `/api/team-memory/${entry.id}?section=`, { detail: `${NOTE}-new`, expectedRevision: entry.revision });
      const now = ((await ok("GET", "/api/team-memory?section=")).entries as Json[]).find((one) => one.id === entry.id)!;
      await ok("DELETE", `/api/team-memory/${entry.id}?section=&revision=${now.revision}`);
    });
    expect(seen.map((row) => row.action)).toEqual(["library-skill.create", "library-skill.update", "team-memory.create", "team-memory.update", "team-memory.delete"]);
    expect(seen[1]).toMatchObject({ target: { kind: "library-skill", name: "audit-lib" }, changed: ["enabled"] });
    expect(seen[3]).toMatchObject({ changed: ["detail"] });
    expect(JSON.stringify(seen)).not.toContain("14142135");
    expect(JSON.stringify(seen)).not.toContain("ZEBRAFACT");
    expect((await server.answer("GET", "/api/admin-activity?what=all", auditor)).status).toBe(200);
  }, 60_000);

  it("calls a secret that replaced one an update, by its id or by its name", async () => {
    const id = ((await ok("POST", "/api/vault/secrets", { name: "Replaced key", value: "first-value-1" }, 201)).secret as Json).id as string;
    const seen = await added(await count(), async () => {
      await ok("POST", "/api/vault/secrets", { id, name: "Replaced key", value: "second-value-2" }, 201);
      await ok("POST", "/api/vault/secrets", { name: "Replaced key", value: "third-value-3" }, 201);
    });
    expect(seen.map((row) => row.action)).toEqual(["secret.update", "secret.update"]);
  }, 60_000);
});

describe("the admin activity log, a room's memory", () => {
  it("records an admin undoing a change in it, with the room's name and never the text", async () => {
    const turn = await roomTurn();
    await turn.tool("/api/internal/memory", { action: "append", text: "room-fixture-text-16180339" });
    await turn.stop();
    const journal = (await ok("GET", `/api/groups/${roomId}/memory/${botId}/journal`)).entries as Json[];
    const seen = await added(await count(), () => ok("POST", `/api/groups/${roomId}/memory/${botId}/journal/${journal[0]!.id}/revert`));
    expect(seen).toEqual([expect.objectContaining({ action: "memory.update", target: expect.objectContaining({ kind: "bot", id: botId, name: "Card Wren" }), changed: expect.arrayContaining(["Ops room"]) })]);
    expect(JSON.stringify(seen)).not.toContain("16180339");
  }, 60_000);
});

describe("the admin activity log, a card in a shared conversation", () => {
  it("records a login saved from it and a saved login lent from it, never the password", async () => {
    const lent = ((await ok("POST", "/api/logins", { site: "lent.acme.test", username: "lent@acme.test", password: "lent-pass-1", bots: [otherId] }, 201)).login as Json).id as string;
    const turn = await roomTurn();
    await turn.tool("/api/internal/request-sign-in", { site: "portal.acme.test", url: "https://portal.acme.test/login" });
    const first = await turn.card("signIn");
    const saved = await added(await count(), () => ok("POST", `/api/bots/${botId}/sign-in-cards/${first}/save-login`, { threadId: turn.threadId, username: "team@acme.test", password: "card-pass-27182818" }));
    expect(saved).toEqual([expect.objectContaining({ action: "login.create", target: expect.objectContaining({ kind: "login", name: "acme.test" }) })]);
    await turn.stop();

    const again = await roomTurn();
    await again.tool("/api/internal/request-sign-in", { site: "lent.acme.test", url: "https://lent.acme.test/login" });
    const second = await again.card("signIn", [first]);
    const used = await added(await count(), () => ok("POST", `/api/bots/${botId}/sign-in-cards/${second}/use-login`, { threadId: again.threadId, loginId: lent }));
    expect(used).toEqual([expect.objectContaining({ action: "login.update", changed: ["bots"], target: expect.objectContaining({ id: lent }) })]);
    await again.stop();
    expect(JSON.stringify([...saved, ...used])).not.toContain("27182818");
  }, 120_000);

  it("records a secret saved from it and a saved secret lent from it, never the value", async () => {
    const lent = ((await ok("POST", "/api/vault/secrets", { name: "Lent mail key", value: "lent-value-1", bots: [otherId] }, 201)).secret as Json).id as string;
    const turn = await roomTurn();
    await turn.tool("/api/internal/request-credential", { label: "Card mail key", reason: "Fixture.", delivery: "ref" });
    const first = await turn.card("secret");
    const saved = await added(await count(), () => ok("POST", `/api/bots/${botId}/secret-cards/${first}/save`, { threadId: turn.threadId, value: "card-value-31415926" }));
    expect(saved).toEqual([expect.objectContaining({ action: "secret.create", target: expect.objectContaining({ kind: "secret", name: "Card mail key" }) })]);
    await turn.stop();

    const again = await roomTurn();
    await again.tool("/api/internal/request-credential", { label: "Lent mail key", reason: "Fixture.", delivery: "ref" });
    const second = await again.card("secret", [first]);
    const used = await added(await count(), () => ok("POST", `/api/bots/${botId}/secret-cards/${second}/use`, { threadId: again.threadId, itemId: lent }));
    expect(used).toEqual([expect.objectContaining({ action: "secret.update", changed: ["bots"], target: expect.objectContaining({ id: lent, name: "Lent mail key" }) })]);
    await again.stop();
    expect(JSON.stringify([...saved, ...used])).not.toContain("31415926");
  }, 120_000);
});

describe("the admin activity log, a card in a person's own DmzBot", () => {
  it("records a secret of the company's lent to it, as Settings does, and nothing of the person's own", async () => {
    const mine = ((await ok("GET", "/api/bots")).bots as Json[]).find((one) => one.defaultBot?.person)!;
    const lent = ((await ok("POST", "/api/vault/secrets", { name: "Billing portal key", value: "lent-value-2", bots: [otherId] }, 201)).secret as Json).id as string;
    const turn = await turnOf(mine.id, mine.threadId, `/api/bots/${mine.id}`);
    await turn.tool("/api/internal/request-credential", { label: "Private diary key", reason: "Fixture.", delivery: "ref" });
    const first = await turn.card("secret");
    const own = await added(await count(), () => ok("POST", `/api/bots/${mine.id}/secret-cards/${first}/save`, { threadId: turn.threadId, value: "own-value-57721566" }));
    expect(own).toEqual([]);
    await turn.stop();

    const again = await turnOf(mine.id, mine.threadId, `/api/bots/${mine.id}`);
    await again.tool("/api/internal/request-credential", { label: "Billing portal key", reason: "Fixture.", delivery: "ref" });
    const second = await again.card("secret", [first]);
    const used = await added(await count(), () => ok("POST", `/api/bots/${mine.id}/secret-cards/${second}/use`, { threadId: again.threadId, itemId: lent }));
    expect(used).toEqual([expect.objectContaining({ action: "secret.update", changed: ["bots"], target: { kind: "secret", id: lent, name: "Billing portal key" } })]);
    await again.stop();
  }, 120_000);
});
