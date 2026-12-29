import { BufferJSON } from "baileys";
import type { proto } from "baileys";

import type { FileRef } from "./whatsapp-qr-news.ts";
import type { ContractRig } from "../testing/contract.ts";
import { messengerContract } from "../testing/contract.ts";
import { startFakeWhatsApp, type FakePerson, type How } from "../testing/fake-whatsapp.ts";
import type { TestThread } from "../testing/whatsapp-qr-test.worker.ts";
import { createWhatsAppQr } from "./whatsapp-qr.ts";

const OURS = "90000000000001", BY_LINK = { url: "https://mmg.whatsapp.net/x", directPath: "/x", mediaKey: Buffer.alloc(32, 1), fileLength: 9, mimetype: "audio/ogg" };

messengerContract("WhatsApp by a paired phone", async (): Promise<ContractRig> => {
  const fake = await startFakeWhatsApp(), creds = Buffer.from(JSON.stringify(fake.pair(), BufferJSON.replacer));
  const read = new Int32Array(new SharedArrayBuffer(12));
  const driver = createWhatsAppQr({ speed: 1000, thread: { file: new URL("../testing/whatsapp-qr-test.worker.ts", import.meta.url), data: { url: fake.url, root: fake.root, files: fake.files.port, read, ackMs: 500 } satisfies TestThread } });
  const people = new Map<string, FakePerson>(), lids = new Map<string, string>();
  const lidOf = (name: string) => { if (!lids.has(name)) lids.set(name, String(90000000000100 + lids.size)); return lids.get(name)!; };
  /** Of a conversation `c1`, the person is `of-c1`. */
  const conversation = (name: string) => `${OURS}/${lidOf(`of-${name}`)}`, personOf = (lid: string) => { if (!people.has(lid)) people.set(lid, fake.person(`55119${lid.slice(-8)}`, lid)); return people.get(lid)!; };
  let ids = 0, line: Promise<unknown> = Promise.resolve();
  const write = (lid: string, message: proto.IMessage | string, how: How = {}) => { const id = `3EB0${String(++ids).padStart(16, "A")}`; line = line.then(() => personOf(lid).write(message, id, how)); return id; };
  personOf(lidOf("of-c1"));
  return {
    // It was paired before: how it pairs is of whatsapp-qr.test.ts.
    driver: { ...driver, open(context) { if (!context.session.read(["creds/main"]).size) context.session.commit({ write: [{ name: "creds/main", value: creds }] }); return driver.open(context); } },
    channel: { id: "c", kind: driver.kind, settings: {} }, ids: { conversation, sender: lidOf },
    write: ({ sender, text }) => write(sender, text),
    sound(how) {
      if (how === "unclear") return false;
      write(lidOf("of-c1"), { audioMessage: { ...BY_LINK, ptt: how !== "file", ...(how === "forwarded" ? { contextInfo: { isForwarded: true, forwardingScore: 1 } } : {}) } }, { attrs: { type: "media" } });
      return true;
    },
    odd(_conversation, sender) { write(sender, { stickerMessage: { ...BY_LINK, mimetype: "image/webp" } }, { attrs: { type: "media" } }); return true; },
    takeOver() { fake.send({ tag: "stream:error", attrs: { code: "440" }, content: [{ tag: "conflict", attrs: { type: "replaced" } }] }); return true; },
    async askAgain(text) { const one = fake.sent.find((sent) => sent.text === text); return personOf(lidOf("of-c1")).askAgain(one?.id ?? "3EB0NEVER"); },
    offer(_kind, bytes) { const { mediaKey, directPath, fileLength } = fake.files.keep(Buffer.alloc(bytes, 7)); return JSON.stringify({ type: "document", id: "A1", chat: `${lidOf("of-c1")}@lid`, fromMe: false, mediaKey: mediaKey.toString("base64"), directPath, fileLength } satisfies FileRef); },
    // The larger file is the one that counts, once it is let go.
    handedOver: () => (Atomics.load(read, 0) === Atomics.load(read, 1) ? Atomics.load(read, 2) : 0),
    arrived: () => fake.sent.map(({ text }) => text),
    answerNext(answer) { fake.answerNext(answer === "later" ? { error: 463 } : answer === "refused" ? { error: 479 } : "silent"); },
    hold: () => fake.hold(),
    inAccount: () => !fake.left.length,
    end: async () => { await line.catch(() => {}); await fake.close(); },
  };
});
