// The mailbox card in a chat on a server (2026-12-17-35): only the person whose private chat it is fills it, into their
// own store.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";
import { cardMailbox } from "../email/cards.ts";
import { openGuard } from "../email/client.ts";
import type { DiscoverDeps } from "../email/discover.ts";
import { createPersonEmail } from "../email/people.ts";
import { createEmailService } from "../email/service.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createSecretCardRoutes } from "../routes/secret-cards.ts";
import type { BotRecord, Message } from "../store.ts";
import { TEAM_READER, VaultStore } from "../vault-store.ts";
import { createSecretCards } from "./secret-cards.ts";

const ANA = personKeyOf("ana"), BIA = personKeyOf("bia");
const PASSWORD = "fake-mailbox-password-1";
const NOWHERE: DiscoverDeps = { fetchText: async () => null, mx: async () => [], srv: async () => [], cname: async () => [], reverse: async () => [] };
const FAKES = { discover: NOWHERE, guard: openGuard, test: { mailbox: (async () => ({ messages: 1 })) as never, sending: (async () => {}) as never } };
const THREADS: Record<string, string> = { "ana-chat": ANA, "bia-chat": BIA };
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const session = (id: string, permissions = ["connections.own"]): RequestAuth => ({
  kind: "session", via: "cookie", scopes: ["client"],
  session: { id: `s-${id}`, userId: id, identityPerson: true, email: `${id}@acme.test` }, principal: { permissions: new Set(permissions) },
}) as unknown as RequestAuth;

function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-mail-card-"));
  dirs.push(dataDir);
  const lines: Message[] = [];
  let ids = 0;
  const store = {
    activePath: () => lines,
    messagesFor: () => lines,
    appendMessage: (_threadId: string, message: Omit<Message, "id" | "at">) => { const full = { id: `m${++ids}`, at: Date.now(), ...message } as Message; lines.push(full); return full; },
    patchMessage: (_threadId: string, id: string, patch: Partial<Message>) => { const line = lines.find((one) => one.id === id)!; Object.assign(line, patch); return line; },
    botByThread: () => null, groupByThread: () => undefined, onChange: () => () => {},
  };
  const people = createPersonEmail({ dataDir, available: () => true, active: () => true, service: FAKES });
  const service = createEmailService({ dataDir, refusal: "each person's own", ...FAKES });
  /** Whom the conversation's turn acts for, and the bots each person's connections serve. */
  const acting: Record<string, string> = { ...THREADS };
  const released = new Set([`${ANA}:ledger`]);
  const bot = { id: "ledger", name: "Ledger" } as BotRecord;
  const cards = createSecretCards({
    store: store as never, cfg: {} as AppConfig, botLogins: { credentialConfig: (config) => ({ ...config, onePassword: { connected: false } }), linkedSecret: async () => null },
    vaultStore: new VaultStore({ dataDir }), vaultReader: () => TEAM_READER, vaultKeeper: (threadId) => THREADS[threadId] ?? null,
    phoneSecrets: {} as never, phoneSecretSubmissions: { has: () => false } as never,
    connectorThread: () => ({ bot, group: undefined }), answerCardNode: () => true, followCard: () => {}, dataDir, layerFolder: () => dataDir, turnVm: () => undefined,
    email: cardMailbox({
      service, people, keeper: (threadId) => THREADS[threadId] ?? null,
      turnPerson: (threadId, botId) => (acting[threadId] && released.has(`${acting[threadId]}:${botId}`) ? acting[threadId]! : null),
      addressOf: (person) => (person === ANA ? "ana@acme.test" : "bia@acme.test"), profileAddress: () => "company@acme.test",
    }),
  });
  const routes = createSecretCardRoutes({
    cards, phoneSecretSubmissions: { has: () => false }, threadVisible: () => true, answerContext: () => ({ shared: false }) as never,
    mailboxSaver: (auth, threadId) => auth.kind === "session" && personKeyOf((auth.session as { userId: string }).userId) === THREADS[threadId],
  });
  const save = async (auth: RequestAuth, messageId: string, threadId = "ana-chat") => {
    let answer: { status: number; body: Record<string, unknown> } | undefined;
    const path = `/api/bots/ledger/secret-cards/${messageId}/save`;
    await routes({
      req: { headers: { "content-type": "application/json" } }, res: { setHeader() {} }, url: new URL(`http://localhost${path}`), path, method: "POST", auth,
      json: (_res: unknown, status: number, body: Record<string, unknown>) => { answer = { status, body }; },
      readBody: async () => ({ threadId, address: "ana@shop.example", value: PASSWORD, imapHost: "imap.shop.example", smtpHost: "smtp.shop.example" }),
    } as never);
    return answer!;
  };
  const ask = (threadId: string, body: Record<string, unknown> = {}) => cards.requestCredential(bot, threadId, { credentialId: "email", ...body });
  const card = () => lines.findLast((line) => line.kind === "secret")!;
  const saved = (person: string) => people.of(person).store.list().map((one) => one.address);
  return { ask, card, save, saved, service, acting, released };
}

describe("the mailbox card on a server", () => {
  it("is filled only by the person whose private chat it is, into their own store", async () => {
    const { ask, card, save, saved, service } = setup();
    expect(await ask("ana-chat")).toMatchObject({ status: 201, body: { delivery: "email" } });
    expect(card().secret!.address, "their own address, not the company's").toBe("ana@acme.test");
    for (const auth of [session("bia"), session("bia", ["connections.own", "connectors.manage"]), { kind: "loopback", scopes: ["admin"] } as RequestAuth, { kind: "turn" } as unknown as RequestAuth]) {
      expect((await save(auth, card().id)).status).toBe(403);
    }
    expect([saved(ANA), saved(BIA), service.store.list()]).toEqual([[], [], []]);
    expect((await save(session("ana"), card().id)).status).toBe(200);
    expect(saved(ANA)).toEqual(["ana@shop.example"]);
    expect([saved(BIA), service.store.list()]).toEqual([[], []]);
  });

  it("tells a bot her mailbox is connected only in her own turn", async () => {
    const { ask, card, save, acting, released } = setup();
    await ask("ana-chat");
    await save(session("ana"), card().id);
    expect((await ask("ana-chat", { address: "ana@shop.example" })).body).toMatchObject({ alreadyConfigured: true });
    delete acting["ana-chat"];
    for (const [threadId, why] of [["ana-chat", "a routine"], ["room", "a room"]] as const) {
      const answer = await ask(threadId, { address: "ana@shop.example" });
      expect(answer.status, why).toBe(403);
      expect(answer.body.error, why).toMatch(/own private chat/);
    }
    acting["ana-chat"] = ANA;
    released.clear();
    expect((await ask("ana-chat")).status, "a bot she hasn't allowed").toBe(403);
    expect((await ask("bia-chat")).status).toBe(403);
  });
});
