// The demands of a fixture server as its files have them, and what only days would bring (server/demands*.e2e.test.ts).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { Demand, NewDemand } from "../../shared/demands.ts";
import { openDemands } from "../demands/store.ts";
import { openRuntimeStore } from "../runtime/store.ts";
import type { IdentityServer } from "./identity-server.ts";

const DAY = 24 * 60 * 60_000;

/** Reads what the server wrote, and writes into its folder what only days would bring. */
export function demandFiles({ dumpPath }: IdentityServer) {
  const data = join(dumpPath, "..");
  const demands = () => {
    const db = new DatabaseSync(join(data, "runtime.db"), { readOnly: true });
    try { return (db.prepare("SELECT json, (SELECT thread_id FROM demand_runs WHERE demand_id = demands.id ORDER BY at DESC LIMIT 1) AS thread FROM demands ORDER BY created_at, rowid").all() as { json: string; thread: string }[]).map(({ json, thread }) => ({ ...JSON.parse(json) as Demand, thread })); } finally { db.close(); }
  };
  /** While the server is off: a demand like that one, whose person was asked `asked` times, the last one ten days ago. */
  const owe = ({ thread, ...like }: Demand & { thread: string }, asked: number, more: Partial<NewDemand> = {}): string => {
    const runtime = openRuntimeStore(join(data, "runtime.db")), at = Date.now() - 10 * DAY;
    try {
      const store = openDemands(runtime), { id: _id, version: _version, createdAt: _created, updatedAt: _updated, closedAt: _closed, ...base } = like;
      const made = store.insert({ ...base, title: "Order shirts", status: "waiting", owes: "person", reason: "question", asked, askedAt: at, nextCheckAt: at, evidence: "", ...more }, { kind: "opened", at, by: { kind: "server" } });
      store.addRun(made.id, `opened-${made.id}`, thread);
      return made.id;
    } finally { runtime.close(); }
  };
  /** So that the hour this runs at changes nothing. */
  const noQuiet = (...people: string[]) => { for (const person of people) { mkdirSync(join(data, "people", person), { recursive: true }); writeFileSync(join(data, "people", person, "preferences.json"), "{\"quiet\":\"off\"}\n"); } };
  /** While the server is off: the date of these came, and their person was last asked long ago. */
  const due = (...ids: string[]): void => {
    const db = new DatabaseSync(join(data, "runtime.db")), now = Date.now();
    try {
      for (const id of ids) {
        db.prepare("UPDATE demands SET next_check_at = ?1, json = json_set(json, '$.nextCheckAt', ?1) WHERE id = ?2 AND next_check_at IS NOT NULL").run(now, id);
        db.prepare("UPDATE demands SET json = json_set(json, '$.askedAt', ?1) WHERE id = ?2 AND json_extract(json, '$.askedAt') IS NOT NULL").run(now - 10 * DAY, id);
      }
    } finally { db.close(); }
  };
  return { demands, owe, due, noQuiet };
}
