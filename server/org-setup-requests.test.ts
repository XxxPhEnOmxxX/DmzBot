import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createManages } from "./identity/manages.ts";
import { createOrg } from "./identity/org.ts";
import { createPeopleDirectory } from "./identity/people-directory.ts";
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { createAutomationLog } from "./host/automation-log.ts";
import { createOrgHost } from "./host/org-host.ts";
import { createOrgSetupRequests } from "./org-setup-requests.ts";
import "./server-line-packs.ts";
import { personKeyOf } from "./person-key.ts";
import type { Message, Store } from "./store.ts";

let identity: ReturnType<typeof temporaryIdentity>, dir: string;
let messages: Message[];
let host: ReturnType<typeof createOrgHost>;
let requests: ReturnType<typeof createOrgSetupRequests>;

beforeEach(() => {
  identity = temporaryIdentity();
  dir = mkdtempSync(join(tmpdir(), "dmz-org-requests-"));
  messages = [];
  const org = createOrg(identity.db);
  host = createOrgHost({ org, manages: createManages(identity.db, org.read), people: createPeopleDirectory(identity.db), botsIn: () => 0, log: createAutomationLog({ file: join(dir, "log.json") }), tell: () => {} });
  const store = {
    messagesFor: () => messages,
    appendMessage: (_threadId: string, message: Partial<Message>) => { const made = { id: `m${messages.length}`, ...message } as Message; messages.push(made); return made; },
    patchMessage: (_threadId: string, id: string, patch: Partial<Message>) => { Object.assign(messages.find((one) => one.id === id)!, patch); },
  } as unknown as Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  requests = createOrgSetupRequests({ org: host, store });
});
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

const person = (email: string, profile = "member") => { const id = activePerson(identity.db, email, profile).id; return { id, key: personKeyOf(id), email }; };
const names = () => host.units().map((unit) => unit.name);
const card = () => messages.at(-1)!.card!;
const submit = (who: { key: string }, operations: unknown[], owner: string | null = null) =>
  requests.submit({ botId: "b1", threadId: "t1", person: who.key, owner, plan: { reason: "asked", org: operations } });

describe("the words of the card", () => {
  it("are in the language of who asked, the group's and person's names as written", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    host.createUnit(boss.key, { name: "Sul" });
    const store = { messagesFor: () => messages, appendMessage: (_t: string, message: Omit<Message, "id" | "at">) => { messages.push({ ...message, id: "m", at: 1 } as Message); return messages.at(-1)!; }, patchMessage: () => {} } as unknown as Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
    createOrgSetupRequests({ org: host, store, language: (key) => (key === boss.key ? "pt-BR" : undefined) })
      .submit({ botId: "b1", threadId: "t1", person: boss.key, owner: null, plan: { reason: "Pedido", org: [{ op: "add_person", group: "Sul", person: gina.email }] } });
    expect(card().title).toBe("Mudar os grupos?");
    expect(card().subtitle).toContain("Motivo: Pedido");
    expect(card().subtitle).toContain(`(${gina.email}) em "Sul" como membro.`);
  });

  it("say why a confirmation could not apply in that language too", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    host.createUnit(boss.key, { name: "Sul" });
    const told = createOrgSetupRequests({ org: host, language: () => "pt-BR",
      store: { messagesFor: () => messages, appendMessage: (_t: string, message: Omit<Message, "id" | "at">) => { messages.push({ ...message, id: "m", at: 1 } as Message); return messages.at(-1)!; }, patchMessage: (_t: string, _id: string, patch: Partial<Message>) => { Object.assign(messages.at(-1)!, patch); } } as unknown as Pick<Store, "messagesFor" | "appendMessage" | "patchMessage"> });
    const asked = told.submit({ botId: "b1", threadId: "t1", person: boss.key, owner: null, plan: { reason: "Pedido", org: [{ op: "add_person", group: "Sul", person: gina.email }] } });
    identity.db.prepare("UPDATE org_units SET archived_at = 1").run();
    told.respond({ threadId: "t1", requestId: asked.requestId, behavior: "allow", person: boss.key });
    expect(card().held).toBe("Não há um grupo assim.");
  });
});

describe("what applies at once", () => {
  it("creates and renames, leaving a receipt the person can undo", () => {
    const boss = person("admin@x.test", "admin");
    const done = submit(boss, [{ op: "create_group", name: "Sul" }, { op: "create_group", name: "Financeiro", parent: "Sul" }]);
    expect(done).toMatchObject({ applied: true, state: "applied" });
    expect(names()).toEqual(["Sul", "Financeiro"]);
    expect(card()).toMatchObject({ answered: "allow", autoApplied: true, options: [] });
    expect(requests.undo({ threadId: "t1", requestId: card().requestId!, person: boss.key })).toMatchObject({ state: "undone" });
    expect(names()).toEqual([]);
  });

  it("will not undo after the structure moved on, nor for someone else", () => {
    const boss = person("admin@x.test", "admin"), other = person("other@x.test", "admin");
    submit(boss, [{ op: "create_group", name: "Sul" }]);
    const requestId = card().requestId!;
    expect(requests.undo({ threadId: "t1", requestId, person: other.key })).toMatchObject({ state: "invalid", status: 403 });
    host.createUnit(boss.key, { name: "Norte" });
    expect(requests.undo({ threadId: "t1", requestId, person: boss.key })).toMatchObject({ state: "invalid", stale: true });
  });

  it("changes nothing when one operation of the plan is refused", () => {
    const boss = person("admin@x.test", "admin");
    expect(() => submit(boss, [{ op: "create_group", name: "Sul" }, { op: "archive_group", group: "Nada" }])).toThrow(/no such group/);
    expect(names()).toEqual([]);
    expect(messages).toEqual([]);
  });
});

describe("what waits for a yes", () => {
  it("asks before giving a person access, and applies what was shown only for who asked", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), other = person("other@x.test", "admin");
    host.createUnit(boss.key, { name: "Sul" });
    const asked = submit(boss, [{ op: "add_person", group: "Sul", person: gina.email, role: "responsible" }]);
    expect(asked).toMatchObject({ applied: false, state: "pending" });
    const requestId = card().requestId!;
    expect(card().subtitle).toContain("gina@x.test");
    expect(host.view(boss.key).units[0]!.people).toEqual([]);
    expect(requests.respond({ threadId: "t1", requestId, behavior: "allow", person: other.key })).toMatchObject({ status: 403 });
    expect(requests.respond({ threadId: "t1", requestId, behavior: "allow", person: boss.key })).toMatchObject({ status: 200, body: { outcome: "allowed-once" } });
    expect(host.view(boss.key).units[0]!.people).toMatchObject([{ id: gina.id, role: "responsible" }]);
    expect(card().answered).toBe("allow");
    expect(requests.respond({ threadId: "t1", requestId, behavior: "allow", person: boss.key })).toMatchObject({ status: 200, body: { alreadySettled: true } });
  });

  it("asks before archiving and before raising the level, keeps a no as no, and checks again at the yes", () => {
    const boss = person("admin@x.test", "admin");
    const unit = host.createUnit(boss.key, { name: "Sul", defaultLevel: "view" }).id;
    expect(submit(boss, [{ op: "change_group", group: unit, level: "chat" }])).toMatchObject({ state: "pending" });
    expect(submit(boss, [{ op: "archive_group", group: unit }])).toMatchObject({ state: "pending" });
    expect(requests.respond({ threadId: "t1", requestId: card().requestId!, behavior: "deny", person: boss.key })).toMatchObject({ body: { outcome: "rejected" } });
    expect(names()).toEqual(["Sul"]);
    submit(boss, [{ op: "archive_group", group: unit }]);
    host.createUnit(boss.key, { name: "Dentro", parentId: unit });
    expect(requests.respond({ threadId: "t1", requestId: card().requestId!, behavior: "allow", person: boss.key })).toMatchObject({ status: 200, body: { outcome: "rejected" } });
    expect(names()).toEqual(["Sul", "Dentro"]);
    expect(card().expired).toBe(true);
  });

  it("answers null for a card that is not its own", () => {
    expect(requests.respond({ threadId: "t1", requestId: "zz", behavior: "allow", person: "p_x" })).toBeNull();
  });
});

describe("authority", () => {
  it("refuses what the person cannot do, and what the bot's owner cannot do", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test"), caio = person("caio@x.test");
    const south = host.createUnit(boss.key, { name: "Sul" }).id;
    host.createUnit(boss.key, { name: "Norte" });
    host.setPerson(boss.key, south, gina.id, "responsible");
    expect(() => submit(gina, [{ op: "create_group", name: "X" }])).toThrow(/do not manage/);
    expect(() => submit(gina, [{ op: "add_person", group: "Norte", person: ana.email }])).toThrow(/do not manage/);
    expect(submit(gina, [{ op: "add_person", group: "Sul", person: ana.email }])).toMatchObject({ state: "pending" });
    expect(() => submit(boss, [{ op: "create_group", name: "Y" }], caio.key)).toThrow(/do not manage/);
  });
});
