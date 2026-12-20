import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { USER_ERROR } from "./user-errors.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Refusals the pairing, desktop-app and local-computer modes used to send. The product is the server and the web now, and
 * no production code of the server produces them, by key, by template or by the English a module words by itself (2026-12-14-26, 7-C4). */
const RETIRED_CODES = [
  "serverError.computer.desktopOnly",
  "serverError.computer.permissionsThenRestart",
  "serverError.computer.notReadyDetail",
  "serverError.computer.notReadyMacPermission",
  "serverError.computer.systemUnsupported",
  "serverError.computer.aiUnsupported",
  "serverError.auth.invalidCompanion",
  "serverError.auth.desktopOrPaired",
  "serverError.auth.sharedServerServiceOnly",
  "serverError.auth.proxyPair",
  "serverError.auth.loopbackPair",
  "serverError.pair.codeWrong",
  "serverError.pair.tooMany",
  "serverError.pair.linkExpired",
  "serverError.email.invalid",
  "serverError.email.codeFormat",
  "serverError.email.tooMany",
  "serverError.email.codeWrong",
  "serverError.email.notAllowed",
  "serverError.email.unavailable",
  "serverError.email.notSetUp",
  "serverError.signIn.tooMany",
  "serverError.cloud.personal",
  "serverError.chat.savingCredential",
  "serverError.team.personalMove",
  "serverError.team.sessionEnded",
  "serverError.team.noSuchPhone",
  "serverError.department.stopBots",
  "serverError.place.unsupported",
  "serverError.place.asleep",
  "serverError.place.offline",
  "serverError.place.signIn",
  "serverError.place.unsupportedAt",
  "serverError.place.signInAt",
  "serverError.owner.choose",
  "serverError.owner.unassignedChiefConflict",
  "serverError.phone.list",
  "serverError.phone.remove",
  "serverError.backup.recursiveLink",
  "serverError.backup.tooLargeData",
  "serverError.backup.legacyBursts",
  "serverError.approval.allThreads",
  "serverError.approval.pending",
  "serverError.approval.provider",
  "serverError.secret.savingFromPhone",
  "serverError.card.cloudOwnerOnly",
  "serverError.secret.credentialSavingFromPhone",
  "serverError.share.ownBot",
  "serverError.share.alreadyTeam",
  "serverError.share.notYours",
  "serverError.share.alreadyWith",
  "serverError.share.routine",
  "serverError.teamMemory.outside",
  "serverError.teamMemory.empty",
  "serverError.teamMemory.notYours",
  "serverError.mailbox.adminOnly",
  "serverError.agents.unbrokeredKey",
  "serverError.agents.subscriptionLogin",
  "serverError.agents.actsAsOwner",
] as const;

const SCANNED = ["server", "shared", "packages/phone-protocol/src", "scripts"];
const SOURCE = /\.(?:ts|tsx|mts|js|mjs)$/;
const NOT_PRODUCTION = /\.(?:test|spec|e2e\.test|node-test)\.|(?:^|\/)(?:testing|fixtures|__tests__|node_modules)\//;
/** The tables that hold the codes themselves are not producers. */
const TABLE = "server/user-errors.ts";

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === "node_modules") continue;
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (SOURCE.test(path)) yield path;
  }
}

/** Code lines only: a comment may still tell the history of a retired code. */
function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => !/^\s*\/\//.test(line)).join("\n");
}

const production = SCANNED.flatMap((dir) => [...sources(join(ROOT, dir))])
  .map((path) => relative(ROOT, path))
  .filter((path) => path !== TABLE && !NOT_PRODUCTION.test(path))
  .map((path) => ({ path, text: withoutComments(readFileSync(join(ROOT, path), "utf8")) }));

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every way a file can make a `serverError.*` code: the literal, a template, or a prefix plus something. */
function producedCodes(text: string, codes: readonly string[]): string[] {
  const found = new Set<string>();
  for (const code of codes) {
    if (new RegExp(`(["'\`])${escape(code)}\\1`).test(text)) found.add(code);
  }
  for (const match of text.matchAll(/`(serverError\.[^`]*\$\{[^`]*)`/g)) {
    const pattern = new RegExp(`^${match[1]!.split(/\$\{[^}]*\}/).map(escape).join("[A-Za-z0-9_.]+")}$`);
    for (const code of codes) if (pattern.test(code)) found.add(code);
  }
  for (const match of text.matchAll(/(["'])(serverError\.[A-Za-z0-9_.]*)\1\s*\+/g)) {
    for (const code of codes) if (code.startsWith(match[2]!)) found.add(code);
  }
  return [...found];
}

describe("the refusals the retired modes sent", () => {
  it("tells a producer from a plain mention", () => {
    const code = RETIRED_CODES[0];
    expect(producedCodes(`userError("${code}")`, RETIRED_CODES)).toEqual([code]);
    expect(producedCodes(`{ errorKey: '${code}' }`, RETIRED_CODES)).toEqual([code]);
    expect(producedCodes(`const key = \`${code.slice(0, code.lastIndexOf(".") + 1)}\${name}\``, RETIRED_CODES)).toContain(code);
    expect(producedCodes(`const key = "${code.slice(0, code.lastIndexOf(".") + 1)}" + name`, RETIRED_CODES)).toContain(code);
    expect(producedCodes("userError(\"serverError.share.notTeammate\")", RETIRED_CODES)).toEqual([]);
  });

  it("are not produced by any production code of the server, by key or by template", () => {
    expect(production.length).toBeGreaterThan(200);
    const producers = production.flatMap(({ path, text }) => producedCodes(text, RETIRED_CODES).map((code) => `${path}: ${code}`));
    expect(producers).toEqual([]);
  });

  it("no longer have a line in the table, so nothing can send them again", () => {
    expect(RETIRED_CODES.filter((code) => Object.hasOwn(USER_ERROR, code))).toEqual([]);
  });

  it("are not worded in English by a module that refusalText would match to its code", () => {
    const english = RETIRED_CODES.flatMap((code) => (Object.hasOwn(USER_ERROR, code) ? [[code, USER_ERROR[code as keyof typeof USER_ERROR] as string] as const] : []));
    const worded = (text: string, line: string) => [`"${line}"`, `'${line}'`, `\`${line}\``, JSON.stringify(line)].some((quoted) => text.includes(quoted));
    const producers = production.flatMap(({ path, text }) => english.filter(([, line]) => worded(text, line)).map(([code]) => `${path}: ${code}`));
    expect(producers).toEqual([]);
  });
});
