// A copy of a bot on the real server (2026-12-27-87): made by one request, it has from its first moment every limit its
// source has, and nothing whoever copies could not give. The saved records are compared field by field.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { COPY_TREATMENT } from "../bot-copy.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Saved = Record<string, unknown> & { id: string };
let server: IdentityServer, owner: string, root: string, folder: string;

const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await server.answer(method, path, cookie, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body as any;
};
const saved = (id: string) => (JSON.parse(readFileSync(join(dirname(server.dumpPath), "bots.json"), "utf8")) as Saved[]).find((bot) => bot.id === id)!;
/** Whoever makes a bot is its owner, by their key. */
const keyOf = async (cookie: string) => saved((await ok(cookie, "POST", "/api/bots", { name: "Dono", useDefaults: false })).bot.id).createdBy as string;
const make = async (patch: Record<string, unknown>, name = "Origem"): Promise<string> => {
  const { bot } = await ok(owner, "POST", "/api/bots", { name, useDefaults: false });
  if (Object.keys(patch).length) await ok(owner, "PATCH", `/api/bots/${bot.id}`, patch);
  return bot.id;
};
const copy = async (cookie: string, copyOf: string) => {
  const { bot, closed } = await ok(cookie, "POST", "/api/bots", { copyOf, name: "Cópia" });
  return { record: saved(bot.id), closed: closed as string[] | undefined };
};

const COPIER: Permission[] = ["bots.create", "bots.manage"];
const LIMITS = {
  approvalMode: "ask", toolsOff: ["web"], toolsOn: ["email"], capabilityProfile: "support", toolScope: { allow: ["native:Read"] },
  composio: true, connectorTools: { gmail: { tools: ["GMAIL_FETCH_EMAILS"] } }, connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["ca_1"] }, off: { slack: { level: "read", accounts: ["ca_9"] } } },
  mcpServers: [], outbound: { policy: "ask" }, networkAllow: ["example.com"],
  browser: false, recordBrowserSteps: true, helperModel: false, memoryEnabled: false, memoryUpkeep: false, memoryLearnAboutMe: false,
  voiceNotes: false, xResearch: false, computer: "off",
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "dmz-bot-copy-"));
  folder = join(root, "pasta");
  mkdirSync(folder);
  server = await startIdentityServer();
  owner = server.ownerCookie();
}, 120_000);
afterAll(async () => { await server?.stop(); if (root) await removeTempDir(root); });

describe("a copy of a bot", () => {
  it("has every limit its source has, field by field", async () => {
    const id = await make({ ...LIMITS, soul: "Responda curto.\n", title: "Vendas" });
    const source = saved(id);
    for (const field of Object.keys(LIMITS)) expect(source, field).toHaveProperty(field);
    const { record, closed } = await copy(owner, id);
    const compared = (bot: Saved) => Object.fromEntries(Object.keys(COPY_TREATMENT)
      .filter((field) => ["same", "trust"].includes(COPY_TREATMENT[field as keyof typeof COPY_TREATMENT]) || field in LIMITS).map((field) => [field, bot[field]]));
    expect(compared(record)).toEqual(compared(source));
    // What an app had before it was switched off goes along as it was, never as more.
    expect(record.connectorScopes).toEqual(LIMITS.connectorScopes);
    expect(record).toMatchObject({ name: "Cópia", soul: "Responda curto.\n", title: "Vendas", approvalMode: "ask", autoApprove: false });
    expect(closed).toBeUndefined();
  });

  it("gives whoever holds the trust permission the folder, the level and the tools that never ask", async () => {
    const id = await make({ approvalMode: "full", alwaysAllow: ["Bash"], cwd: folder, computer: "local" });
    const { record, closed } = await copy(owner, id);
    expect(record).toMatchObject({ approvalMode: "full", alwaysAllow: ["Bash"], cwd: folder, computer: "local" });
    expect(closed).toBeUndefined();
  });

  it("falls to the most closed where whoever copies may not give it, and says so", async () => {
    const id = await make({ approvalMode: "full", alwaysAllow: ["Bash"], cwd: folder, computer: "local", toolsOff: ["web"] });
    const { record, closed } = await copy(server.cookieFor(COPIER), id);
    expect(record).toMatchObject({ approvalMode: "ask", autoApprove: false, computer: "off", toolsOff: ["web"] });
    expect(record).not.toHaveProperty("alwaysAllow");
    expect(record).not.toHaveProperty("cwd");
    expect(closed?.sort()).toEqual(["alwaysAllow", "approvalMode", "computer", "cwd"]);
  });

  it("is connected to what its source is, less the computer for who may not trust a bot with one, and only who edits it sees that", async () => {
    const id = await make({}, "Conectado"), connections = ["web", "browser", "computer"];
    await server.restart((dataDir) => {
      const file = join(dataDir, "bots.json"), bots = JSON.parse(readFileSync(file, "utf8")) as Saved[];
      Object.assign(bots.find((bot) => bot.id === id)!, { connections });
      writeFileSync(file, JSON.stringify(bots));
    });
    expect(await copy(owner, id)).toMatchObject({ record: { connections }, closed: undefined });
    const { record, closed } = await copy(server.cookieFor(COPIER), id);
    expect(record.connections).toEqual(["web", "browser"]);
    expect(closed).toEqual(["computer"]);

    const reader = server.cookieFor(["bots.create"]);
    await ok(owner, "PUT", `/api/bots/${id}/access`, { everyone: "chat", people: {} });
    const seen = async (cookie: string) => ((await ok(cookie, "GET", "/api/bots")).bots as Saved[]).find((bot) => bot.id === id)!;
    expect((await seen(owner)).connections).toEqual(connections);
    expect(await seen(reader)).toMatchObject({ name: "Conectado" });
    expect(await seen(reader)).not.toHaveProperty("connections");
  });

  it("is shared with the same people at the same level, and never with more", async () => {
    const reader = server.cookieFor(["bots.create"]), copier = server.cookieFor(COPIER);
    const [reads, copies] = [await keyOf(reader), await keyOf(copier)];
    expect(reads).toMatch(/^p_/);
    const id = await make({});
    await ok(owner, "PUT", `/api/bots/${id}/access`, { everyone: "none", people: { [reads]: "view" } });
    const { record } = await copy(copier, id);
    expect(record.createdBy).toBe(copies);
    expect((record.access as { people: Record<string, string> }).people[reads]).toBe("view");
    expect((record.access as { everyone: string }).everyone).toBe("none");
    await ok(owner, "PUT", `/api/bots/${id}/access`, { everyone: "edit", people: {} });
    const open = (await copy(copier, id)).record;
    expect(open).toMatchObject({ access: { everyone: "none", people: {} }, visibility: { people: [copies] } });
  });

  it("keeps the usage cap and the library skills the source refused", async () => {
    const id = await make({});
    await ok(owner, "PUT", "/api/usage/caps", { bots: { [id]: { dailyTokens: 1000 } } });
    const state = join(dirname(server.dumpPath), "skill-state");
    mkdirSync(join(state, id), { recursive: true });
    writeFileSync(join(state, id, "library-opt-out.json"), JSON.stringify(["planilhas"]));
    const { record } = await copy(owner, id);
    expect((await ok(owner, "GET", "/api/usage/caps")).bots[record.id]).toEqual({ dailyTokens: 1000 });
    expect(JSON.parse(readFileSync(join(state, record.id, "library-opt-out.json"), "utf8"))).toEqual(["planilhas"]);
  });

  it("is refused without the permission to manage bots, for a bot that is not there and beside any other field", async () => {
    const id = await make({});
    const status = async (cookie: string, body: unknown) => (await server.answer("POST", "/api/bots", cookie, {}, body)).status;
    expect(await status(server.cookieFor(["bots.create"]), { copyOf: id })).toBe(403);
    expect(await status(owner, { copyOf: "nao-existe" })).toBe(404);
    expect(await status(owner, { copyOf: id, toolsOff: [] })).toBe(400);
  });
});
