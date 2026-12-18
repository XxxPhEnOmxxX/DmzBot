// Loaded only by email/email-people.e2e.test.ts, via --import: IMAP and SMTP are stood in inside the server process, so no
// mail leaves it and the server's own rules (which hosts it may reach, TLS) stay as they ship. DMZ_TEST_MAIL_LOG gets
// one JSON line per sign-in and per sent message: who, never the password.
import { registerHooks } from "node:module";

const NOTE = `
  import { appendFileSync } from "node:fs";
  const note = (entry) => appendFileSync(process.env.DMZ_TEST_MAIL_LOG, JSON.stringify(entry) + "\\n");
`;
const FAKES = {
  "dmz-test:imapflow": `${NOTE}
    export class ImapFlow {
      constructor(options) { this.user = options.auth.user; this.capabilities = new Map([["MOVE", true], ["UIDPLUS", true]]); this.enabled = new Set(); this.mailbox = { exists: 0 }; }
      on() {}
      async connect() { note({ imap: this.user }); }
      async list() { return [{ path: "INBOX-of-" + this.user }]; }
      async getMailboxLock() { return { release() {} }; }
      async logout() {}
      close() {}
    }`,
  "dmz-test:nodemailer": `${NOTE}
    export const createTransport = (options) => ({
      async sendMail({ envelope }) { note({ sent: options.auth.user, to: envelope.to }); return { messageId: "<1@fake>", accepted: envelope.to, rejected: [] }; },
      close() {},
    });
    export default { createTransport };`,
  "dmz-test:smtp-connection": `
    export default class SMTPConnection {
      secure = true; allowsAuth = true;
      on() {} once() {} removeListener() {} close() {}
      connect(done) { done(); }
      login(_auth, done) { done(); }
    }`,
};
const MODULES = { imapflow: "dmz-test:imapflow", nodemailer: "dmz-test:nodemailer", "nodemailer/lib/smtp-connection": "dmz-test:smtp-connection" };

registerHooks({
  resolve(specifier, context, nextResolve) {
    return MODULES[specifier] ? { url: MODULES[specifier], shortCircuit: true } : nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    return FAKES[url] ? { format: "module", shortCircuit: true, source: FAKES[url] } : nextLoad(url, context);
  },
});
