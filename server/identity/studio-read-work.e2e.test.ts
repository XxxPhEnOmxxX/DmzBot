// What reading the whole structure costs for each bot in a real server. view.work.test.ts counts the same over stand-ins,
// which hold in memory what the server asks the database and the disk.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer } from "../testing/identity-server.ts";

type Times = Record<string, number>;
type Work = { url: string; disk: Times; sql: Times };

const STEP = 10, READ = "/api/studio?open=";
/** How much one more closed bot, with nothing of its own, may add to one reading. */
const MOST = { disk: 12, sql: 5 };

const folder = mkdtempSync(join(tmpdir(), "dmz-studio-work-")), file = join(folder, "work.jsonl");
let server: Awaited<ReturnType<typeof startIdentityServer>>, few: Work, many: Work;

const total = (times: Times) => Object.values(times).reduce((sum, one) => sum + one, 0);
const perBot = (kind: "disk" | "sql") => (total(many[kind]) - total(few[kind])) / STEP;
/** The queries and the files that grow with the bots, the most repeated first and each bot's own told as one. */
const growing = (kind: "disk" | "sql") => {
  const more = new Map<string, number>();
  for (const [work, sign] of [[many, 1], [few, -1]] as const) {
    for (const [key, times] of Object.entries(work[kind])) {
      const told = key.replace(/^.*?dmz-identity-ratchet-\w+/, "").replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "<id>");
      more.set(told, (more.get(told) ?? 0) + sign * times);
    }
  }
  return [...more].filter(([, times]) => times > 0).toSorted(([, a], [, b]) => b - a).map(([key, times]) => `${times}x ${key.slice(0, 160)}`).join("\n");
};

beforeAll(async () => {
  server = await startIdentityServer({ DMZ_TEST_READ_WORK: file, NODE_OPTIONS: `--import=${new URL("../testing/read-work-hooks.mjs", import.meta.url).href}` });
  const owner = server.ownerCookie();
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await server.answer(method, path, owner, {}, body);
    expect(answer.status, `${method} ${path} ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
    return answer.body as any;
  };
  const unit = (await ok("POST", "/api/org/units", { name: "Vendas" })).unit.id;
  await ok("PUT", `/api/org/units/${unit}/people/${(await ok("GET", "/api/identity/me")).person.id}`, { role: "responsible" });
  let made = 0;
  const grow = async () => {
    for (let one = 0; one < STEP; one++) {
      const bot = (await ok("POST", "/api/bots", { name: `Assistente ${made++}` })).bot.id;
      await ok("PUT", `/api/bots/${bot}/unit`, { unitId: unit });
    }
  };
  const read = async (): Promise<Work> => {
    await ok("GET", READ);
    const view = await ok("GET", READ);
    expect(view.unavailable).toEqual([]);
    expect(view.nodes.filter((node: { kind: string }) => node.kind === "bot").length).toBeGreaterThanOrEqual(made);
    await ok("GET", "/api/identity/me");
    return readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Work).findLast((one) => one.url === READ)!;
  };
  await grow();
  few = await read();
  await grow();
  many = await read();
}, 240_000);

afterAll(async () => {
  await server?.stop();
  rmSync(folder, { recursive: true, force: true });
});

it("asks the database little for one more bot", () => {
  expect(total(few.sql)).toBeGreaterThan(0);
  expect(perBot("sql"), growing("sql")).toBeLessThanOrEqual(MOST.sql);
});

it("asks the structure's version no more times for one more bot", () => {
  const asked = (work: Work) => Object.entries(work.sql).filter(([key]) => key.includes("org_version")).reduce((sum, [, times]) => sum + times, 0);
  expect(asked(few)).toBeGreaterThan(0);
  expect(asked(many), growing("sql")).toBe(asked(few));
});

it("touches the disk little for one more bot", () => {
  expect(total(few.disk)).toBeGreaterThan(0);
  expect(perBot("disk"), growing("disk")).toBeLessThanOrEqual(MOST.disk);
});
