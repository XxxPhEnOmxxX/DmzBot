// The common battery, against the fake of the service, which brings each call to the connection and makes it again until
// it is taken.
import { randomBytes } from "node:crypto";

import type { DriverContext, MessengerConnection, MessengerDriver, RefusedSend } from "../driver.ts";
import { messengerContract, type ContractRig } from "../testing/contract.ts";
import { callOf, createFakeWhatsAppOfficial } from "../testing/fake-whatsapp-official.ts";
import { createWhatsAppOfficial } from "./whatsapp-official.ts";

const TOKEN = `EAA${randomBytes(20).toString("hex")}`, KEY = randomBytes(16).toString("hex"), VERIFY = randomBytes(16).toString("hex");
const NUMBER = "106540352242922", ACCOUNT = "102290129340398", ADDRESS = "https://here.invalid/hooks/mg_ch_1";
const CODES: Partial<Record<RefusedSend, number>> = { "held-back": 131049, gone: 131026 };

messengerContract("WhatsApp by its official API", (): ContractRig => {
  const fake = createFakeWhatsAppOfficial({ token: TOKEN, appSecret: KEY });
  fake.account(ACCOUNT);
  fake.number(NUMBER, { account: ACCOUNT });
  const real = createWhatsAppOfficial({ fetch: fake.fetch, times: { checkMs: 30, channelMs: 0, deliveredMs: 0, noticeMs: 50, goodbyeMs: 100 } });
  fake.serve(async (_url, call) => {
    const proof = real.calls!.proves(call, { secret: () => Buffer.from(KEY), token: VERIFY });
    return proof?.is === "echo" ? { status: 200, text: proof.text } : { status: 401, text: "" };
  });

  const queue: Buffer[] = [];
  let connection: MessengerConnection | null = null, over = false, last = 0, files = 0, bringing = false;
  async function bring(): Promise<void> {
    if (bringing) return;
    bringing = true;
    while (queue.length && connection && !over) {
      try { await connection.called!(queue[0]!); queue.shift(); } catch { await new Promise((resolve) => setTimeout(resolve, 5)); }
    }
    bringing = false;
  }
  const put = (more: object) => { queue.push(fake.call(fake.valueOf(more, NUMBER)).body); void bring(); };
  const written = (sender: string, more: object, id = `wamid.in${last += 1}`, at = Date.now()) => {
    fake.wrote(sender, at);
    return { id, value: { contacts: [{ user_id: sender, profile: { name: "Lia" } }], messages: [{ id, from_user_id: sender, timestamp: String(Math.floor(at / 1000)), ...more }] } };
  };
  const from = (sender: string, more: object) => { const { id, value } = written(sender, more); put(value); return id; };
  const call: DriverContext["call"] = { url: ADDRESS, token: VERIFY, ours: (url) => (url === ADDRESS ? "this" : null) };
  const driver: MessengerDriver = {
    ...real,
    async open(context) {
      connection = await real.open({ ...context, call });
      void bring();
      return connection;
    },
    signOut: (context) => real.signOut({ ...context, call }),
  };
  const user = (name: string) => `BR.${name.replace(/^of-/, "")}`;
  return {
    driver, channel: { id: "ch_1", kind: "whatsapp-official", settings: { phoneNumberId: NUMBER, accountId: ACCOUNT } }, secrets: { token: TOKEN, appSecret: KEY },
    ids: { conversation: user, sender: user },
    write: ({ sender, text }) => from(sender, { type: "text", text: { body: text } }),
    sound(how) {
      if (how === "unclear") return false;
      from(user("c1"), { type: "audio", audio: { id: "77", mime_type: "audio/ogg; codecs=opus", voice: how !== "file" }, ...(how === "forwarded" ? { context: { forwarded: true } } : {}) });
      return true;
    },
    odd(_conversation, sender) { from(sender, { type: "sticker", sticker: { id: "78" } }); return true; },
    takeOver() { fake.numberOf(NUMBER).address = "https://another.invalid/"; return true; },
    calls: {
      hello: (token, text) => callOf("GET", { query: { "hub.mode": "subscribe", "hub.challenge": text, "hub.verify_token": token } }),
      news: ({ id, sender, text }) => fake.call(fake.valueOf(written(sender, { type: "text", text: { body: text } }, id).value, NUMBER)),
    },
    templates: {
      approve: ({ name, language, category, text, state }) => fake.template({ name, language, category: category.toUpperCase(), status: state, parameter_format: "NAMED", components: [{ type: "BODY", text }] }),
      wroteLongAgo(_conversation, sender) { put(written(sender, { type: "text", text: { body: "long ago" } }, undefined, Date.now() - 25 * 60 * 60_000).value); },
    },
    failLater(text, why) {
      const { id, to, opaque } = fake.taken.find((one) => one.text === text)!;
      put({ statuses: [{ id, status: "failed", timestamp: String(Math.floor(Date.now() / 1000)), recipient_user_id: to, biz_opaque_callback_data: opaque, errors: [{ code: CODES[why] }] }] });
    },
    offer(_kind, bytes) { const id = String(5000 + (files += 1)); fake.offer(id, bytes); return id; },
    inAccount: () => fake.numberOf(NUMBER).address === ADDRESS,
    handedOver: (ref) => fake.handedOver(ref),
    arrived: () => fake.taken.map(({ text }) => text),
    answerNext: (answer) => fake.answerNext(answer),
    hold: () => fake.hold(),
    end() { over = true; fake.check(); },
  };
});
