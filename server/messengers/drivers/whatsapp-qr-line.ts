// The thread of the WhatsApp connection: the only place that runs the library. Whatever breaks here breaks one channel.
import type { MessagePort } from "node:worker_threads";
import {
  configureSuccessfulPairing, DEFAULT_CONNECTION_CONFIG, decodeMessageNode, DisconnectReason, getBinaryNodeChild, getBinaryNodeChildren, isJidBroadcast, isJidGroup, isJidNewsletter, jidDecode, makeWASocket, proto, unpadRandomMax16,
  type AuthenticationCreds, type BinaryNode, type SocketConfig,
} from "baileys";

import type { LineAnswer, LineAsks, LineOrder, LineOver, LineSays } from "./whatsapp-qr-link.ts";
import { createWhatsAppAgent } from "./whatsapp-qr-net.ts";
import { createAsker, openSession, withJournal, type Opened } from "./whatsapp-qr-store.ts";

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

/** The fake of the tests is another address and another root of trust; the thread that ships passes neither. */
export function startLine(port: MessagePort, fake?: Pick<SocketConfig, "waWebSocketUrl" | "noiseCertificateRoot"> & { answerMs?: number; qrMs?: number }): void {
  const say = (what: LineSays) => port.postMessage(what);
  /** Ends the thread as it stands, with nothing more said to WhatsApp. */
  const over = (why: LineOver): void => { say({ say: "over", why }); process.exit(); };
  const { ask, answered } = createAsker((message: LineAsks) => port.postMessage(message), over, fake?.answerMs);
  let leave = (): void => over("closed"), phone: string | null = null, restartedAt = -Infinity;
  port.on("message", (message: LineAnswer | LineOrder) => {
    if (!("do" in message)) answered(message);
    else if (message.do === "code") ({ phone } = message);
    else leave();
  });
  const crashed = () => over("crashed");
  const tellAccount = ({ me }: Pick<AuthenticationCreds, "me">): void => {
    const lid = jidDecode(me?.lid)?.user, number = jidDecode(me?.id)?.user;
    if (!lid || !number) throw new Error("WhatsApp did not say which account this is.");
    say({ say: "account", lid, phone: number });
  };

  async function run(): Promise<void> {
    const { creds, keys, save } = await openSession(ask);
    /** Until then nothing is kept: a session half paired would open as one that WhatsApp ended. */
    let paired = creds.me !== undefined;
    if (paired) tellAccount(creds);
    /** The message each cipher came in: what opens it is not told. */
    const carriers = new WeakMap<Uint8Array, BinaryNode>();
    const describe = (ciphertext: Uint8Array, opened: Uint8Array): Opened | null => {
      const node = carriers.get(ciphertext);
      // What the account's own devices tell each other is not a message.
      if (!node || node.attrs.category === "peer") return null;
      try {
        const message = proto.Message.decode(unpadRandomMax16(opened));
        const { key, messageTimestamp, pushName } = decodeMessageNode(node, creds.me!.id, creds.me!.lid ?? "").fullMessage;
        return { conversation: key.remoteJid!, value: Buffer.from(JSON.stringify({ key, at: Number(messageTimestamp) * 1000, name: pushName, message: plainOf(message) })) };
      } catch { return null; }
    };
    const agent = fake ? undefined : createWhatsAppAgent();
    const socket = makeWASocket({
      ...(fake && { waWebSocketUrl: fake.waWebSocketUrl, noiseCertificateRoot: fake.noiseCertificateRoot }),
      auth: { creds, keys }, logger: createLogger(say), browser: ["DmzBot", "Chrome", "1.0"],
      // The three ways out the library has: one left out would go unchecked.
      agent, fetchAgent: agent, options: { agent },
      makeSignalRepository: withJournal(DEFAULT_CONNECTION_CONFIG.makeSignalRepository, describe, over),
      ...(fake?.qrMs ? { qrTimeout: fake.qrMs } : {}),
      markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
      // Let go before they are opened.
      shouldIgnoreJid: (jid) => Boolean(isJidGroup(jid) || isJidBroadcast(jid) || isJidNewsletter(jid)),
    });
    leave = () => { void socket.end(undefined).finally(() => over("closed")); };
    // Before the library's own listener, which starts to open the message in the same turn.
    socket.ws.prependListener("CB:message", (node: BinaryNode) => {
      for (const { content } of getBinaryNodeChildren(node, "enc")) if (content instanceof Uint8Array) carriers.set(content, node);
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
      if (connection === "open") say({ say: "connection", is: "open" });
      if (connection !== "close") return;
      const error = lastDisconnect?.error as { message?: string; output?: { statusCode?: unknown } } | undefined, status = error?.output?.statusCode;
      if (error?.message === NO_MORE_QR) return say({ say: "connection", is: "unpaired" });
      if (status === DisconnectReason.restartRequired && Date.now() - restartedAt > RESTART_MS) {
        restartedAt = Date.now();
        void run().catch(crashed);
        return;
      }
      say({ say: "connection", is: "closed", status: typeof status === "number" ? status : null });
    });
  }
  void run().catch(crashed);
}
