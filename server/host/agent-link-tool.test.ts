import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { linkRecord } from "../agent-links/fixtures.ts";
import "../server-line-packs.ts";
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
      store: agentLinkStore(db), manages: undefined, org: undefined, appendMessage: () => {}, language: () => "pt-br",
      people: {
        active: () => everyone, byId: (id: string) => everyone.find((one) => one.id === id) ?? null, byKey: (key: string) => everyone.find((one) => one.key === key) ?? null,
        keyOfEmail: (email: string) => everyone.find((one) => one.email === email)?.key ?? null, canManageBots: () => false,
      } as never,
      bots: () => [["ana", "Aninha"], ["bruno", "Bru"]].map(([id, name]) => ({ id: `${id}-bot`, name, defaultBot: { person: `${id}@example.test` } })) as never,
      tasks: () => [], deliver: (person, news) => void delivered.push([person, news.text]),
    } satisfies Partial<AgentLinkToolHostDeps> as unknown as AgentLinkToolHostDeps);
    host.announce("adm", linkRecord({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" }), "added");
    expect(delivered).toEqual([
      [everyone[1]!.key, "Carla ligou Ana ao seu bot Bru pela administração (perguntas). Para pedir a retirada, diga ao seu bot."],
      [everyone[0]!.key, "Carla ligou o seu bot Aninha a Bruno pela administração (perguntas). Para pedir a retirada, diga ao seu bot."],
    ]);
  });
});
