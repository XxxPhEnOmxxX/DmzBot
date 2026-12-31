import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { linkRecord } from "../agent-links/fixtures.ts";
import { agentLinkStore } from "../identity/agent-links.ts";
import { openIdentityDb } from "../identity/db.ts";
import { createAgentLinkToolHost, type AgentLinkToolHostDeps } from "./agent-link-tool.ts";

let dir: string;
let db: DatabaseSync;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-link-tool-host-"));
  db = openIdentityDb(dir);
  for (const id of ["ana", "bruno", "adm"]) {
    db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', 'member', 'active', 0, 0)").run(id, `${id}@example.test`);
  }
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const everyone = [["ana", "Ana"], ["bruno", "Bruno"], ["adm", "Carla"]].map(([id, name]) => ({ id: id!, key: `p_${id!.padEnd(22, "x")}`, email: `${id}@example.test`, name: name!, state: "active" as never }));

describe("what each side of a link of the administration is told", () => {
  it("names the recipient's own bot, in the person's inbox", () => {
    const delivered: [string, string][] = [];
    const host = createAgentLinkToolHost({
      store: agentLinkStore(db), manages: undefined, org: undefined, appendMessage: () => {}, language: () => "en",
      people: {
        active: () => everyone, byId: (id: string) => everyone.find((one) => one.id === id) ?? null, byKey: (key: string) => everyone.find((one) => one.key === key) ?? null,
        keyOfEmail: (email: string) => everyone.find((one) => one.email === email)?.key ?? null, canManageBots: () => false, permissionsOf: () => new Set(["people.manage"]),
      } as never,
      bots: () => [["ana", "Aninha"], ["bruno", "Bru"]].map(([id, name]) => ({ id: `${id}-bot`, name, defaultBot: { person: `${id}@example.test` } })) as never,
      tasks: () => [], deliver: (person, news) => void delivered.push([person, news.text]),
    } satisfies Partial<AgentLinkToolHostDeps> as unknown as AgentLinkToolHostDeps);
    host.announce("adm", linkRecord({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" }), "added");
    expect(delivered).toEqual([
      [everyone[1]!.key, "Carla linked Ana to your bot Bru through the administration (questions). To ask for it to be removed, tell your bot."],
      [everyone[0]!.key, "Carla linked your bot Aninha to Bruno through the administration (questions). To ask for it to be removed, tell your bot."],
    ]);
  });

  it("leaves unnamed whom the recipient does not find on the map, with a capital where it opens a sentence", () => {
    const delivered: [string, string][] = [];
    const host = createAgentLinkToolHost({
      store: agentLinkStore(db), appendMessage: () => {}, language: () => "en",
      manages: { managesBot: () => false, managesUnit: (key: string) => key === everyone[0]!.key },
      org: { read: () => ({ units: new Map([["finance", { id: "finance", name: "Finance", parentId: null, label: "", defaultLevel: "chat" as const, archived: false, assembling: false }]]), people: new Map(), coordinators: new Map() }) },
      people: {
        active: () => everyone, byId: (id: string) => everyone.find((one) => one.id === id) ?? null, byKey: (key: string) => everyone.find((one) => one.key === key) ?? null,
        keyOfEmail: () => null, canManageBots: () => false, permissionsOf: () => new Set(),
      } as never,
      bots: () => [], tasks: () => [], deliver: (person, news) => void delivered.push([person, news.text]),
    } satisfies Partial<AgentLinkToolHostDeps> as unknown as AgentLinkToolHostDeps);
    host.announce("adm", linkRecord({ from: { kind: "group", id: "finance", scope: "bots-coordinator" }, origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" }), "added");
    expect(delivered.filter(([person]) => person === everyone[0]!.key)).toEqual([[everyone[0]!.key, "The administration linked the group Finance to Bruno (questions). Bruno reads what the group sends. To ask for it to be removed, tell your bot."]]);
  });

  // Where the sentence already opens with the administration, it does not say the word twice.
  it("says of an unnamed administrator only that the administration linked, in every one of these notices", () => {
    const delivered: string[] = [];
    const group = (id: string, name: string) => [id, { id, name, parentId: null, label: "", defaultLevel: "chat" as const, archived: false, assembling: false }] as const;
    const host = createAgentLinkToolHost({
      store: agentLinkStore(db), appendMessage: () => {}, language: () => "en",
      manages: { managesBot: () => false, managesUnit: (key: string, unit: string) => key === (unit === "finance" ? everyone[0]!.key : everyone[1]!.key) },
      org: { read: () => ({ units: new Map([group("finance", "Finance"), group("sales", "Sales")]), people: new Map(), coordinators: new Map() }) },
      people: {
        active: () => everyone, byId: (id: string) => everyone.find((one) => one.id === id) ?? null, byKey: (key: string) => everyone.find((one) => one.key === key) ?? null,
        keyOfEmail: () => null, canManageBots: () => false, permissionsOf: () => new Set(),
      } as never,
      bots: () => [], tasks: () => [], deliver: (_person, news) => void delivered.push(news.text),
    } satisfies Partial<AgentLinkToolHostDeps> as unknown as AgentLinkToolHostDeps);
    const made = { origin: "administration" as const, madeBy: "adm", readerId: "bruno", grantedBy: "adm" };
    const end = (id: string) => ({ kind: "group" as const, id, scope: "bots-coordinator" as const });
    host.announce("adm", linkRecord(made), "added");
    host.announce("adm", linkRecord({ ...made, from: end("finance"), to: end("sales") }), "added");
    expect(delivered).toHaveLength(4);
    for (const text of delivered) {
      expect(text).toMatch(/^The administration linked /u);
      expect(text).not.toContain("through the administration");
    }
  });
});
