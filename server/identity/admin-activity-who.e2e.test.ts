// What the admin activity log says of who changed what, on a server: each change put down to the person who made it even when
// two overlap, the filters a reader narrows it by, and the export.
import { request } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Entry = { at: string; type: string; who?: string; action?: string; changed?: string[]; target?: { id?: string; name?: string }; after?: unknown };
let server: IdentityServer;
let owner: string, first: string, second: string, auditor: string;
let base: string;

const read = async (query = "") => {
  // Rows are written once the change's response has gone out.
  await new Promise((resolve) => setTimeout(resolve, 150));
  const answer = await server.answer("GET", `/api/admin-activity${query}`, auditor);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return answer.body.entries as Entry[];
};
const headersOf = (cookie: string) => ({
  host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", origin: "https://dmz.example.test", "sec-fetch-site": "same-origin", cookie,
});
/** A request whose body is held back until `release()`: the server has started on it while other requests run. */
function slowRequest(method: string, path: string, body: unknown, cookie: string) {
  const text = Buffer.from(JSON.stringify(body));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const response = new Promise<number>((resolve, reject) => {
    const req = request(new URL(path, base), { method, headers: { ...headersOf(cookie), "content-type": "application/json", "content-length": String(text.length) } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", reject);
    req.write(text.subarray(0, 2));
    void gate.then(() => req.end(text.subarray(2)));
  });
  return { release, response };
}
const csv = () => new Promise<{ type: string; text: string }>((resolve, reject) => {
  const req = request(new URL("/api/admin-activity.csv?what=all", base), { headers: headersOf(auditor) }, (res) => {
    let text = "";
    res.on("data", (chunk) => (text += chunk));
    res.on("end", () => (res.statusCode === 200 ? resolve({ type: String(res.headers["content-type"]), text }) : reject(new Error(`${res.statusCode} ${text}`))));
  });
  req.on("error", reject);
  req.end();
});

beforeAll(async () => {
  server = await startIdentityServer();
  base = /dmzbot server on (http:\/\/127\.0\.0\.1:\d+)/u.exec(server.output())![1]!;
  owner = server.ownerCookie();
  first = server.cookieFor(["bots.manage", "server.manage"]);
  second = server.cookieFor(["bots.manage", "server.manage"]);
  auditor = server.cookieFor(["audit.view"]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("the admin activity log", () => {
  it("puts each concurrent change down to the person who made it", async () => {
    const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Race Finch", visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
    const bot = made.body.bot as { id: string };
    // The first person's request is slow: its body arrives only after the second has made, and finished, a change to the same thing.
    const slowBot = slowRequest("PATCH", `/api/bots/${bot.id}`, { parkDirectMessages: true }, first);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, second, {}, { composio: false })).status).toBe(200);
    slowBot.release();
    expect(await slowBot.response).toBe(200);
    const slowConfig = slowRequest("PUT", "/api/config", { decisions: { retentionDays: 30 } }, first);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect((await server.answer("PUT", "/api/config", second, {}, { decisions: { retentionDays: 365 } })).status).toBe(200);
    slowConfig.release();
    expect(await slowConfig.response).toBe(200);

    const rows = (await read("?what=all")).filter((entry) => entry.type === "admin");
    // The label of a person the fixture made: `cookieFor` names them in the order it made them.
    const [one, two] = ["Person1", "Person2"];
    const botRows = rows.filter((entry) => entry.action === "bot.update" && entry.target?.id === bot.id);
    expect(botRows.map((entry) => [entry.who, entry.changed]).sort()).toEqual([
      [one, ["parkDirectMessages"]],
      // A limit put by who manages the bot is also its floor.
      [two, ["composio", "managerLimits"]],
    ].sort());
    const configRows = rows.filter((entry) => entry.action === "config.update");
    expect(configRows.map((entry) => [entry.who, entry.changed, JSON.stringify(entry.after)]).sort()).toEqual([
      [one, ["decisions.retentionDays"], '{"decisions.retentionDays":30}'],
      [two, ["decisions.retentionDays"], '{"decisions.retentionDays":365}'],
    ].sort());
  });

  it("is narrowed by who, what and when, newest first, and exported with the same columns", async () => {
    const all = await read("?what=all");
    expect(all.length).toBeGreaterThan(0);
    const times = all.map((entry) => entry.at);
    expect([...times].sort().reverse()).toEqual(times);
    expect((await read("?what=bot")).every((entry) => entry.action?.startsWith("bot."))).toBe(true);
    expect((await read("?what=bot")).length).toBeGreaterThan(0);
    expect(await read("?who=composio-nobody")).toEqual([]);
    expect((await read("?who=person1")).length).toBeGreaterThan(0);
    expect(await read("?from=2020-01-01&to=2020-01-31")).toEqual([]);
    expect((await server.answer("GET", "/api/admin-activity?what=everything", auditor)).status).toBe(400);
    expect((await server.answer("GET", "/api/admin-activity?from=2026-02-31", auditor)).status).toBe(400);

    const exported = await csv();
    expect(exported.type).toMatch(/text\/csv/);
    expect(exported.text.split("\n")[0]).toBe("time,type,who,what,action,target,changed,before,after,bot,tool,summary,thread");
    expect(exported.text).toContain("bot.update");
  });
});
