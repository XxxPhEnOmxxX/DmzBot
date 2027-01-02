import { proto } from "baileys";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IncomingMedia } from "../driver.ts";
import { plainOf } from "./whatsapp-qr-line.ts";
import { entriesOf, readNews } from "./whatsapp-qr-news.ts";

const ACCOUNT = "9000", AT = 1_798_400_000_000, LID = "7001@lid", PHONE = "5511900000002@s.whatsapp.net";
const { Type } = proto.Message.ProtocolMessage, { AssociationType } = proto.MessageAssociation;
const key = { remoteJid: LID, remoteJidAlt: PHONE, fromMe: false, id: "A1" };
/** Through the protocol's own coding, as it would arrive. */
const entry = (message: proto.IMessage, more: object = {}, keyMore: object = {}) => JSON.parse(JSON.stringify({ key: { ...key, ...keyMore }, at: AT, name: "Lia", message: plainOf(proto.Message.decode(proto.Message.encode(message).finish())), ...more }));
const read = (message: proto.IMessage, more?: object, keyMore?: object) => readNews(entry(message, more, keyMore), ACCOUNT);
const news = (...given: Parameters<typeof read>) => { const one = read(...given); expect(one, JSON.stringify(given)).toMatchObject({ is: "news" }); return one.is === "news" ? one.message : null!; };
const PLAIN = { is: "message", id: "A1", at: AT, conversation: { id: "9000/7001", kind: "direct" }, from: { id: "7001", aliases: [expect.any(String)], phone: "+5511900000002", name: "Lia" }, forwarded: false, mentioned: false, ownNumber: false };

const bytes = (fill: number) => Buffer.alloc(32, fill);
const file = { mediaKey: bytes(1), directPath: "/v/t62/a?b=c", url: "https://mmg.whatsapp.net/a", fileSha256: bytes(2), fileEncSha256: bytes(3), fileLength: 1234 };
const mediaOf = (message: proto.IMessage): readonly IncomingMedia[] => (news(message) as { media?: readonly IncomingMedia[] }).media ?? [];

describe("a message", () => {
  it("comes with who, where and when, and nothing it does not have", () => {
    expect(news({ conversation: "Olá" })).toEqual({ ...PLAIN, text: "Olá" });
    expect(news({ extendedTextMessage: { text: "Olá" } })).toEqual({ ...PLAIN, text: "Olá" });
    expect(news({ conversation: "x" }, { name: undefined }).from).toEqual({ id: "7001", aliases: [expect.any(String)], phone: "+5511900000002" });
    expect(news({ conversation: "x" }, {}, { remoteJidAlt: undefined }).from).toEqual({ id: "7001", name: "Lia" });
  });

  it("is of the same person by either address, on any device, and the phone never says who", () => {
    const same = [{}, { remoteJid: PHONE, remoteJidAlt: LID }, { remoteJid: "7001:12@lid" }, { remoteJid: "7001:99@hosted.lid" }];
    for (const one of same) expect(news({ conversation: "x" }, {}, one), JSON.stringify(one)).toMatchObject({ conversation: { id: "9000/7001" }, from: { id: "7001" } });
    expect(news({ conversation: "x" }, {}, { remoteJid: "7002@lid" }).from).toMatchObject({ id: "7002", phone: "+5511900000002" });
  });

  describe("of a phone alone", () => {
    const BY_PHONE = { remoteJid: PHONE, remoteJidAlt: undefined }, HOUR = 3_600_000;
    const by = (at: number, keyMore: object = {}) => { const { conversation, from } = news({ conversation: "x" }, { at }, { ...BY_PHONE, ...keyMore }); return { conversation: conversation.id, id: from.id }; };
    /** Midnight of the installation, on 2026-12-28 in São Paulo. */
    const MIDNIGHT = Date.parse("2026-12-28T03:00:00Z");
    beforeEach(() => { vi.stubEnv("TZ", "America/Sao_Paulo"); });
    afterEach(() => { vi.unstubAllEnvs(); });

    it("is one person for a day, whose phone is only told", () => {
      expect(by(MIDNIGHT)).toEqual(by(MIDNIGHT + 23 * HOUR, { id: "A2" }));
      expect(by(MIDNIGHT).id).not.toContain("5511900000002");
      expect(by(MIDNIGHT).id).not.toBe(by(MIDNIGHT, { remoteJid: "5511900000003@s.whatsapp.net" }).id);
      expect(news({ conversation: "x" }, {}, BY_PHONE).from).toMatchObject({ passing: true, phone: "+5511900000002" });
      expect(news({ conversation: "x" }).from).not.toHaveProperty("passing");
    });

    it("is another person and another conversation from midnight on, where the server is", () => {
      const before = by(MIDNIGHT - 1), after = by(MIDNIGHT);
      expect(after.id).not.toBe(before.id);
      expect(after.conversation).not.toBe(before.conversation);
      // Midnight of somewhere else is nothing here.
      expect(by(MIDNIGHT - 3 * HOUR - 1)).toEqual(by(MIDNIGHT - 3 * HOUR));
      vi.stubEnv("TZ", "UTC");
      expect(by(MIDNIGHT - 3 * HOUR - 1)).not.toEqual(by(MIDNIGHT - 3 * HOUR));
    });

    it("is said to be who WhatsApp names later that day, and of no other day", () => {
      const named = (at: number) => news({ conversation: "x" }, { at }).from;
      expect(named(MIDNIGHT + HOUR)).toMatchObject({ id: "7001", aliases: [by(MIDNIGHT).id] });
      expect(named(MIDNIGHT - HOUR).aliases).toEqual([by(MIDNIGHT - HOUR).id]);
      expect(named(MIDNIGHT + HOUR).aliases).not.toContain(by(MIDNIGHT - HOUR).id);
      expect(news({ conversation: "x" }, {}, { remoteJidAlt: undefined }).from).not.toHaveProperty("aliases");
    });
  });

  it("is another conversation with another account", () => {
    const one = readNews(entry({ conversation: "x" }), "9001");
    expect(one).toMatchObject({ message: { conversation: { id: "9001/7001" } } });
  });

  it("written on the phone of the account is the account's", () => {
    expect(news({ deviceSentMessage: { destinationJid: LID, message: { conversation: "eu mesmo" } } }, {}, { fromMe: true })).toMatchObject({ ownNumber: true, text: "eu mesmo", from: { id: "9000" }, conversation: { id: "9000/7001" } });
  });

  it("is found inside what wraps it", () => {
    const inside = { extendedTextMessage: { text: "dentro" } };
    for (const wrap of ["ephemeralMessage", "groupMentionedMessage", "limitSharingMessage", "spoilerMessage"] as const) expect(news({ [wrap]: { message: inside } }), wrap).toEqual({ ...PLAIN, text: "dentro" });
    expect(news({ ephemeralMessage: { message: { documentWithCaptionMessage: { message: { documentMessage: { ...file, caption: "veja", fileName: "a.pdf", mimetype: "application/pdf" } } } } } })).toMatchObject({ text: "veja", media: [{ kind: "document", name: "a.pdf" }] });
    let deep: proto.IMessage = { conversation: "fundo" };
    for (let at = 0; at < 40; at += 1) deep = { ephemeralMessage: { message: deep } };
    expect(news(deep)).toEqual({ ...PLAIN, unsupported: "other" });
  });

  it("says what it answers, with what the service brings of it as nobody's word", () => {
    const contextInfo = { stanzaId: "B7", participant: "9000:7@lid", quotedMessage: { conversation: "Confirma?" } };
    expect(news({ extendedTextMessage: { text: "sim", contextInfo } })).toEqual({ ...PLAIN, text: "sim", replyTo: "B7", quoted: { from: { id: "9000" }, text: "Confirma?" } });
    expect(news({ extendedTextMessage: { text: "sim", contextInfo: { stanzaId: "B7" } } })).toEqual({ ...PLAIN, text: "sim", replyTo: "B7" });
    expect(news({ extendedTextMessage: { text: "sim", contextInfo: { stanzaId: "B7", participant: PHONE, quotedMessage: { imageMessage: { ...file, caption: "foto" } } } } })).toMatchObject({ quoted: { text: "foto", media: [{ kind: "image" }] } });
    expect(news({ extendedTextMessage: { text: "sim", contextInfo: { stanzaId: "B7", participant: PHONE, quotedMessage: { conversation: "x" } } } })).not.toHaveProperty("quoted.from");
  });
});

describe("what comes with a file", () => {
  it("has its kind, and what opens it only in its reference", () => {
    expect(news({ imageMessage: { ...file, caption: "a foto", mimetype: "image/jpeg" } })).toMatchObject({ text: "a foto", media: [{ kind: "image", mime: "image/jpeg", bytes: 1234 }] });
    expect(mediaOf({ audioMessage: { ...file, mimetype: "audio/mpeg" } })).toMatchObject([{ kind: "audio" }]);
    for (const video of [{ videoMessage: { ...file, mimetype: "video/mp4" } }, { ptvMessage: { ...file, mimetype: "video/mp4" } }]) expect(mediaOf(video)).toMatchObject([{ kind: "document", mime: "video/mp4" }]);
    expect(mediaOf({ documentMessage: { ...file, title: "Contrato" } })).toMatchObject([{ kind: "document", name: "Contrato" }]);
    const [{ ref, ...rest }] = mediaOf({ imageMessage: file }) as [IncomingMedia];
    expect(JSON.parse(ref)).toEqual({ type: "image", id: "A1", chat: LID, fromMe: false, mediaKey: bytes(1).toString("base64"), directPath: file.directPath, url: file.url, fileSha256: bytes(2).toString("base64"), fileEncSha256: bytes(3).toString("base64"), fileLength: 1234 });
    expect(rest).toEqual({ kind: "image", bytes: 1234 });
  });

  it("is a voice note only as recorded there, and says when it was passed on", () => {
    expect(news({ audioMessage: { ...file, ptt: true } })).toMatchObject({ forwarded: false, media: [{ kind: "voice" }] });
    expect(news({ audioMessage: { ...file, ptt: false } })).toMatchObject({ media: [{ kind: "audio" }] });
    const signs: proto.IContextInfo[] = [{ isForwarded: true }, { forwardingScore: 1 }, { forwardedNewsletterMessageInfo: { newsletterJid: "1@newsletter" } }, { forwardedAiBotMessageInfo: { botName: "x" } }, { businessMessageForwardInfo: { businessOwnerJid: "1@lid" } }, { forwardOrigin: 1 }];
    for (const contextInfo of signs) {
      expect(news({ audioMessage: { ...file, ptt: true, contextInfo } }), JSON.stringify(contextInfo)).toMatchObject({ forwarded: true });
      expect(news({ extendedTextMessage: { text: "x", contextInfo } })).toMatchObject({ forwarded: true });
    }
    expect(news({ botForwardedMessage: { message: { conversation: "x" } } })).toMatchObject({ forwarded: true });
  });

  it("without its key or its place is not read", () => {
    expect(news({ imageMessage: { ...file, mediaKey: null } })).toEqual({ ...PLAIN, unsupported: "other" });
    expect(news({ imageMessage: { ...file, directPath: null, url: null, caption: "a foto" } })).toEqual({ ...PLAIN, text: "a foto", unsupported: "other" });
  });

  it("belongs to its album, whose cover says nothing, and comes once when it is sent in two qualities", () => {
    const of = (associationType: number, message: proto.IMessage = { imageMessage: file }) => ({ ...message, messageContextInfo: { messageAssociation: { associationType, parentMessageKey: { id: "ALBUM" } } } });
    expect(read({ albumMessage: { expectedImageCount: 2 } })).toEqual({ is: "nothing" });
    expect(news(of(AssociationType.MEDIA_ALBUM))).toMatchObject({ album: "ALBUM", media: [{ kind: "image" }] });
    expect(news({ associatedChildMessage: { message: of(AssociationType.MEDIA_ALBUM) } })).toMatchObject({ album: "ALBUM" });
    for (const type of [AssociationType.HD_IMAGE_DUAL_UPLOAD, AssociationType.HD_VIDEO_DUAL_UPLOAD, AssociationType.MOTION_PHOTO, AssociationType.ORIGINAL_IMAGE_DUAL_UPLOAD]) expect(read(of(type)), String(type)).toEqual({ is: "nothing" });
  });

  it("may have come with others when it is a file that names no album: WhatsApp Web marks none (2027-01-01-21)", () => {
    expect(news({ imageMessage: file })).toMatchObject({ joins: true });
    expect(news({ documentMessage: file })).toMatchObject({ joins: true });
    for (const message of [{ conversation: "oi" }, { audioMessage: file }, { audioMessage: { ...file, ptt: true } }, { imageMessage: file, messageContextInfo: { messageAssociation: { associationType: AssociationType.MEDIA_ALBUM, parentMessageKey: { id: "ALBUM" } } } }]) expect(news(message)).not.toHaveProperty("joins");
  });

  it("to be seen once is not read, not even what is written on it", () => {
    for (const message of [{ viewOnceMessage: { message: { imageMessage: { ...file, caption: "segredo" } } } }, { viewOnceMessageV2: { message: { videoMessage: file } } }, { viewOnceMessageV2Extension: { message: { audioMessage: file } } }, { imageMessage: { ...file, viewOnce: true, caption: "segredo" } }, { audioMessage: { ...file, viewOnce: true, ptt: true } }]) {
      expect(news(message), JSON.stringify(message)).toEqual({ ...PLAIN, unsupported: "other" });
    }
    for (const quotedMessage of [{ viewOnceMessage: { message: { imageMessage: { ...file, caption: "segredo" } } } }, { imageMessage: { ...file, viewOnce: true, caption: "segredo" } }]) {
      expect(news({ extendedTextMessage: { text: "e isto?", contextInfo: { stanzaId: "B7", quotedMessage } } })).toEqual({ ...PLAIN, text: "e isto?", replyTo: "B7" });
    }
  });
});

describe("what is not a message", () => {
  const edit = (timestampMs: number, editedMessage: proto.IMessage, fromMe = true) => ({ protocolMessage: { type: Type.MESSAGE_EDIT, key: { id: "B7", fromMe, remoteJid: LID }, editedMessage, timestampMs } });

  it("edits, each time as a piece of news of its own", () => {
    expect(news(edit(AT + 1, { conversation: "agora sim" }), {}, { id: "C1" })).toEqual({ is: "edit", id: `eB7:${AT + 1}`, of: "B7", text: "agora sim", at: AT + 1, conversation: PLAIN.conversation, from: PLAIN.from });
    expect(news({ editedMessage: { message: edit(AT + 2, { imageMessage: { ...file, caption: "legenda" } }) } })).toMatchObject({ is: "edit", id: `eB7:${AT + 2}`, text: "legenda" });
    expect(read(edit(AT, { imageMessage: file }))).toEqual({ is: "nothing" });
    // An edit without its hour is still told from the next one.
    expect(news({ protocolMessage: { type: Type.MESSAGE_EDIT, key: { id: "B7", fromMe: true }, editedMessage: { conversation: "x" } } }, {}, { id: "C1" }).id).not.toBe(news({ protocolMessage: { type: Type.MESSAGE_EDIT, key: { id: "B7", fromMe: true }, editedMessage: { conversation: "x" } } }, {}, { id: "C2" }).id);
  });

  it("deletes", () => {
    expect(news({ protocolMessage: { type: Type.REVOKE, key: { id: "B7", fromMe: true } } }, {}, { id: "C1" })).toEqual({ is: "delete", id: "dB7", of: "B7", at: AT, conversation: PLAIN.conversation, from: PLAIN.from });
  });

  it("changes no message but its sender's", () => {
    expect(read(edit(AT, { conversation: "x" }, false))).toEqual({ is: "nothing" });
    expect(read({ protocolMessage: { type: Type.REVOKE, key: { id: "B7", fromMe: false } } })).toEqual({ is: "nothing" });
  });

  it("is of a kind that is not read, and says which", () => {
    const kinds: [proto.IMessage, string][] = [
      [{ stickerMessage: file }, "sticker"], [{ lottieStickerMessage: { message: { stickerMessage: file } } }, "sticker"], [{ locationMessage: { degreesLatitude: 1, degreesLongitude: 1 } }, "location"], [{ liveLocationMessage: { degreesLatitude: 1, degreesLongitude: 1 } }, "location"],
      [{ contactMessage: { displayName: "x" } }, "contact"], [{ contactsArrayMessage: { displayName: "x" } }, "contact"], [{ pollCreationMessage: { name: "x" } }, "poll"], [{ pollCreationMessageV3: { name: "x" } }, "poll"], [{ pollCreationMessageV4: { message: { pollCreationMessage: { name: "x" } } } }, "poll"], [{ eventMessage: { name: "x" } }, "other"], [{ groupInviteMessage: { groupJid: "1@g.us" } }, "other"],
    ];
    for (const [message, unsupported] of kinds) expect(news(message), JSON.stringify(message)).toEqual({ ...PLAIN, unsupported });
  });

  it("says nothing to the bot", () => {
    for (const message of [
      { reactionMessage: { key: { id: "B7" }, text: "👍" } }, { encReactionMessage: { targetMessageKey: { id: "B7" } } }, { pollUpdateMessage: { pollCreationMessageKey: { id: "B7" } } }, { keepInChatMessage: { key: { id: "B7" } } }, { pinInChatMessage: { key: { id: "B7" } } },
      { senderKeyDistributionMessage: { groupId: "1@g.us" } }, { protocolMessage: { type: Type.EPHEMERAL_SETTING, ephemeralExpiration: 1 } }, { protocolMessage: { type: Type.APP_STATE_SYNC_KEY_SHARE } }, { call: { callKey: bytes(1) } }, { callLogMesssage: { isVideo: false } }, { messageContextInfo: { messageSecret: bytes(1) } }, {},
    ] as proto.IMessage[]) expect(read(message), JSON.stringify(message)).toEqual({ is: "nothing" });
    for (const remoteJid of ["status@broadcast", "123@broadcast", "1@newsletter", "1203@g.us", "13135550002@bot", "0@s.whatsapp.net"]) expect(read({ conversation: "x" }, {}, { remoteJid, remoteJidAlt: undefined }), remoteJid).toEqual({ is: "nothing" });
  });

  it("that is sealed once more is told by its type alone", () => {
    expect(read({ secretEncryptedMessage: { targetMessageKey: { id: "B7" }, secretEncType: 2, encPayload: bytes(9) } })).toEqual({ is: "unreadable", type: "sealed" });
  });
});

describe("someone who comes into a group", () => {
  const GROUP = "120363000000000001@g.us", PHONE_OF = "5511900000003@s.whatsapp.net", OTHER = "7003@lid";
  /** The stub message the library writes of a group notice: its id and time are those of the notice. */
  const stub = (participants: object[], type = 27, more: object = {}) => ({ key: { remoteJid: GROUP, id: "N1" }, messageStubType: type, messageTimestamp: AT / 1000, messageStubParameters: participants.map((one) => JSON.stringify(one)), ...more });
  const come = (participants: object[], type?: number, more?: object) => entriesOf(stub(participants, type, more), ACCOUNT, (jid) => jid === "9000@lid");

  it("is told of once each, by the hidden id when there is one, with the phone apart and never as who they are", () => {
    expect(come([{ id: OTHER }])).toEqual({ group: GROUP, entries: [{ id: "join/N1/7003", at: AT, from: { id: "7003" } }] });
    for (const both of [{ id: OTHER, phoneNumber: PHONE_OF }, { id: PHONE_OF, lid: OTHER }]) {
      expect(come([both]), JSON.stringify(both)).toEqual({ group: GROUP, entries: [{ id: "join/N1/7003", at: AT, from: { id: "7003", aliases: [expect.stringMatching(/^day\//)], phone: "+5511900000003" } }] });
    }
    const alone = come([{ id: PHONE_OF }])!;
    expect(alone.entries[0]!.from).toEqual({ id: expect.stringMatching(/^day\//), passing: true, phone: "+5511900000003" });
    expect(alone.entries[0]!.id).toBe(`join/N1/${alone.entries[0]!.from.id}`);
    for (const one of [{ id: OTHER, phoneNumber: PHONE_OF }, { id: PHONE_OF, lid: OTHER }, { id: PHONE_OF }]) {
      const { id, from } = come([one])!.entries[0]!;
      expect(JSON.stringify([id, from.id, from.aliases])).not.toContain("5511900000003");
    }
  });

  it("is one notice for each who came, and none for the account or for what is nobody", () => {
    expect(come([{ id: OTHER }, { id: "7004@lid" }, { id: "9000@lid" }, { id: "1@newsletter" }])!.entries.map(({ from }) => from.id)).toEqual(["7003", "7004"]);
    expect(come([{ id: PHONE_OF, lid: "9000@lid" }])).toBeNull();
    for (const type of [31, 71]) expect(come([{ id: OTHER }], type)!.entries).toHaveLength(1);
  });

  it("is told the same way each time the notice comes, also without its id", () => {
    expect(come([{ id: OTHER }])).toEqual(come([{ id: OTHER }]));
    const minute = Math.ceil(AT / 60_000), bare = (seconds: number) => come([{ id: OTHER }], 27, { key: { remoteJid: GROUP }, messageTimestamp: minute * 60 + seconds })!.entries[0]!.id;
    expect([bare(0), bare(59), bare(60)]).toEqual([`join/${GROUP}/7003/${minute}`, `join/${GROUP}/7003/${minute}`, `join/${GROUP}/7003/${minute + 1}`]);
  });

  it("is not who leaves, is removed or changes standing, and nothing odd throws", () => {
    for (const type of [28, 29, 30, 32, undefined]) expect(come([{ id: OTHER }], type ?? 0), String(type)).toBeNull();
    expect(come([{ id: OTHER }], 27, { key: { remoteJid: "7001@lid", id: "N1" } })).toBeNull();
    for (const odd of [undefined, null, 3, {}, { key: null }, stub([], 27), { ...stub([{ id: OTHER }]), messageStubParameters: ["SECRET{", "null", "3"] }]) expect(entriesOf(odd, ACCOUNT, () => false), JSON.stringify(odd)).toBeNull();
  });
});

describe("anything at all", () => {
  it("is read without a throw, and only a type comes out of what is not understood", () => {
    const types = new Set<string>();
    const odd = [undefined, null, 0, -1, Number.NaN, 1e300, "", "SECRET", "7001@lid", [], ["SECRET"], {}, { id: "SECRET" }, true];
    let seed = 7;
    const next = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below; };
    const shapes = [
      entry({ conversation: "SECRET" }), entry({ imageMessage: { ...file, caption: "SECRET", contextInfo: { stanzaId: "B7", participant: LID, quotedMessage: { conversation: "SECRET" } } } }), entry({ ephemeralMessage: { message: { audioMessage: { ...file, ptt: true } } } }),
      entry({ protocolMessage: { type: Type.MESSAGE_EDIT, key: { id: "B7", fromMe: true }, editedMessage: { conversation: "SECRET" }, timestampMs: AT } }), entry({ associatedChildMessage: { message: { imageMessage: file, messageContextInfo: { messageAssociation: { associationType: 1, parentMessageKey: { id: "P" } } } } } }),
    ];
    for (let round = 0; round < 500; round += 1) {
      const one = structuredClone(shapes[round % shapes.length]);
      for (let changes = 0; changes <= round % 3; changes += 1) {
        let at = one;
        for (;;) {
          const names = Object.keys(at), name = names[next(names.length)];
          if (name === undefined) break;
          if (typeof at[name] !== "object" || at[name] === null || next(4) === 0) { at[name] = odd[next(odd.length)]; break; }
          at = at[name];
        }
      }
      const got = readNews(one, ACCOUNT);
      if (got.is === "unreadable") types.add(got.type);
      if (got.is === "news") {
        expect(got.message.id && got.message.conversation.id && got.message.from.id, JSON.stringify(one)).toBeTruthy();
        expect(Number.isSafeInteger(got.message.at)).toBe(true);
      }
    }
    for (const one of odd) expect(readNews(one, ACCOUNT)).toEqual({ is: "unreadable", type: "entry" });
    for (const type of types) expect(["entry", "sealed"]).toContain(type);
  });
});
