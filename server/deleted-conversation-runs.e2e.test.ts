// A deleted conversation leaves nothing of itself in the record of what ran: runtime.db keeps neither its words nor its id,
// in any table, nor in the bytes of the file and its journal; nor does messages.db, once its search let the words go.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const SECRET = "heliotrope-4417";

/** Where `text` still is: each table and column, and each file whose bytes have it. */
function whereIs(dataDir: string, name: string, text: string): string[] {
  const db = new DatabaseSync(join(dataDir, name), { readOnly: true });
  try {
    const tables = (db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all() as { name: string }[]).map((table) => table.name);
    const rows = tables.flatMap((table) => (db.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[])
      .flatMap((row) => Object.entries(row).filter(([, value]) => String(value).includes(text)).map(([column]) => `${table}.${column}`)));
    const bytes = ["", "-wal"].filter((end) => { try { return readFileSync(join(dataDir, `${name}${end}`)).includes(text); } catch { return false; } });
    return [...new Set([...rows, ...bytes.map((end) => `${name}${end} (bytes)`)])].sort();
  } finally { db.close(); }
}

it("leaves nothing of a deleted conversation in runtime.db, and tells the bot whose work it stopped", async () => {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  const dataDir = session.info.dataDir, gate = join(dataDir, "work-ready");
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const api = async (path: string, body?: unknown, method = "POST") => {
    const answer = await session.api!(body === undefined ? "GET" : method, path, body);
    if (answer.status >= 300) throw new Error(`${method} ${path}: ${answer.status} ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  const bot = async (id: string) => (await api("/api/bots")).bots.find((one: any) => one.id === id);
  const left = (text: string) => whereIs(dataDir, "runtime.db", text);
  const rowsOf = (text: string) => left(text).filter((place) => !place.endsWith("(bytes)"));
  const words = (threadId: string) => {
    const db = new DatabaseSync(join(dataDir, "messages.db"), { readOnly: true });
    try { return (db.prepare("SELECT json FROM messages WHERE thread_id = ? ORDER BY rowid").all(threadId) as { json: string }[]).map((row) => row.json); } finally { db.close(); }
  };
  try {
    const chief = (await api("/api/bots", withOnly({ name: "Clive", section: "Leadership" }, "teamwork"))).bot;
    const lead = (await api("/api/bots", withOnly({ name: "Engineering lead", section: "Engineering" }, "teamwork"))).bot;
    const plan = (reply: "resume" | "none") => writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({
      [chief.id]: { steps: [{ arguments: { bot_ids: [lead.id], message: `Check the ${SECRET} order.`, thread: "new", reply } }], reply: `Asked about ${SECRET}` },
      [lead.id]: { gateFile: gate, reply: `The ${SECRET} order is fine` },
    }));
    const opened = async (threadId: string) => {
      let found: any;
      await expect.poll(async () => (found = (await bot(lead.id)).tasks.find((task: any) => task.openedBy?.threadId === threadId))?.busy, { timeout: 30_000 }).toBe(true);
      return found.threadId as string;
    };
    const ask = async () => {
      const threadId = (await api(`/api/bots/${chief.id}/tasks`, { title: "Orders" })).task.threadId as string;
      await cli("send", "--bot", chief.id, "--task", threadId, "--text", `Where is the ${SECRET} order?`);
      const work = await opened(threadId);
      await expect.poll(async () => (await bot(chief.id)).tasks.find((task: any) => task.threadId === threadId)?.busy ?? false, { timeout: 30_000 }).toBe(false);
      return { threadId, work };
    };
    const remove = async (threadId: string) => (await session.api!("DELETE", `/api/bots/${chief.id}/tasks/${threadId}`)).status;

    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [chief.id]: { gateFile: join(dataDir, "own-ready"), reply: "Done" } }));
    const busy = (await api(`/api/bots/${chief.id}/tasks`, { title: "Busy" })).task.threadId as string;
    await cli("send", "--bot", chief.id, "--task", busy, "--text", "Take your qzxamaranth time");
    await expect.poll(async () => (await bot(chief.id)).tasks.find((task: any) => task.threadId === busy)?.busy, { timeout: 30_000 }).toBe(true);
    expect(await remove(busy), "a turn of its own still runs").toBe(409);
    expect(rowsOf(busy)).toContain("assignments.assignee_thread_id");
    writeFileSync(join(dataDir, "own-ready"), "");
    await expect.poll(async () => (await bot(chief.id)).tasks.find((task: any) => task.threadId === busy)?.busy ?? false, { timeout: 30_000 }).toBe(false);

    expect(whereIs(dataDir, "messages.db", "amaranth")).toContain("messages.json");
    expect(await remove(busy)).toBe(200);
    await expect.poll(() => whereIs(dataDir, "messages.db", "amaranth"), { timeout: 20_000 }).toEqual([]);
    expect([...whereIs(dataDir, "messages.db", busy), ...whereIs(dataDir, "runtime.db", "amaranth")]).toEqual([]);

    plan("resume");
    const waited = await ask();
    expect(left(SECRET)).toContain("assignments.json");
    expect(await remove(waited.threadId)).toBe(200);
    await expect.poll(async () => (await bot(lead.id)).tasks.find((task: any) => task.threadId === waited.work)?.busy ?? false, { timeout: 30_000 }).toBe(false);
    expect(left(waited.threadId)).toEqual([]);
    expect(rowsOf(SECRET)).toEqual([]);
    const said = words(waited.work).filter((json) => json.includes("notice: "));
    expect(said.map((json) => (JSON.parse(json) as { tool: { name: string } }).tool.name)).toEqual(["notice: Stopped: the conversation this request came from was deleted."]);

    plan("none");
    const onward = await ask();
    expect(await remove(onward.threadId)).toBe(200);
    expect((await bot(lead.id)).tasks.find((task: any) => task.threadId === onward.work)?.busy, "what expects no answer goes on").toBe(true);
    expect(left(onward.threadId)).toEqual([]);
    expect(rowsOf(SECRET), "what was asked of the other bot, until it ends").toEqual(["assignments.json"]);
    writeFileSync(gate, "finish");
    await expect.poll(async () => (await bot(lead.id)).tasks.find((task: any) => task.threadId === onward.work)?.busy ?? false, { timeout: 30_000 }).toBe(false);
    await expect.poll(() => rowsOf(SECRET), { timeout: 10_000 }).toEqual([]);
    expect(words(onward.work).some((json) => json.includes("notice: ")), "nothing was stopped there").toBe(false);

    writeFileSync(gate, ""); rmSync(gate);
    plan("resume");
    const last = await ask();
    expect((await session.api!("DELETE", `/api/bots/${chief.id}`)).status).toBeLessThan(300);
    await expect.poll(async () => (await bot(lead.id)).tasks.find((task: any) => task.threadId === last.work)?.busy ?? false, { timeout: 30_000 }).toBe(false);
    expect([...left(last.threadId), ...rowsOf(SECRET)]).toEqual([]);
    expect(words(last.work).filter((json) => json.includes("notice: Stopped: the conversation"))).toHaveLength(1);
    await expect.poll(() => left(SECRET), { timeout: 10_000 }).toEqual([]);
  } finally {
    writeFileSync(gate, "finish");
    await session.close();
  }
}, 120_000);
