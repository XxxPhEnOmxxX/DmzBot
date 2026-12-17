// Whose a saved login is on a server (2026-12-17-38), in the places a turn's tools do not reach: saving, "use a saved
// one", and what leaves the computer.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { loginPlace } from "../../shared/logins.ts";
import { loginFingerprints } from "../cloud-send-verify.ts";
import { createSignInVaultChoices } from "../vault/choices.ts";
import { TEAM_READER, VaultStore } from "../vault-store.ts";

const ANA = `p_${"a".repeat(22)}`, BIA = `p_${"b".repeat(22)}`;
const readerOf = (person: string | null) => ({ person, team: true });
const NONCE = "n".repeat(43);

function store() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-login-owner-"));
  const vault = new VaultStore({ dataDir });
  const save = (password: string, person?: string, bots: string[] = ["b1"]) => vault.create({ ...loginPlace("portal.test"), username: "shared@acme.test", password, source: person ? "card" : "settings", bots, ...(person ? { person } : {}) });
  return { dataDir, vault, save };
}

describe("a person's own saved login", () => {
  it("is never written over by another person's or the company's of the same account, and survives a restart", () => {
    const { dataDir, vault, save } = store();
    const company = save("company-1"), anas = save("ana-1", ANA), bias = save("bia-1", BIA);
    expect(new Set([company.id, anas.id, bias.id]).size).toBe(3);
    expect(save("ana-2", ANA).id).toBe(anas.id);
    const read = new VaultStore({ dataDir });
    expect([company.id, anas.id, bias.id].map((id) => read.get(id)!.password)).toEqual(["company-1", "ana-2", "bia-1"]);
    expect(read.list().map((one) => one.id)).toEqual([company.id]);
    expect(read.list(readerOf(ANA)).map((one) => one.id).sort()).toEqual([company.id, anas.id].sort());
    expect(read.list({ person: ANA, team: false }).map((one) => [one.id, one.own])).toEqual([[anas.id, true]]);
    expect(vault.usableFor("portal.test", "b1").map((one) => one.password)).toEqual(["company-1"]);
  });

  it("stays on this computer: Send to My Cloud compares the company's alone", () => {
    const { vault, save } = store();
    save("ana-1", ANA);
    expect(vault.changes()).toEqual([]);
    expect(loginFingerprints(NONCE, vault)).toEqual({});
    expect(vault.list(TEAM_READER)).toEqual([]);
  });

  it("is offered on a sign-in card only in a conversation that reads it", () => {
    const { vault, save } = store();
    const anas = save("ana-1", ANA, ["other"]);
    const choices = createSignInVaultChoices({ logins: vault, cardBots: (botId) => [botId], openCard: () => ({ url: "https://portal.test/login" }),
      reader: (threadId) => readerOf(threadId === "anas" ? ANA : BIA), settle: () => ({ status: 200, body: {} }) });
    expect((choices.list("b1", "anas", "m").body.choices as { id: string }[]).map((one) => one.id)).toEqual([anas.id]);
    expect(choices.list("b1", "bias", "m").body.choices).toEqual([]);
    expect(choices.use("b1", "bias", "m", anas.id).status).toBe(404);
    expect(vault.get(anas.id)!.bots).toEqual(["other"]);
  });
});
