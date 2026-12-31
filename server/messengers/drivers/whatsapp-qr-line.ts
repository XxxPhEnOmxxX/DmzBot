// The thread of the WhatsApp connection: the only place that runs the library. Whatever breaks here breaks one channel.
import type { Agent } from "node:https";
import type { MessagePort } from "node:worker_threads";
import {
  cleanMessage, configureSuccessfulPairing, DEFAULT_CONNECTION_CONFIG, decodeMessageNode, decryptMessageAddon, getMessageSecret, getMessageSecretKeyId, DisconnectReason, getBinaryNodeChild, getBinaryNodeChildren, areJidsSameUser, isJidBroadcast, isJidGroup, isJidNewsletter, isLidUser, jidDecode, makeWASocket, normalizeMessageContent, proto, S_WHATSAPP_NET, unpadRandomMax16,
  type AuthenticationCreds, type BinaryNode, type SignalKeyStore, type SocketConfig, type WAMessageKey, type WASocket,
} from "baileys";

import type { LineAnswer, LineAsks, LineOrder, LineOver, LineSays } from "./whatsapp-qr-link.ts";
import { createOut, type Out } from "./whatsapp-qr-out.ts";
import { createFiles, type Files } from "./whatsapp-qr-media.ts";
import { createRooms, type Rooms } from "./whatsapp-qr-rooms.ts";
import { conversationOf } from "./whatsapp-qr-news.ts";
import { createWhatsAppAgent } from "./whatsapp-qr-net.ts";
import { createAsker, openSession, withJournal, type Described, type Opened } from "./whatsapp-qr-store.ts";

const PAIRED = "CB:iq,,pair-success", TO_PAIR = "CB:iq,type:set,pair-device";
/** How long the library shows the first QR code, and each of the others. */
const FIRST_QR_MS = 60_000, NEXT_QR_MS = 20_000;
/** What the library says once it has shown them all; the status is the one of a lost connection. */
const NO_MORE_QR = "QR refs attempts ended";
/** WhatsApp asks for a restart now and then, and always after pairing. Asked again this soon, it is a fall. */
const RESTART_MS = 60_000;

/** Security: only the code of an error passes, and only one that looks like a code. */
function codeOf(what: unknown): string | null {
  const error = (what as { err?: unknown; error?: unknown } | null)?.err ?? (what as { error?: unknown } | null)?.error ?? what;
  const { code, output } = (error ?? {}) as { code?: unknown; output?: { statusCode?: unknown } };
  if (typeof output?.statusCode === "number") return String(output.statusCode);
  return typeof code === "string" && /^[A-Z][A-Z_]{1,39}$/.test(code) ? code : null;
}

export function createLogger(say: (what: LineSays) => void): SocketConfig["logger"] {
  const pass = (level: "warn" | "error") => (what: unknown) => say({ say: "log", level, code: codeOf(what) });
  // "warn": at "trace" and "debug" the library writes out whole messages before it calls these.
  const logger: SocketConfig["logger"] = { level: "warn", child: () => logger, trace() {}, debug() {}, info() {}, warn: pass("warn"), error: pass("error") };
  return logger;
}

/** A message as the journal keeps it, and whatsapp-qr-news.ts reads it: bytes in base64, the names of kinds as numbers. */
export const plainOf = (message: proto.IMessage): Record<string, unknown> => proto.Message.toObject(proto.Message.fromObject(message), { longs: Number, bytes: String });

const { Type } = proto.Message.ProtocolMessage;

/** The edit inside a second cipher, as if it had come without one; null when it does not open, or is of a message that is
 * not of who edits it. The library checks who wrote both. */
async function unsealed(key: WAMessageKey, message: proto.IMessage, { creds: { me }, keys }: { creds: AuthenticationCreds; keys: SignalKeyStore }): Promise<proto.IMessage | null> {
  if (!normalizeMessageContent(message)?.secretEncryptedMessage) return null;
  // The key of what it changes is as its writer sees it, and this turns it round.
  const copy = proto.Message.decode(proto.Message.encode(message).finish());
  cleanMessage({ key: { ...key }, message: copy }, me!.id, me!.lid ?? "");
  const getStoredParent = async (of: WAMessageKey) => {
    const id = getMessageSecretKeyId(of, me!.id), record = id && (await keys.get("message-secret", [id]))[id];
    return record ? { messageSecret: record.secret } : undefined;
  };
  const found = await decryptMessageAddon({ key, message: copy }, { me: { id: me!.id, lid: me!.lid }, getParent: async () => undefined, getStoredParent });
  if (!found.ok || found.kind !== "messageEdit") return null;
  const edit = found.message.protocolMessage;
  return edit?.editedMessage ? { protocolMessage: { ...edit, type: Type.MESSAGE_EDIT, key: { ...edit.key, id: found.targetKey.id, fromMe: true } } } : null;
}

/** The fake of the tests is another address and another root of trust; the thread that ships passes neither. */
export function startLine(port: MessagePort, fake?: Pick<SocketConfig, "waWebSocketUrl" | "noiseCertificateRoot"> & { answerMs?: number; qrMs?: number; ackMs?: number; fileMs?: number; agent?: Agent }): void {
  const say = (what: LineSays) => port.postMessage(what);
  /** Ends the thread as it stands, with nothing more said to WhatsApp. */
  const over = (why: LineOver): void => { say({ say: "over", why }); process.exit(); };
  const { ask, answered } = createAsker((message: LineAsks) => port.postMessage(message), over, fake?.answerMs);
  let leave = (): void => over("closed"), phone: string | null = null, leaving = false, restartedAt = -Infinity, out: Out | null = null, files: Files | null = null, rooms: Rooms | null = null, current: WASocket;
  port.on("message", (message: LineAnswer | LineOrder) => {
    if (!("do" in message)) answered(message);
    else if (message.do === "code") ({ phone } = message);
    else if (message.do === "leave") leaving = true;
    else if (message.do === "close") leave();
    else if (message.do === "fetch" || message.do === "more" || message.do === "drop" || message.do === "part") {
      if (files) files.do(message);
      else if (message.do === "fetch") say({ say: "file", file: message.file, how: "failed" });
    } else if (message.do === "leave-group" || message.do === "groups") {
      if (rooms) void rooms.ask(message);
      else say({ say: "asked", ask: message.ask, value: message.do === "groups" ? null : false });
    } else if (out) void out.do(message);
    else if (message.do === "find") say({ say: "asked", ask: message.ask, value: null });
    else if (message.do === "send") say({ say: "sent", id: message.id, how: "failed" });
  });
  const crashed = () => over("crashed");
  const tellAccount = ({ me }: Pick<AuthenticationCreds, "me">): void => {
    const lid = jidDecode(me?.lid)?.user, number = jidDecode(me?.id)?.user;
    if (!lid || !number) throw new Error("WhatsApp did not say which account this is.");
    say({ say: "account", lid, phone: number });
  };

  /** Said when WhatsApp has it no more, and not when it was only asked. */
  const gone = (): void => { say({ say: "left" }); over("closed"); };

  async function run(): Promise<void> {
    const { creds, keys, save } = await openSession(ask);
    if (leaving && !creds.me) return gone();
    /** Until then nothing is kept: a session half paired would open as one that WhatsApp ended. */
    let paired = creds.me !== undefined;
    if (paired) tellAccount(creds);
    /** The message each cipher came in: what opens it is not told. */
    const carriers = new WeakMap<Uint8Array, BinaryNode>();
    /** The phone of who wrote in a group, kept from the library, which would write down whose each one is. */
    const phones = new WeakMap<BinaryNode, string>();
    const isMe = (jid: string) => [creds.me!.id, creds.me!.lid].some((own) => own && areJidsSameUser(jid, own));
    const entryOf = (key: WAMessageKey, at: unknown, name: string | null | undefined, message: proto.IMessage, phone = false): Opened[] => {
      const account = jidDecode(creds.me!.lid)!.user, group = isJidGroup(key.remoteJid ?? undefined);
      const conversation = group ? `${account}/${key.remoteJid}` : conversationOf(account, key.remoteJid, key.remoteJidAlt);
      const called = group && Object.values(normalizeMessageContent(message) ?? {}).some((one) => (one as { contextInfo?: proto.IContextInfo } | null)?.contextInfo?.mentionedJid?.some(isMe));
      return conversation === null || !key.id ? [] : [{ conversation, id: key.id, at: Number(at) * 1000, value: Buffer.from(JSON.stringify({ key, at: Number(at) * 1000, name: name ?? undefined, message: plainOf(message), ...(called ? { mentioned: true } : {}) })), ...(phone ? { phone } : {}) }];
    };
    const describe = async (ciphertext: Uint8Array, opened: Uint8Array, from: string, { keys: stored }: { keys: SignalKeyStore }): Promise<Described | null> => {
      const node = carriers.get(ciphertext);
      if (!node) return null;
      try {
        const message = proto.Message.decode(unpadRandomMax16(opened)), { me } = creds;
        const { key: given, messageTimestamp: at, pushName } = decodeMessageNode(node, me!.id, me!.lid ?? "").fullMessage;
        if (node.attrs.category === "peer") {
          // What the account's own devices tell each other is not a message, but for those its phone was asked for.
          // Security: from anyone else it would be a message in somebody's name.
          const told = given.fromMe ? message.protocolMessage?.peerDataOperationRequestResponseMessage?.peerDataOperationResult ?? [] : [];
          return { opened: told.flatMap(({ placeholderMessageResendResponse: found }) => {
            if (!found?.webMessageInfoBytes) return [];
            const { key, messageTimestamp, pushName: name, message: inside } = proto.WebMessageInfo.decode(found.webMessageInfoBytes);
            return key && inside ? entryOf(key, messageTimestamp, name, inside, true) : [];
          }) };
        }
        // The library asked WhatsApp who has the phone, and opens it as from them.
        const wrote = phones.get(node);
        const key = wrote ? { ...given, participantAlt: wrote }
          : !given.fromMe && !isJidGroup(given.remoteJid ?? undefined) && isLidUser(from) && !isLidUser(given.remoteJid ?? undefined) && !given.remoteJidAlt ? { ...given, remoteJidAlt: from } : given;
        const cleaned = { key: { ...key } }, secret = getMessageSecret(message);
        cleanMessage(cleaned, me!.id, me!.lid ?? "");
        const secretId = secret && getMessageSecretKeyId(cleaned.key, me!.id), item = message.senderKeyDistributionMessage, author = node.attrs.participant;
        // Alone, it says nothing to anybody.
        const onlyKey = item && Object.keys(plainOf(message)).every((name) => name === "senderKeyDistributionMessage" || name === "messageContextInfo");
        return {
          opened: onlyKey ? [] : entryOf(key, at, pushName, await unsealed(cleaned.key, message, { creds, keys: stored }) ?? message),
          ...(item && author ? { senderKey: { item, authorJid: author } } : {}),
          // The library keeps it too, only later: killed in between, an edit of this message would not open.
          ...(secretId ? { parts: { "message-secret": { [secretId]: { secret: Buffer.from(secret), timestampS: Number(at) } } } } : {}),
        };
      } catch { return null; }
    };
    const agent = fake ? fake.agent : createWhatsAppAgent();
    const socket = makeWASocket({
      ...(fake && { waWebSocketUrl: fake.waWebSocketUrl, noiseCertificateRoot: fake.noiseCertificateRoot }),
      auth: { creds, keys }, logger: createLogger(say), browser: ["DmzBot", "Chrome", "1.0"],
      // The three ways out the library has: one left out would go unchecked.
      agent: fake ? undefined : agent, fetchAgent: agent, options: { agent },
      makeSignalRepository: withJournal(DEFAULT_CONNECTION_CONFIG.makeSignalRepository, describe, over),
      getMessage: async (key) => out?.copyOf(key),
      ...(fake?.qrMs ? { qrTimeout: fake.qrMs } : {}),
      markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
      // Let go before they are opened.
      shouldIgnoreJid: (jid) => leaving || Boolean(isJidBroadcast(jid) || isJidNewsletter(jid)),
      cachedGroupMetadata: (jid) => groups.roster(jid),
    });
    current = socket;
    const groups = rooms = createRooms({ socket: () => current, say, me: () => creds.me! });
    groups.watch();
    const held = files ??= createFiles({ socket: () => current, say, agent, waitMs: fake?.fileMs });
    const mine = out = createOut({ socket, say, ask, files: held, ackMs: fake?.ackMs });
    leave = () => { void socket.end(undefined).finally(() => over("closed")); };
    // Before the library's own listener, which starts to open the message in the same turn.
    socket.ws.prependListener("CB:message", (node: BinaryNode) => {
      if (isJidGroup(node.attrs.from)) {
        say({ say: "group", id: node.attrs.from! });
        if (isLidUser(node.attrs.participant) && node.attrs.participant_pn) {
          phones.set(node, node.attrs.participant_pn);
          delete node.attrs.participant_pn;
        }
      }
      for (const { content } of getBinaryNodeChildren(node, "enc")) if (content instanceof Uint8Array) carriers.set(content, node);
    });
    socket.ev.on("messages.upsert", ({ messages }) => {
      for (const { key, messageStubType, messageTimestamp, pushName, message } of messages) {
        if (key.fromMe || !key.id || message || (messageStubType !== proto.WebMessageInfo.StubType.CIPHERTEXT && !key.isViewOnce)) continue;
        const conversation = conversationOf(jidDecode(creds.me!.lid)!.user, key.remoteJid, key.remoteJidAlt);
        if (conversation === null) continue;
        const { remoteJid, remoteJidAlt, id } = key;
        say({ say: "unopened", conversation, value: { key: { remoteJid, remoteJidAlt, id, fromMe: false }, at: Number(messageTimestamp) * 1000, ...(pushName ? { name: pushName } : {}) } });
      }
    });
    // The library tells the phone yes without waiting for the session to be kept. Killed in between, the server would be
    // on the list of the phone with no session, so it is written first, and only then does the library go on.
    const [accept, ...others] = socket.ws.listeners(PAIRED) as ((node: BinaryNode) => void)[];
    if (!accept || others.length) throw new Error("The library pairs in some other way than the one known.");
    socket.ws.removeListener(PAIRED, accept);
    socket.ws.on(PAIRED, (node: BinaryNode) => {
      void (async () => {
        const next = { ...creds, ...configureSuccessfulPairing(node, creds).creds };
        tellAccount(next);
        await save(next);
        paired = true;
        accept(node);
      })().catch(crashed);
    });
    socket.ev.on("creds.update", () => { if (paired) void save(); });

    const firstMs = fake?.qrMs ?? FIRST_QR_MS, nextMs = fake?.qrMs ?? NEXT_QR_MS;
    let ref: string | undefined, until = 0, lastUntil = 0, asked = false, qr = "";
    socket.ws.prependListener(TO_PAIR, (node: BinaryNode) => {
      lastUntil = Date.now() + firstMs + nextMs * (getBinaryNodeChildren(getBinaryNodeChild(node, "pair-device"), "ref").length - 1);
    });
    const showQr = () => say({ say: "pairing", show: "qr", value: qr, until });
    async function askCode(to: string): Promise<void> {
      try { say({ say: "pairing", show: "code", value: await socket.requestPairingCode(to), until: lastUntil }); }
      catch {
        // Closed meanwhile, nothing was refused.
        if (!socket.ws.isOpen) return;
        phone = null;
        say({ say: "pairing", show: "refused" });
        showQr();
      }
    }
    socket.ev.on("connection.update", ({ connection, lastDisconnect, qr: shown }) => {
      if (shown) {
        const now = shown.split("#")[1]?.split(",")[0];
        // The same one may be drawn again, with a new secret and no more time.
        if (now !== ref) [until, ref] = [Date.now() + (ref === undefined ? firstMs : nextMs), now];
        qr = shown;
        if (phone === null) showQr();
        else if (!asked) { asked = true; void askCode(phone); }
      }
      if (connection === "open" && leaving) {
        // The library's own way out does not wait to be answered.
        void socket.query({ tag: "iq", attrs: { to: S_WHATSAPP_NET, type: "set", xmlns: "md" }, content: [{ tag: "remove-companion-device", attrs: { jid: creds.me!.id, reason: "user_initiated" } }] }).then(gone, () => {
          // Closed meanwhile, how it closed tells whether it left.
          if (socket.ws.isOpen) over("closed");
        });
        return;
      }
      if (connection === "open") say({ say: "connection", is: "open" });
      if (connection !== "close") return;
      if (out === mine) out = null;
      const error = lastDisconnect?.error as { message?: string; output?: { statusCode?: unknown } } | undefined, status = error?.output?.statusCode;
      if (leaving && status === DisconnectReason.loggedOut) return gone();
      if (error?.message === NO_MORE_QR) return say({ say: "connection", is: "unpaired" });
      if (status === DisconnectReason.restartRequired && Date.now() - restartedAt > RESTART_MS) {
        restartedAt = Date.now();
        void run().catch(crashed);
        return;
      }
      if (leaving) return over("closed");
      say({ say: "connection", is: "closed", status: typeof status === "number" ? status : null });
    });
  }
  void run().catch(crashed);
}
