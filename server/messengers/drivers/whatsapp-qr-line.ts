// The thread of the WhatsApp connection: the only place that runs the library. Whatever breaks here breaks one channel.
import type { MessagePort } from "node:worker_threads";
import {
  DEFAULT_CONNECTION_CONFIG, decodeMessageNode, getBinaryNodeChildren, isJidBroadcast, isJidGroup, isJidNewsletter, makeWASocket, proto, unpadRandomMax16,
  type BinaryNode, type SocketConfig,
} from "baileys";

import type { LineAnswer, LineAsks, LineOrder, LineOver, LineSays } from "./whatsapp-qr-link.ts";
import { createWhatsAppAgent } from "./whatsapp-qr-net.ts";
import { createAsker, openSession, withJournal, type Opened } from "./whatsapp-qr-store.ts";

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
export function startLine(port: MessagePort, fake?: Pick<SocketConfig, "waWebSocketUrl" | "noiseCertificateRoot"> & { answerMs?: number }): void {
  const say = (what: LineSays) => port.postMessage(what);
  /** Ends the thread as it stands, with nothing more said to WhatsApp. */
  const over = (why: LineOver): void => { say({ say: "over", why }); process.exit(); };
  const { ask, answered } = createAsker((message: LineAsks) => port.postMessage(message), over, fake?.answerMs);
  let leave = (): void => over("closed");
  port.on("message", (message: LineAnswer | LineOrder) => { if ("do" in message) leave(); else answered(message); });

  async function run(): Promise<void> {
    const { creds, keys, save } = await openSession(ask);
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
      markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
      // Let go before they are opened.
      shouldIgnoreJid: (jid) => Boolean(isJidGroup(jid) || isJidBroadcast(jid) || isJidNewsletter(jid)),
    });
    leave = () => { void socket.end(undefined).finally(() => over("closed")); };
    // Before the library's own listener, which starts to open the message in the same turn.
    socket.ws.prependListener("CB:message", (node: BinaryNode) => {
      for (const { content } of getBinaryNodeChildren(node, "enc")) if (content instanceof Uint8Array) carriers.set(content, node);
    });
    socket.ev.on("creds.update", () => { void save(); });
    socket.ev.on("connection.update", ({ connection, lastDisconnect }) => {
      if (connection === "open") say({ say: "connection", is: "open" });
      if (connection === "close") {
        const status = (lastDisconnect?.error as { output?: { statusCode?: unknown } } | undefined)?.output?.statusCode;
        say({ say: "connection", is: "closed", status: typeof status === "number" ? status : null });
      }
    });
  }
  void run().catch(() => over("crashed"));
}
