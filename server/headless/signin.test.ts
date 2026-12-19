import "../testing/scrub-ambient-dmz-env.ts";

import { describe, expect, it, vi } from "vitest";

import { inBotShell } from "./bot-shell.ts";
import { runHeadless } from "./main.ts";
import type { HeadlessIo } from "./output.ts";

function capture() {
  const out: string[] = [], err: string[] = [];
  const io: HeadlessIo = { out: (text) => out.push(text), err: (text) => err.push(text), readStdin: async () => "" };
  return { io, out, err };
}

const MY_ACCOUNT = "Your account (Sua conta)";

/** A server-mode instance as a script token sees it. */
function server(session: Record<string, unknown> | null) {
  const request = vi.fn(async (path: string) => {
    if (path === "/.well-known/dmzbot/environment") return { environmentId: "env-1", label: "Office", version: "0.2.0" };
    if (path === "/api/auth/session") {
      if (!session) throw Object.assign(new Error('DmzBot API error (401): {"error":"sign in"}'), { status: 401 });
      return session;
    }
    if (path === "/api/bots?messages=0") return { bots: [], groups: [] };
    throw Object.assign(new Error('DmzBot API error (403): {"error":"forbidden"}'), { status: 403 });
  });
  return { env: { DMZBOT_URL: "http://127.0.0.1:19999", DMZBOT_TOKEN: "dmz_tok_secret" }, request: request as any };
}

const TOKEN_SESSION = {
  kind: "session", label: "CI", scopes: ["client"], expiresAt: Date.UTC(2027, 0, 2), email: "ana@acme.test",
  person: { profile: { id: "p-member", kind: "member" } },
};

describe("the commands that signed in", () => {
  it.each([["login"], ["login", "https://bots.example.com"], ["logout"], ["use", "box"], ["servers"], ["connect", "http://127.0.0.1:1", "--out", "/tmp/x"],
    ["token"], ["token", "create", "CI", "--out", "/tmp/x"], ["token", "list"], ["token", "revoke", "s1"], ["help", "login"], ["connect", "--help"]])(
    "%s %s says where a token comes from, and exits 2", async (...argv) => {
      const words = argv.filter((word): word is string => typeof word === "string");
      const { io, out, err } = capture();
      expect(await runHeadless(words, { io, env: {} })).toBe(2);
      expect(out).toEqual([]);
      const said = err.join("\n");
      for (const part of [MY_ACCOUNT, "Script tokens (Tokens de script)", "DMZBOT_TOKEN", "--token-file"]) expect(said).toContain(part);
    });

  it("says it as one JSON document with --json", async () => {
    const { io, out } = capture();
    expect(await runHeadless(["token", "create", "CI", "--json"], { io, env: {} })).toBe(2);
    expect(JSON.parse(out[0]!)).toMatchObject({ ok: false, exitCode: 2, hint: expect.stringContaining(MY_ACCOUNT) });
  });
});

describe("whoami", () => {
  it("names the server and whose token this is: email and profile", async () => {
    const { io, out } = capture();
    expect(await runHeadless(["whoami"], { io, ...server(TOKEN_SESSION) })).toBe(0);
    expect(out.join("\n")).toBe('You are ana@acme.test (member) on "Office" (http://127.0.0.1:19999), with the token "CI" until 2027-01-02.');
    const json = capture();
    expect(await runHeadless(["whoami", "--json"], { io: json.io, ...server(TOKEN_SESSION) })).toBe(0);
    const result = JSON.parse(json.out[0]!);
    expect(result).toMatchObject({ ok: true, url: "http://127.0.0.1:19999", server: { label: "Office", environmentId: "env-1" }, email: "ana@acme.test", profile: "member" });
    expect(json.out[0]).not.toMatch(/scopes|dmz_tok_secret/);
  });

  it("without a token says where one comes from", async () => {
    const { io, err } = capture();
    const { request } = server(null);
    expect(await runHeadless(["whoami"], { io, env: { DMZBOT_URL: "http://127.0.0.1:19999" }, request })).toBe(4);
    expect(err.join("\n")).toContain(MY_ACCOUNT);
  });
});

describe("status", () => {
  it("says whose token it is, by email and profile, and never a scope", async () => {
    const human = capture();
    expect(await runHeadless(["status"], { io: human.io, ...server(TOKEN_SESSION) })).toBe(0);
    expect(human.out.join("\n")).toContain("ana@acme.test (member)");
    expect(human.out.join("\n")).not.toContain("chat only");
    const json = capture();
    expect(await runHeadless(["status", "--json"], { io: json.io, ...server(TOKEN_SESSION) })).toBe(0);
    expect(JSON.parse(json.out[0]!).session).toEqual({ kind: "session", label: "CI", email: "ana@acme.test", profile: "member", expiresAt: TOKEN_SESSION.expiresAt });
  });
});

describe("a bot's shell", () => {
  it("is told from the server's own variables", () => {
    for (const env of [{ DMZ_HOOK_TOKEN_FILE: "/tmp/x" }, { DMZ_COMMS_TOKEN: "t" }, { DMZ_ENGINE_TAG: "0123456789abcdef0123456789abcdef" }]) expect(inBotShell(env)).toBe(true);
    expect(inBotShell({ HOME: "/h", DMZ_PORT: "8799", DMZ_DATA_DIR: "/d" })).toBe(false);
  });
});
