// A server small enough to be killed over and over: the real receiver, door, connection, supervisor, database and way in of
// the core, called by the test that started it. It dies at the step the test names, and writes down what reached the bot.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { listenWebhookIngress } from "../../webhook-ingress.ts";
import { WebhookManager } from "../../webhooks.ts";
import { createBlocks } from "../blocks.ts";
import { createCalls } from "../calls.ts";
import { openMessengers } from "../db.ts";
import type { MessengerDriver } from "../driver.ts";
import { createWhatsAppOfficial } from "../drivers/whatsapp-official.ts";
import { createIntake } from "../intake.ts";
import { createVault } from "../secrets.ts";
import { createSupervisor } from "../supervisor.ts";
import { createFakeWhatsAppOfficial } from "./fake-whatsapp-official.ts";

/** Once the body is here and proven; halfway through what it brought; once all of it is stored. */
export type DiesAt = "body" | "half" | "stored" | null;
interface Orders { dir: string; token: string; appSecret: string; number: string; account: string; channel: string; dies: DiesAt }

const { dir, token, appSecret, number, account, channel: id, dies }: Orders = JSON.parse(readFileSync(0, "utf8"));
const delivered = join(dir, "delivered.txt"), die = () => { process.kill(process.pid, "SIGKILL"); for (;;) { /* the signal is on its way */ } };

const fake = createFakeWhatsAppOfficial({ token, appSecret }), store = openMessengers(dir), vault = createVault(store);
fake.account(account);
fake.number(number, { account });
for (const [name, value] of Object.entries({ token, appSecret })) vault.secretsOf(id).write(name, Buffer.from(value));

const real = createWhatsAppOfficial({ fetch: fake.fetch });
const driver: MessengerDriver = {
  ...real,
  async open(context) {
    const connection = await real.open(context);
    return {
      ...connection,
      async called(body) {
        if (dies === "body") die();
        await connection.called!(body);
        if (dies === "stored") die();
      },
    };
  },
};
const channel = { id, kind: driver.kind, settings: { phoneNumberId: number, accountId: account }, on: true };
const intake = createIntake({
  store, blocks: createBlocks(store, () => "org/crash"), service: () => ({ space: "crash" }), personOf: () => null, attends: () => ({ bot: "orders", link: "l1", by: "default", as: "contact" }),
  brought: () => null, waitsForYes: () => false, askAgain: () => null, notice: () => {}, ended: async () => {}, log: () => {},
  // Killed before it noted that this was delivered, the core delivers it again by the same key, and who takes it lets it go
  // (host/messenger-person.ts).
  async deliver({ messages }) {
    for (const { key, text } of messages) {
      const line = `${key} ${text}`;
      if (!existsSync(delivered) || !readFileSync(delivered, "utf8").split("\n").includes(line)) appendFileSync(delivered, `${line}\n`);
    }
  },
});
const calls = createCalls({ store, channel: (one) => (one === id ? channel : null), kinds: [driver.kind], driverOf: () => driver, connectionOf: (one) => supervisor.connectionOf(one), receiver: () => ({ available: true, baseUrl: "https://here.example.com" }) });
let taken = 0;
const supervisor = createSupervisor({
  store, driverOf: () => driver, channels: { channel: () => channel, channels: () => [channel], mayManage: () => true }, callAt: calls.addressOf, notDelivered: () => {}, mayResend: () => false,
  async receive(...asked) {
    await intake.receive(...asked);
    if (dies === "half" && (taken += 1) === 1) die();
  },
  out: () => {}, over: () => {}, connected: () => {}, accountChanged: () => {}, bannedSessionEnded: () => {},
});
const { baseUrl } = await listenWebhookIngress(new WebhookManager({ file: join(dir, "webhooks.json"), botState: () => "ready", enqueue: () => ({ id: "run" }) }), { port: 0, door: calls.door });
fake.serve(async (url, { method, query }) => {
  const answer = await fetch(`${baseUrl}${new URL(url).pathname}?${query}`, { method });
  return { status: answer.status, text: await answer.text() };
});
supervisor.start();
intake.resume();
while (supervisor.stateOf(id).is !== "on") await new Promise((next) => { setTimeout(next, 5); });
process.stdout.write(`${baseUrl}\n`);
