// On a server anyone who may connect their own mailbox names the hosts (2026-12-17-35): never this machine or a private
// network, and the answer doesn't say what is there.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { liveDiscoverDeps } from "./discover.ts";
import { createEmailService } from "./service.ts";

const dirs: string[] = [];
beforeAll(() => { vi.stubEnv("DMZ_MODE", "server"); });
afterAll(() => { vi.unstubAllEnvs(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const NOWHERE = { fetchText: async () => null, mx: async () => [], srv: async () => [], cname: async () => [], reverse: async () => [] };
const service = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-mail-hosts-")); dirs.push(dir); return createEmailService({ dataDir: dir, discover: NOWHERE }); };
const HERE = ["127.0.0.1", "localhost", "10.0.0.5", "192.168.1.1", "169.254.169.254"];
/** A name that resolves nowhere (RFC 2606). */
const MISSING = "mail.does-not-exist.invalid";

describe("a mail server named on a server", () => {
  it("is never this machine or a private network, for reading", async () => {
    const answers = [];
    for (const host of [...HERE, MISSING]) {
      const answer = await service().connect({ address: "me@shop.example", password: "p4ssword-123", imapHost: host, smtpHost: host });
      expect(answer.ok, host).toBe(false);
      answers.push((answer as { error: string }).error);
    }
    expect(new Set(answers), "one answer whether the name leads there or nowhere").toHaveLength(1);
  });

  it("is never one for sending or for the test message, with the same answer", async () => {
    const email = service();
    email.store.put({ address: "me@shop.example", username: "me@shop.example", password: "p4ssword-123", imap: { host: "imap.shop.example", port: 993, secure: true }, smtp: { host: "127.0.0.1", port: 25, secure: false }, connectedAt: 1 });
    const answers = [];
    for (const host of [...HERE, MISSING]) {
      const answer = await email.checkOutgoing("me@shop.example", { smtpHost: host, smtpPort: 465, smtpSecurity: "tls" });
      expect(answer.ok, host).toBe(false);
      answers.push((answer as { error: string }).error);
    }
    expect(new Set(answers)).toHaveLength(1);
    expect(await email.sendTest("me@shop.example")).toMatchObject({ ok: false });
  });

  it("finds no settings at an address of this machine or a private network", async () => {
    for (const host of HERE) expect(await liveDiscoverDeps().fetchText(`https://${host}/mail/config-v1.1.xml`), host).toBeNull();
  });
});
