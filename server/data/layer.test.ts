import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { type Audience, BOT_MANAGERS_KEY, memberAudience, roomAudience, TEAM_AUDIENCE } from "../audience.ts";
import { createDataEngine } from "./engine.ts";
import { createDataLayer } from "./layer.ts";
import { DATA_RESULTS_SCHEMA } from "../../shared/data-surface.ts";

const PERSON_A = `p_${"a".repeat(22)}`, PERSON_B = `p_${"b".repeat(22)}`, NOBODY = `p_${"n".repeat(22)}`;
const threads: Record<string, Audience> = {
  "a-1": memberAudience(PERSON_A), "a-2": memberAudience(PERSON_A), "b-1": memberAudience(PERSON_B), room: roomAudience("g_1"),
  lost: memberAudience(BOT_MANAGERS_KEY), nobody: memberAudience(NOBODY), team: TEAM_AUDIENCE, "s-1": "subject:s-1",
};
const layers = createDataLayer({ audienceOf: (threadId) => threads[threadId]!, nobody: NOBODY });

describe("a conversation's data layer", () => {
  it.each([
    ["a person's", "a-1", `bot--member-${PERSON_A}`, "member"],
    ["a room's", "room", "bot--room-g_1", "room:g_1"],
    ["one whose person was lost", "lost", `bot--member-${BOT_MANAGERS_KEY}`, "managers"],
    ["a subject's", "s-1", "bot--subject-s-1", "subject:s-1"],
    ["nobody's", "nobody", `bot--member-${NOBODY}`, "none"],
  ])("is %s", (_name, threadId, id, scope) => {
    expect(layers.of("bot", threadId)).toEqual({ id, audience: threads[threadId], scope });
  });

  it("is one for a person's conversations with a bot, and another for each person and bot", () => {
    expect(layers.of("bot", "a-2")).toEqual(layers.of("bot", "a-1"));
    expect(layers.of("bot", "b-1").id).not.toBe(layers.of("bot", "a-1").id);
    expect(layers.of("other", "a-1").id).not.toBe(layers.of("bot", "a-1").id);
  });

  it("is nobody's, never the bot's own folder, for an audience everyone would share", () => {
    expect(layers.of("bot", "team")).toEqual(layers.of("bot", "nobody"));
  });

  it("names no person in its scope", () => {
    for (const threadId of Object.keys(threads)) expect(layers.of("bot", threadId).scope).not.toContain("p_");
  });
});

describe("a layer's DuckDB instance", () => {
  const root = mkdtempSync(join(tmpdir(), "dmz-data-layer-"));
  const engine = createDataEngine({ botFolder: (id) => join(root, "bots", id), dataDir: join(root, "data") });
  afterAll(async () => { await engine.closeAll(); await rm(root, { recursive: true, force: true }); });

  it("is not opened, nor its file made, to list the tables of a layer that has none", async () => {
    const empty = await engine.forBot(layers.of("fresh", "a-1").id);
    expect(await empty.listTables()).toEqual([]);
    expect(existsSync(join(root, "bots", layers.of("fresh", "a-1").id))).toBe(false);
    await empty.run("CREATE TABLE t AS SELECT 1 AS v", { connection: "bot" });
    expect((await empty.listTables()).map((table) => table.name)).toEqual(["t"]);
  });

  it("is its own, locked before any statement: no server file, no other layer, no setting changed", async () => {
    const secret = join(root, "server.json");
    writeFileSync(secret, '{"v":"server-secret"}');
    const [a, b, room] = await Promise.all(["a-1", "b-1", "room"].map((threadId) => engine.forBot(layers.of("bot", threadId).id)));
    await a!.run("CREATE TABLE sheet AS SELECT 'of-person-a' AS v", { connection: "bot" });
    const file = join(root, "bots", layers.of("bot", "a-1").id, "data.duckdb");
    expect(existsSync(file)).toBe(true);
    expect(existsSync(join(root, "bots", "bot"))).toBe(false);
    for (const other of [b!, room!]) {
      expect(await other.listTables()).toEqual([]);
      for (const connection of ["bot", "panel", "page"] as const) {
        for (const sql of ["SELECT * FROM sheet", `SELECT * FROM read_text('${secret}')`, `SELECT * FROM '${file}'`, `ATTACH '${file}' AS spy`, "SET enable_external_access = true", "RESET allowed_directories", "LOAD sqlite"]) {
          await expect(other.run(sql, { connection }), `${connection}: ${sql}`).rejects.toThrow();
        }
      }
      expect((await other.run(`SELECT current_setting('lock_configuration'), current_setting('enable_external_access') FROM (SELECT 1) LEFT JOIN information_schema.schemata ON schema_name = '${DATA_RESULTS_SCHEMA}' LIMIT 1`, { connection: "page" })).rows).toEqual([[true, false]]);
    }
  }, 60_000);
});
