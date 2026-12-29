// The thread of the WhatsApp connection, turned to the fake. The one that ships has no way to be turned elsewhere.
import { parentPort, workerData, type MessagePort } from "node:worker_threads";

import { startLine } from "../drivers/whatsapp-qr-line.ts";

export interface TestThread {
  url: string;
  root: { publicKey: Uint8Array; serial: number };
  answerMs?: number;
  /** How long each QR code is shown. */
  qrMs?: number;
  /** How long the answer to a message is waited for. */
  ackMs?: number;
  /** What goes wrong in it. "deaf": told that a message is on disk, it does not hear. */
  wrong?: "throws" | "memory" | "deaf";
}

const { url, root, answerMs, qrMs, ackMs, wrong } = workerData as TestThread;

function deaf(port: MessagePort): MessagePort {
  const opened = new Set<number>();
  return {
    postMessage(message: { id: number; opened?: unknown }) { if (message.opened) opened.add(message.id); port.postMessage(message); },
    on: (_event: "message", take: (message: { id: number }) => void) => port.on("message", (message) => { if (!opened.has(message.id)) take(message); }),
  } as unknown as MessagePort;
}

if (wrong === "throws") throw Object.assign(new Error("a key: SECRET-IN-AN-ERROR"), { key: "SECRET-IN-AN-ERROR" });
if (wrong === "memory") { const held: unknown[] = []; for (;;) held.push(Array.from({ length: 100_000 }, (_one, at) => ({ at }))); }
startLine(wrong === "deaf" ? deaf(parentPort!) : parentPort!, { waWebSocketUrl: url, noiseCertificateRoot: root, ...(answerMs ? { answerMs } : {}), ...(qrMs ? { qrMs } : {}), ...(ackMs ? { ackMs } : {}) });
