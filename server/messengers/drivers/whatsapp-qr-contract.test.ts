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
  const groupOf = (name: string) => `${String(120363000000000000n + BigInt(name.slice(1)))}@g.us`;
  const conversation = (name: string) => name.startsWith("g") ? `${OURS}/${groupOf(name)}` : `${OURS}/${lidOf(`of-${name}`)}`, personOf = (lid: string) => { if (!people.has(lid)) people.set(lid, fake.person(`55119${lid.slice(-8)}`, lid)); return people.get(lid)!; };
  let ids = 0, line: Promise<unknown> = Promise.resolve();
  const write = (lid: string, message: proto.IMessage | string, how: How = {}) => { const id = `3EB0${String(++ids).padStart(16, "A")}`; line = line.then(() => personOf(lid).write(message, id, how)); return id; };
  personOf(lidOf("of-c1"));
  /** Someone of each group, who puts the account there and takes it out. */
  const other = () => `${lidOf("of-c1")}@lid`, account = `${OURS}@lid`;
  /** The core names a group by the account and the group; the battery may give either. */
  const gid = (name: string) => name.split("/")[1] ?? groupOf(name);
  const inOrder = (work: () => unknown) => { line = line.then(work); };
  return {
    // It was paired before: how it pairs is of whatsapp-qr.test.ts.
    driver: { ...driver, open(context) { if (!context.session.read(["creds/main"]).size) context.session.commit({ write: [{ name: "creds/main", value: creds }] }); return driver.open(context); } },
    channel: { id: "c", kind: driver.kind, settings: {} }, ids: { conversation, sender: lidOf },
    write: ({ sender, text }) => write(sender, text),
    knows: (phone, sender) => fake.tells(phone.replace(/\D/g, ""), sender),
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
    groups: {
      account: "DmzBot",
      put(name) { const id = gid(name); fake.group(id, [other()]); inOrder(() => fake.addAccount(id, other())); },
      takeOut(name) { const id = gid(name); inOrder(() => fake.removeMember(id, account, other())); },
      enter(name, sender) { const id = gid(name); inOrder(() => fake.addMember(id, `${sender}@lid`, other())); },
      move: () => false,
      let(name, may) { const id = gid(name); inOrder(() => fake.announce(id, !may.writes, other())); return true; },
      write({ group: name, sender, text, calls, quoted }) {
        const id = `3EB0${String(++ids).padStart(16, "B")}`, at = gid(name), context = {
          ...(calls ? { mentionedJid: [account] } : {}),
          ...(quoted ? { stanzaId: "3EB0Q", participant: `${quoted.sender}@lid`, quotedMessage: { conversation: quoted.text } } : {}),
        };
        fake.group(at, [`${sender}@lid`]);
        inOrder(() => personOf(sender).writeIn(at, Object.keys(context).length ? { extendedTextMessage: { text, contextInfo: context } } : text, id));
        return id;
      },
    },
    arrived: () => fake.sent.map(({ text }) => text),
    answerNext(answer) { fake.answerNext(answer === "later" ? { error: 463 } : answer === "refused" ? { error: 479 } : "silent"); },
    hold: () => fake.hold(),
    inAccount: () => !fake.left.length,
    end: async () => { await line.catch(() => {}); await fake.close(); },
  };
});
