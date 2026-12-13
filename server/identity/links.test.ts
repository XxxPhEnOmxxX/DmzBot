import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";

import { removeTempDir } from "../testing/cleanup.ts";
import { openIdentityDb } from "./db.ts";
import { checkLink, consumeLink, issueLink, LINK_TTL_MS, linkUrl } from "./links.ts";
import { createPerson } from "./people.ts";

let dir: string;
let db: DatabaseSync;
let person: string;
const NOW = 1_000_000_000;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-links-"));
  db = openIdentityDb(dir);
  person = createPerson(db, { email: "ana@example.test", profileId: "member", state: "active" }, "system").id;
});
afterEach(async () => {
  db.close();
  await removeTempDir(dir);
});
const issue = (kind: "invite" | "reset" = "reset", now = NOW) => issueLink(db, { kind, personId: person, createdBy: "cli" }, now);

describe("one-use links", () => {
  it("has the lifetimes of the spec", () => {
    expect(LINK_TTL_MS).toEqual({ invite: 72 * 3_600_000, reset: 30 * 60_000, unlock: 15 * 60_000, "email-confirm": 30 * 60_000, setup: 3_600_000 });
  });

  it("keeps only the hash of a 32-byte token", () => {
    const { token } = issue();
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    const rows = JSON.stringify(db.prepare("SELECT * FROM links").all());
    expect(rows).not.toContain(token);
    expect(rows).toContain(createHash("sha256").update(token).digest("hex"));
  });

  it("checks without consuming, and only for its own kind", () => {
    const { token } = issue();
    expect(checkLink(db, token, "reset", NOW)).toMatchObject({ personId: person });
    expect(checkLink(db, token, "reset", NOW)).not.toBeNull();
    expect(checkLink(db, token, "invite", NOW)).toBeNull();
    expect(checkLink(db, "other", "reset", NOW)).toBeNull();
  });

  it("is used once, however many connections try", () => {
    const { token } = issue();
    const other = openIdentityDb(dir);
    const results = [consumeLink(db, token, "reset", NOW), consumeLink(other, token, "reset", NOW), consumeLink(db, token, "reset", NOW)];
    other.close();
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(checkLink(db, token, "reset", NOW)).toBeNull();
  });

  it("refuses an expired link", () => {
    const { token, expiresAt } = issue();
    expect(expiresAt).toBe(NOW + LINK_TTL_MS.reset);
    expect(checkLink(db, token, "reset", expiresAt)).toBeNull();
    expect(consumeLink(db, token, "reset", expiresAt)).toBeNull();
  });

  it("replaces the previous link of the same kind for the person", () => {
    const first = issue();
    const invite = issue("invite");
    const second = issue();
    expect(checkLink(db, first.token, "reset", NOW)).toBeNull();
    expect(checkLink(db, second.token, "reset", NOW)).not.toBeNull();
    expect(checkLink(db, invite.token, "invite", NOW)).not.toBeNull();
  });

  it("puts the token in the fragment", () => {
    for (const [kind, path] of [["invite", "convite"], ["reset", "redefinir"], ["unlock", "desbloquear"], ["setup", "configurar"], ["email-confirm", "confirmar"]] as const) {
      expect(linkUrl("https://dmz.example.test/", kind, "tok")).toBe(`https://dmz.example.test/${path}#tok`);
    }
  });
});
