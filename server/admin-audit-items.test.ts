import { describe, expect, it } from "vitest";

import { cardVaultRow, itemAuditRows, itemChangeOf, vaultAuditItem, vaultIds } from "./admin-audit-items.ts";

const change = (method: string, path: string) => itemChangeOf(method, path)!;

describe("which requests change the Vault or a bot's setup", () => {
  it.each([
    ["POST", "/api/vault/secrets", "secret.create"],
    ["PATCH", "/api/vault/secrets/s1", "secret.update"],
    ["DELETE", "/api/vault/secrets/s1", "secret.delete"],
    ["POST", "/api/logins", "login.create"],
    ["PATCH", "/api/logins/l1", "login.update"],
    ["DELETE", "/api/logins/l1", "login.delete"],
    ["POST", "/api/logins/1password", "password-manager.connect"],
    ["DELETE", "/api/logins/1password", "password-manager.disconnect"],
    ["PATCH", "/api/logins/1password/vaults/v1", "password-manager.update"],
    ["PATCH", "/api/logins/1password/items/v1/i1", "password-manager.update"],
    ["PUT", "/api/logins/1password/items", "password-manager.update"],
    ["POST", "/api/logins/bitwarden", "password-manager.connect"],
    ["DELETE", "/api/logins/bitwarden-secrets", "password-manager.disconnect"],
    ["PUT", "/api/bots/b1/memory", "memory.update"],
    ["PUT", "/api/bots/b1/memory/file", "memory.update"],
    ["DELETE", "/api/bots/b1/memory/file", "memory.delete"],
    ["POST", "/api/bots/b1/memory/journal/j1/revert", "memory.update"],
    ["POST", "/api/bots/b1/memory/tidy", "memory.update"],
    ["POST", "/api/bots/b1/soul/apply-file", "instructions.update"],
    ["POST", "/api/bots/b1/soul/discard-file", "instructions.update"],
    ["POST", "/api/bots/b1/history/rollback", "instructions.update"],
    ["POST", "/api/bots/b1/skills", "skill.create"],
    ["POST", "/api/bots/b1/skill-template", "skill.create"],
    ["PATCH", "/api/bots/b1/skills/notes", "skill.update"],
    ["POST", "/api/bots/b1/skills/notes/restore", "skill.restore"],
    ["POST", "/api/bots/b1/skills/notes/all-bots", "skill.update"],
    ["DELETE", "/api/bots/b1/skills/notes/all-bots", "skill.delete"],
    ["DELETE", "/api/bots/b1/skills/notes", "skill.delete"],
    ["PUT", "/api/bots/b1/skills-library", "skill.update"],
    ["DELETE", "/api/bots/b1/skills-library/notes", "skill.delete"],
    ["POST", "/api/skills-library", "library-skill.create"],
    ["PATCH", "/api/skills-library/notes", "library-skill.update"],
    ["POST", "/api/team-memory", "team-memory.create"],
    ["PATCH", "/api/team-memory/e1", "team-memory.update"],
    ["DELETE", "/api/team-memory/e1", "team-memory.delete"],
    ["POST", "/api/groups/g1/memory/b1/tidy", "memory.update"],
    ["POST", "/api/groups/g1/memory/b1/journal/j1/revert", "memory.update"],
  ])("%s %s is %s", (method, path, action) => {
    const found = change(method, path);
    expect(found.on === "bot" ? found.action : `${found.kind}.${found.verb}`).toBe(action);
  });

  it.each([
    ["GET", "/api/vault"],
    ["DELETE", "/api/vault/logins/l1"],
    ["POST", "/api/logins/1password/check"],
    ["POST", "/api/logins/1password/refresh"],
    ["POST", "/api/logins/bitwarden/refresh"],
    ["PUT", "/api/bots/b1/memory/mine/file"],
    ["PUT", "/api/bots/b1/memory/thread/t1"],
    ["GET", "/api/groups/g1/memory/b1/journal"],
    ["GET", "/api/skills-library/notes"],
    ["GET", "/api/team-memory"],
  ])("%s %s is not one", (method, path) => {
    expect(itemChangeOf(method, path)).toBeNull();
  });
});

describe("what the row of such a change holds", () => {
  const VALUE = "sk_fixture-value-31415926";

  it("names a secret and the fields that changed, never a value", () => {
    const rows = itemAuditRows(change("PATCH", "/api/vault/secrets/s1"), {
      before: { id: "s1", name: "Stripe" }, url: "/api/vault/secrets/s1",
      body: { name: "Stripe live", value: VALUE, extra: VALUE }, answered: { secret: { id: "s1", name: "Stripe live" } },
    });
    expect(rows).toEqual([{ category: "config", action: "secret.update", target: { kind: "secret", id: "s1", name: "Stripe live" }, changed: ["name", "value"] }]);
    expect(JSON.stringify(rows)).not.toContain("31415926");
  });

  it("names a new login by its site and a deleted one by what it was", () => {
    expect(itemAuditRows(change("POST", "/api/logins"), {
      url: "/api/logins", body: { site: "example.com", password: VALUE }, answered: { login: { id: "l1", site: "example.com", username: "alice" } },
    })).toEqual([{ category: "config", action: "login.create", target: { kind: "login", id: "l1", name: "example.com" } }]);
    expect(itemAuditRows(change("DELETE", "/api/logins/l1"), { before: { id: "l1", name: "example.com" }, url: "/api/logins/l1" }))
      .toEqual([{ category: "config", action: "login.delete", target: { kind: "login", id: "l1", name: "example.com" } }]);
  });

  it("leaves a person's own secret or login out", () => {
    for (const [method, path] of [["PATCH", "/api/vault/secrets/s1"], ["DELETE", "/api/vault/secrets/s1"], ["PATCH", "/api/logins/l1"], ["DELETE", "/api/logins/l1"]] as const) {
      expect(itemAuditRows(change(method, path), { before: { id: "s1", name: "Mine", own: true }, url: path, body: { value: VALUE } })).toEqual([]);
    }
  });

  it("never carries a password manager's token or password", () => {
    const rows = itemAuditRows(change("POST", "/api/logins/bitwarden"), { url: "/api/logins/bitwarden", body: { clientSecret: VALUE, password: VALUE }, answered: {} });
    expect(rows).toEqual([{ category: "config", action: "password-manager.connect", target: { kind: "password-manager", id: "bitwarden", name: "Bitwarden" } }]);
  });

  it("names the bot and the memory file or skill, never their text", () => {
    const target = { kind: "bot", id: "b1", name: "Wren" };
    const facts = { botName: "Wren", body: { path: "memory/notes.md", text: VALUE }, answered: { ok: true, text: VALUE } };
    expect(itemAuditRows(change("PUT", "/api/bots/b1/memory/file"), { ...facts, url: "/api/bots/b1/memory/file" }))
      .toEqual([{ category: "bot", action: "memory.update", target, changed: ["memory/notes.md"] }]);
    expect(itemAuditRows(change("DELETE", "/api/bots/b1/memory/file"), { botName: "Wren", url: "/api/bots/b1/memory/file?path=memory%2Fnotes.md" }))
      .toEqual([{ category: "bot", action: "memory.delete", target, changed: ["memory/notes.md"] }]);
    expect(itemAuditRows(change("POST", "/api/bots/b1/skill-template"), { botName: "Wren", url: "/x", body: { name: "notes", text: VALUE }, answered: { installed: { name: "notes" } } }))
      .toEqual([{ category: "bot", action: "skill.create", target, changed: ["notes"] }]);
    expect(itemAuditRows(change("POST", "/api/bots/b1/soul/apply-file"), { botName: "Wren", url: "/x", answered: { bot: { soul: VALUE } } }))
      .toEqual([{ category: "bot", action: "instructions.update", target, changed: ["soul"] }]);
  });

  it("finds an item as the caller sees it, marked when it is theirs", () => {
    const store = {
      listSecrets: () => [{ id: "s1", name: "Stripe", own: true as const }],
      list: () => [{ id: "l1", site: "example.com" }],
    };
    const reader = { person: "p", team: true };
    expect(vaultAuditItem(change("DELETE", "/api/vault/secrets/s1"), store as never, reader)).toEqual({ id: "s1", name: "Stripe", own: true });
    expect(vaultAuditItem(change("DELETE", "/api/logins/l1"), store as never, reader)).toEqual({ id: "l1", name: "example.com" });
  });

  it("calls a create that replaced an item an update", () => {
    const store = { listSecrets: () => [{ id: "s1", name: "Stripe" }], list: () => [{ id: "l1", site: "example.com" }] };
    const reader = { person: null, team: true };
    for (const [path, kind, saved] of [["/api/vault/secrets", "secret", { id: "s1", name: "Stripe" }], ["/api/logins", "login", { id: "l1", site: "example.com" }]] as const) {
      const existing = vaultIds(change("POST", path), store as never, reader);
      expect(itemAuditRows(change("POST", path), { url: path, existing, body: { value: VALUE }, answered: { [kind]: saved } })[0]!.action).toBe(`${kind}.update`);
      expect(itemAuditRows(change("POST", path), { url: path, existing, answered: { [kind]: { ...saved, id: "new" } } })[0]!.action).toBe(`${kind}.create`);
    }
  });

  it("leaves out a login a person creates for themselves", () => {
    expect(itemAuditRows(change("POST", "/api/logins"), { url: "/api/logins", answered: { login: { id: "l1", site: "example.com", own: true } } })).toEqual([]);
  });

  it("names a library skill and what changed, never its text", () => {
    expect(itemAuditRows(change("POST", "/api/skills-library"), { url: "/api/skills-library", body: { text: VALUE }, answered: { skill: { name: "notes", instructions: VALUE } } }))
      .toEqual([{ category: "config", action: "library-skill.create", target: { kind: "library-skill", id: "notes", name: "notes" } }]);
    expect(itemAuditRows(change("PATCH", "/api/skills-library/notes"), { url: "/api/skills-library/notes", body: { everyBot: true, extra: VALUE }, answered: {} }))
      .toEqual([{ category: "config", action: "library-skill.update", target: { kind: "library-skill", id: "notes", name: "notes" }, changed: ["everyBot"] }]);
  });

  it("keeps the old name of a library skill beside the new one when it is renamed", () => {
    expect(itemAuditRows(change("PATCH", "/api/skills-library/notes"), { url: "/x", body: { rename: "minutes", sha256: "f" }, answered: { skill: { name: "minutes" } } }))
      .toEqual([{ category: "config", action: "library-skill.update", target: { kind: "library-skill", id: "notes", name: "minutes" }, changed: ["rename"] }]);
  });

  it("names a team memory change by its group and fields, never its text", () => {
    expect(itemAuditRows(change("POST", "/api/team-memory"), { url: "/api/team-memory?unit=u1", unitName: "Sales", body: { name: VALUE, detail: VALUE }, answered: {} }))
      .toEqual([{ category: "config", action: "team-memory.create", target: { kind: "team-memory", name: "Sales" } }]);
    expect(itemAuditRows(change("PATCH", "/api/team-memory/e1"), { url: "/x", body: { detail: VALUE, expectedRevision: "r" }, answered: {} }))
      .toEqual([{ category: "config", action: "team-memory.update", target: { kind: "team-memory", id: "e1" }, changed: ["detail"] }]);
  });

  it("names the room beside the bot whose room memory changed", () => {
    expect(itemAuditRows(change("POST", "/api/groups/g1/memory/b1/tidy"), { url: "/x", botName: "Wren", roomName: "Ops", answered: {} }))
      .toEqual([{ category: "bot", action: "memory.update", target: { kind: "bot", id: "b1", name: "Wren" }, changed: ["Ops"] }]);
  });

  it("builds the row of a secret or login saved from a card", () => {
    expect(cardVaultRow({ kind: "secret", verb: "create", id: "s1", name: "Stripe" }))
      .toEqual({ category: "config", action: "secret.create", target: { kind: "secret", id: "s1", name: "Stripe" } });
    expect(cardVaultRow({ kind: "login", verb: "update", id: "l1", name: "example.com", changed: ["bots"] }))
      .toEqual({ category: "config", action: "login.update", target: { kind: "login", id: "l1", name: "example.com" }, changed: ["bots"] });
  });
});
