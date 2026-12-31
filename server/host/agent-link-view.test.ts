import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { linkRecord } from "../agent-links/fixtures.ts";
import { agentLinkStore } from "../identity/agent-links.ts";
import { openIdentityDb } from "../identity/db.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createAgentLinkViewHost, type AgentLinkViewHostDeps } from "./agent-link-view.ts";

let dir: string;
let db: DatabaseSync;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-link-view-"));
  db = openIdentityDb(dir);
  for (const id of ["ana", "bruno", "adm"]) {
    db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', 'member', 'active', 0, 0)").run(id, `${id}@example.test`);
  }
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const everyone = ["ana", "bruno", "adm"].map((id) => ({ id, key: personKeyOf(id), email: `${id}@example.test`, name: id, state: "active" as never }));
const signedIn = (id: string) => ({ kind: "session", session: { id: `s-${id}`, email: `${id}@example.test`, userId: id, identityPerson: true } }) as unknown as RequestAuth;

/** Bruno's agent, with the conversations a link of the administration opened on it: who each was opened for, and when. */
function listedFor(viewer: string, opened: [threadId: string, person: string, createdAt: number][]) {
  const store = agentLinkStore(db);
  store.insert(linkRecord({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm", grantedAt: 1, adminBy: "adm", adminAt: 1 }));
  const bots = ["ana", "bruno"].map((id) => ({ id: `${id}-bot`, name: `${id}-bot`, defaultBot: { person: `${id}@example.test` } }));
  const host = createAgentLinkViewHost({
    store, announce: () => {}, messages: () => [], events: () => [], apiOn: () => false, outsiders: () => [], sees: () => true, orgView: () => ({ units: [] }),
    people: {
      everyone: () => everyone, byId: (id) => everyone.find((one) => one.id === id) ?? null, byKey: (key) => everyone.find((one) => one.key === key) ?? null,
      keyOfEmail: (email) => everyone.find((one) => one.email === email)?.key ?? null, canManageBots: (key) => key === personKeyOf("adm"),
    },
    bots: () => bots as never,
    tasks: (botId) => (botId === "bruno-bot" ? opened.map(([threadId, , createdAt]) => ({ threadId, createdAt, openedBy: { kind: "link", linkId: "l1" } as never })) : []),
    openedFor: (threadId) => { const person = opened.find(([id]) => id === threadId)?.[1]; return person && personKeyOf(person); },
    lastAt: (threadId) => opened.find(([id]) => id === threadId)?.[2],
  } satisfies AgentLinkViewHostDeps);
  return host.listed(signedIn(viewer));
}

describe("the conversation a link of the administration is listed with", () => {
  it("is the current reader's, however much later a former reader's was used", async () => {
    const [link] = (await listedFor("bruno", [["t-mine", "bruno", 10], ["t-former", "ana", 99]]))!;
    expect(link).toMatchObject({ conversation: { botId: "bruno-bot", threadId: "t-mine" }, lastUsedAt: 10 });
  });

  it("is none, with no date of use, while nothing was opened for the current reader", async () => {
    const [link] = (await listedFor("bruno", [["t-former", "ana", 99]]))!;
    expect(link).not.toHaveProperty("conversation");
    expect(link).not.toHaveProperty("lastUsedAt");
  });
});
