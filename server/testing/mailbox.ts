// A loopback mail server for a server under test that sends sign-in codes (OMB_SIGNIN_SMTP_URL): no TLS and no login,
// as a mail relay on the same machine. `clockPreload` lets the test move that server's clock past the wait between two
// codes to one address; the server must be spawned with an "ipc" stdio entry.
import type { ChildProcess } from "node:child_process";
import { createServer, type Socket } from "node:net";

import { SIGNIN_CODE_RESEND_MS } from "../sign-in-mail.ts";

export interface Mailbox {
  url: string;
  /** Every message, oldest first. */
  sent: Array<{ to: string; data: string }>;
  /** The code in the newest message to `email`; a code that matches none when nothing was mailed there. */
  code(email: string): string;
  close(): Promise<void>;
}

export async function startMailbox(): Promise<Mailbox> {
  const sent: Mailbox["sent"] = [];
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    let buffer = "", to = "", data: string[] | null = null;
    const say = (line: string) => socket.write(`${line}\r\n`);
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (let at = buffer.indexOf("\r\n"); at >= 0; at = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        if (data) {
          if (line === ".") {
            sent.push({ to, data: data.join("\n") });
            data = null;
            say("250 queued");
          } else data.push(line);
        } else if (/^RCPT /i.test(line)) {
          to = (/<([^>]*)>/.exec(line)?.[1] ?? "").toLowerCase();
          say("250 ok");
        } else if (/^DATA/i.test(line)) {
          data = [];
          say("354 go on");
        } else if (/^QUIT/i.test(line)) {
          say("221 bye");
          socket.end();
        } else say("250 ok");
      }
    });
    say("220 mailbox.test ESMTP");
  });
  const port = await new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)));
  return {
    url: `smtp://127.0.0.1:${port}`,
    sent,
    code: (email) => {
      const message = sent.findLast((one) => one.to === email.toLowerCase());
      const found = message && /\b(\d{4}) (\d{4})\b/.exec(message.data);
      return found ? `${found[1]}${found[2]}` : "00000000";
    },
    close: () => new Promise((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    }),
  };
}

export const clockPreload = `data:text/javascript,${encodeURIComponent(
  "const real = Date.now; let ahead = 0; Date.now = () => real() + ahead; process.on('message', (m) => { if (m?.ahead) { ahead += m.ahead; process.send?.({ moved: ahead }); } }); process.channel?.unref();",
)}`;

export async function pastResendWait(child: ChildProcess): Promise<void> {
  const moved = new Promise<void>((resolve) => {
    const listen = (message: unknown) => {
      if (!(message as { moved?: number } | null)?.moved) return;
      child.off("message", listen);
      resolve();
    };
    child.on("message", listen);
  });
  child.send({ ahead: SIGNIN_CODE_RESEND_MS + 1 });
  await moved;
}
