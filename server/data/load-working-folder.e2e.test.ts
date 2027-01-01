import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../../scripts/control-dmz.ts";
import type { DataPage, DataSheet } from "../../shared/data-surface.ts";
import { fixtureFetch } from "../testing/fixture-fetch.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const key = "data-working-folder-fixture";
let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

async function api<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const response = await fixtureFetch(fixture.info.url + path, {
    method, headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
  }, fixture.auth!);
  const result = await response.json();
  expect(response.ok, JSON.stringify(result)).toBe(true);
  return result as T;
}

beforeAll(async () => {
  fixture = await launchVerificationServer({ DMZ_TEST_INTERNAL_CAPABILITY_KEY: key });
  expect(await runControlDmz(["doctor"], { env: fixture.auth!.env })).toMatchObject({ ok: true });
}, 60_000);

afterAll(async () => { await fixture?.close(); });

async function task(botId: string, title: string, amount: number) {
  const cwd = join(fixture.info.dataDir, "projects", title);
  mkdirSync(join(cwd, "incoming"), { recursive: true });
  writeFileSync(join(cwd, "report.csv"), `item,amount\n${title},${amount}\n`);
  writeFileSync(join(cwd, "incoming", "report.csv"), `item,amount\n${title},${amount}\n`);
  const { task } = await api<{ task: { threadId: string } }>("POST", `/api/bots/${botId}/tasks`, { title, cwd });
  const { token } = await api<{ token: string }>("POST", "/api/testing/internal-capability", {
    botId, threadId: task.threadId, kind: "data",
  }, { "x-dmzbot-test-capability": key });
  return {
    cwd, threadId: task.threadId,
    load: async (source: string, name: string) => {
      const { result } = await api<{ result: { isError?: boolean; content: unknown; structuredContent: unknown } }>("POST", "/api/internal/data/mcp", {
        method: "tools/call", params: { name: "data_load", arguments: { source, name } },
      }, { authorization: `Bearer ${token}` });
      return result;
    },
  };
}

it.each(["report.csv", "./incoming", "incoming/*.csv"])("loads %s from the calling conversation's working folder", async (source) => {
  const { bot } = await api<{ bot: { id: string } }>("POST", "/api/bots", withOnly({ name: `Data ${source}` }, "data"));
  const first = await task(bot.id, `north-${bot.id}`, 5);
  const second = await task(bot.id, `south-${bot.id}`, 9);
  for (const [caller, table, amount] of [[first, "north", 5], [second, "south", 9]] as const) {
    const loaded = await caller.load(source, table);
    expect(loaded.isError, JSON.stringify(loaded)).not.toBe(true);
    const page = await api<DataPage>("POST", `/api/bots/${bot.id}/data/page?thread=${caller.threadId}`, { table, offset: 0, limit: 10 });
    expect(page.rows.map((row) => Number(row[1]))).toEqual([amount]);
    const { sheet } = await api<{ sheet: DataSheet }>("GET", `/api/bots/${bot.id}/data?thread=${caller.threadId}`);
    expect(sheet.sources.find((entry) => entry.name === table)?.source).toBe(join(caller.cwd, source));
  }
});

it("refuses an absolute source outside the calling conversation's folder", async () => {
  const { bot } = await api<{ bot: { id: string } }>("POST", "/api/bots", withOnly({ name: "Absolute Data source" }, "data"));
  const caller = await task(bot.id, `caller-${bot.id}`, 1);
  const outside = join(fixture.info.dataDir, "absolute-report.csv");
  writeFileSync(outside, "item,amount\nabsolute,42\n");
  const loaded = await caller.load(outside, "absolute_report");
  expect(loaded).toMatchObject({ isError: true, structuredContent: { code: "source_not_found" } });
  const { tables } = await api<{ tables: unknown[] }>("GET", `/api/bots/${bot.id}/data?thread=${caller.threadId}`);
  expect(tables).toEqual([]);
});
