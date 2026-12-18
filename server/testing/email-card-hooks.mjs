// Loaded only by email-card.e2e.test.ts, via --import: IMAP and SMTP are stood in inside the server process, and unlike
// fake-mail-hooks.mjs this one refuses every password but the one hashed in DMZ_TEST_MAIL_PASSWORD_SHA256 (a hash, so no env dump holds the password), the way a real server does, so a card
// can be answered wrongly first. DMZ_TEST_MAIL_LOG gets one JSON line per attempt: the outcome, never the password.
import { registerHooks } from "node:module";

const SHA = `import { createHash } from "node:crypto"; const sha = (text) => createHash("sha256").update(String(text)).digest("hex");`;
const FAKES = {
  "dmz-test:imapflow": `
    ${SHA}
    import { appendFileSync } from "node:fs";
    export class ImapFlow {
      constructor(options) { this.auth = options.auth; this.capabilities = new Map([["MOVE", true], ["UIDPLUS", true]]); this.enabled = new Set(); this.mailbox = { exists: 0 }; }
      on() {}
      async connect() {
        const ok = sha(this.auth.pass) === process.env.DMZ_TEST_MAIL_PASSWORD_SHA256;
        appendFileSync(process.env.DMZ_TEST_MAIL_LOG, JSON.stringify({ imap: this.auth.user, ok }) + "\\n");
        if (!ok) throw Object.assign(new Error("Invalid credentials"), { authenticationFailed: true });
      }
      async list() { return [{ path: "INBOX" }]; }
      async getMailboxLock() { return { release() {} }; }
      async logout() {}
      close() {}
    }`,
  "dmz-test:nodemailer": `
    export const createTransport = () => ({ async sendMail({ envelope }) { return { messageId: "<1@fake>", accepted: envelope.to, rejected: [] }; }, close() {} });
    export default { createTransport };`,
  "dmz-test:smtp-connection": `
    ${SHA}
    export default class SMTPConnection {
      secure = true; allowsAuth = true;
      on() {} once() {} removeListener() {} close() {}
      connect(done) { done(); }
      login(auth, done) { sha(auth.pass) === process.env.DMZ_TEST_MAIL_PASSWORD_SHA256 ? done() : done(Object.assign(new Error("Invalid login"), { code: "EAUTH" })); }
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
