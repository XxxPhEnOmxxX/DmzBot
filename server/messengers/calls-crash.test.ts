// The server killed at each step of a call: the service hears 200 only for what is on disk, so what it was not told is taken
// it says again, and between the two nothing is lost and nothing reaches the bot twice.
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import type { DiesAt } from "./testing/calls-crash.ts";
import { signed } from "./testing/fake-whatsapp-official.ts";

const SERVER = join(import.meta.dirname, "testing/calls-crash.ts");
const clean: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const undo of clean.splice(0).reverse()) await undo(); });

const NUMBER = "106540352242922", CHANNEL = randomUUID();
const orders = { token: `EAA${randomBytes(20).toString("hex")}`, appSecret: randomBytes(16).toString("hex"), number: NUMBER, account: "102290129340398", channel: CHANNEL };

async function server(dir: string, dies: DiesAt) {
  const child = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR } });
  let said = "", errors = "";
  child.stdout.on("data", (part) => { said += part; });
  child.stderr.on("data", (part) => { errors += part; });
  const over = new Promise<string>((done) => { child.once("exit", (code, signal) => done(signal ?? `code ${code}: ${errors}`)); });
  const kill = async () => { child.kill("SIGKILL"); await over; };
  clean.push(kill);
  child.stdin.end(JSON.stringify({ dir, dies, ...orders }));
  await vi.waitFor(() => { if (!said.includes("\n")) throw new Error(`It did not start: ${errors}`); }, { timeout: 60_000, interval: 10 });
  const post = async (body: string) => (await fetch(`${said.trim()}/hooks/mg_${CHANNEL}`, { method: "POST", headers: { "x-hub-signature-256": signed(orders.appSecret, Buffer.from(body)) }, body })).status;
  return { over, kill, post };
}

it.each<[string, DiesAt]>([
  ["once the call is here, and before anything of it is stored", "body"],
  ["halfway through what it brought", "half"],
  ["once all of it is stored, and before the answer", "stored"],
])("%s, loses nothing and repeats nothing", async (_name, dies) => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-calls-crash-")), delivered = join(dir, "delivered.txt");
  clean.push(() => rmSync(dir, { recursive: true, force: true }));
  const timestamp = String(Math.floor(Date.now() / 1000)), messages = ["one", "two", "three"].map((text) => ({ id: `wamid.${text}`, from_user_id: "BR.1", timestamp, type: "text", text: { body: text } }));
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: NUMBER }, contacts: [{ user_id: "BR.1", profile: { name: "Lia" } }], messages } }] }] });

  const dying = await server(dir, dies);
  await expect(dying.post(body), "nothing was confirmed").rejects.toThrow();
  expect(await dying.over).toBe("SIGKILL");

  const back = await server(dir, null);
  expect(await back.post(body)).toBe(200);
  expect(await back.post(body), "said once more").toBe(200);
  const texts = () => (existsSync(delivered) ? readFileSync(delivered, "utf8").trim().split("\n").flatMap((line) => line.split(" ").slice(1)) : []);
  await vi.waitFor(() => expect(texts()).toHaveLength(3), { timeout: 20_000, interval: 20 });
  await new Promise((done) => setTimeout(done, 300));
  expect(texts()).toEqual(["one", "two", "three"]);
}, 150_000);
