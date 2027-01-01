// A group's work with the server killed at each write on its way, on the simulated service, which alone kills the server at a write (die.json).
// A real server with a fake engine; what they share is in testing/messenger-triggers-groups.ts (2026-12-27-99).
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";

import { groupStage, LEAK, quiet, RESIDENT, simulatedService, WAIT } from "./testing/messenger-triggers-groups.ts";

describe.each([{ service: "the simulated service", start: simulatedService }])("the examples of a group, on $service", ({ start }) => {
  const stage = groupStage(start);

  // The simulated service alone kills the server at a write (die.json).
  it("works once for each thing said, with the server killed at each write on the way of a group's work", async () => {
    const { server, service, group, tail, file } = stage;
    const building = await group("follows", "act");
    await building.on({ kind: "word", name: "Leaks", groups: [building.group], words: [LEAK], perPerson: 20, instructions: "zzqueda: register the occurrence." }, ["write"]);
    await stage.known(building);

    const read = <T,>(name: string, work: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(join(stage.dataDir, name), { readOnly: true }); try { return work(db); } finally { db.close(); } };
    const told = (word: string) => read("messages.db", (db) => Number(db.prepare("SELECT count(*) AS n FROM messages WHERE role = 'user' AND instr(text, ?)").get(word)!.n));
    const ends = () => read("work-lines.db", (db) => db.prepare("SELECT outcome FROM sessions WHERE line IN (SELECT id FROM lines WHERE source LIKE 'messenger-trigger:%')").all().map((row) => row.outcome));
    const waiting = () => read("messengers.db", (db) => Number(db.prepare("SELECT count(*) AS n FROM trigger_events WHERE batch IS NOT NULL OR sealed IS NOT NULL").get()!.n));
    // What is said is joined for a minute before the work.
    const long = { ...WAIT, timeout: WAIT.timeout + 60_000 };
    const points = [
      { step: "with what wakes it half written", write: "INSERT INTO trigger_events", when: "after" },
      { step: "with its run in the queue and not noted", write: "UPDATE trigger_events SET run", when: "before" },
      { step: "with its run noted", write: "UPDATE trigger_events SET run", when: "after" },
      { step: "as its work reads what it is about", write: "SET sealed = NULL WHERE batch", when: "before" },
      { step: "with its work over and not noted", write: "SET sealed = NULL, batch = NULL, run = NULL WHERE batch IN", when: "before" },
      { step: "with its work just noted as over", write: "SET sealed = NULL, batch = NULL, run = NULL WHERE batch IN", when: "after" },
    ];
    for (const [at, { step, write, when }] of points.entries()) {
      const word = `zzponto${at}x${write.length}`, done = Array.from({ length: at + 1 }, () => "done");
      writeFileSync(file("die.json"), JSON.stringify({ write, when }));
      service.says(building.id, RESIDENT, `${LEAK} ${word}`);
      await vi.waitFor(async () => { await expect(server.call("GET", "/api/health"), step).rejects.toThrow(); }, long);
      rmSync(file("die.json"));
      await server.restart();
      const once = () => { expect([told(word), ends(), waiting()], `${step}\n${tail()}`).toEqual([1, done, 0]); };
      await vi.waitFor(once, long);
      // Nor does another start, with the service saying it all again, make another work of it.
      await server.restart();
      await quiet();
      await vi.waitFor(once, WAIT);
    }
  }, 1_800_000);
});
