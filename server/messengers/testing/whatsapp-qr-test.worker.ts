// The thread of the WhatsApp connection, turned to the fake. The one that ships has no way to be turned elsewhere.
import { connect } from "node:net";
import { parentPort, workerData, type MessagePort } from "node:worker_threads";

import { startLine } from "../drivers/whatsapp-qr-line.ts";
import { createWhatsAppAgent } from "../drivers/whatsapp-qr-net.ts";

export interface TestThread {
  url: string;
  root: { publicKey: Uint8Array; serial: number };
  answerMs?: number;
  /** How long each QR code is shown. */
  qrMs?: number;
  /** How long the answer to a message is waited for. */
  ackMs?: number;
  /** Where the files of WhatsApp are on this machine. */
  files?: number;
  /** Where it says how much it read of them: the connections it opened, those that ended, and the most that one of those
   * read. What the fake wrote is no measure of it: megabytes may wait in the system for a reader that will not come. */
  read?: Int32Array<SharedArrayBuffer>;
  /** How long a file that stopped coming, and a phone asked for one, are waited for. */
  fileMs?: number;
  /** What goes wrong in it. "deaf": told that a message is on disk, it does not hear. */
  wrong?: "throws" | "memory" | "deaf";
}

const { url, root, answerMs, qrMs, ackMs, files, read, fileMs, wrong } = workerData as TestThread;

function deaf(port: MessagePort): MessagePort {
  const opened = new Set<number>();
  return {
    postMessage(message: { id: number; opened?: unknown }) { if (message.opened) opened.add(message.id); port.postMessage(message); },
    on: (_event: "message", take: (message: { id: number }) => void) => port.on("message", (message) => { if (!opened.has(message.id)) take(message); }),
  } as unknown as MessagePort;
}

if (wrong === "throws") throw Object.assign(new Error("a key: SECRET-IN-AN-ERROR"), { key: "SECRET-IN-AN-ERROR" });
if (wrong === "memory") { const held: unknown[] = []; for (;;) held.push(Array.from({ length: 100_000 }, (_one, at) => ({ at }))); }
/** A name of WhatsApp that leads to a private network. */
const INSIDE = "inside.whatsapp.net";
const agent = files === undefined ? undefined : createWhatsAppAgent({
  resolve: async (host) => [{ address: host === INSIDE ? "10.0.0.7" : "157.240.1.1", family: 4 }],
  dial: () => {
    const socket = connect(files, "127.0.0.1");
    if (read) {
      Atomics.add(read, 0, 1);
      socket.once("close", () => {
        Atomics.store(read, 2, Math.max(Atomics.load(read, 2), socket.bytesRead));
        Atomics.add(read, 1, 1);
      });
    }
    return socket;
  },
});
startLine(wrong === "deaf" ? deaf(parentPort!) : parentPort!, { waWebSocketUrl: url, noiseCertificateRoot: root, ...(answerMs ? { answerMs } : {}), ...(qrMs ? { qrMs } : {}), ...(ackMs ? { ackMs } : {}), ...(agent ? { agent } : {}), ...(fileMs ? { fileMs } : {}) });
