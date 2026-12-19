// Every way a call start reaches the server, through the sign-in gate and then the Azure limit, as the server runs them.
import type { IncomingMessage } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { azureLiveCallRefusal, codexLiveCallRefusal, LIVE_CODEX_REFUSAL, elevenLabsLiveCallRefusal, fishLiveCallRefusal, geminiLiveCallRefusal, LIVE_AZURE_REFUSAL, LIVE_ELEVENLABS_REFUSAL, LIVE_FISH_REFUSAL, LIVE_GEMINI_REFUSAL, liveScopeRefusal } from "./live-access.ts";
import { createSessionShell, type SessionRecord } from "./identity/session-record.ts";
import { IDENTITY_SESSION_COOKIE } from "./identity/server-mode.ts";
import { createIdentityGate, createSession } from "./identity/sessions.ts";
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { resolveRequestAuth, type RequestAuth } from "./request-auth.ts";
import { routeRule } from "./testing/route-rule.ts";

const LIVE = "/api/live/session";
const COOKIE = "dmz_session_test";
const REMOTE = { host: "bots.example.com", "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" };
const LOCAL = { host: "127.0.0.1:8799" };

const sessions = createSessionShell();
let identity: ReturnType<typeof temporaryIdentity>;
/** The requests of signed-in people go through identity.db's gate; the others (this machine, the desktop app) through the shell. */
const signedIn = new WeakSet<object>();
beforeEach(() => { identity = temporaryIdentity(); owner = undefined; });
afterEach(() => identity.close());

interface Place { provider?: "azure" | "openai" | "fish" | "gemini" | "elevenlabs" }

/** "gets a call", or the words the person reads and who said them. */
function verdict(headers: Record<string, string>, place: Place = {}): string {
  const { auth, status, error } = resolveRequestAuth({ headers, method: "POST" } as unknown as IncomingMessage, {
    sessions, ...(signedIn.has(headers) ? { identity: createIdentityGate(identity.db) } : {}), cookieName: COOKIE, streamPath: "/api/events", url: new URL(LIVE, "http://x"),
    scopeRefusal: (method, path) => liveScopeRefusal({ live: { provider: place.provider ?? "azure" } }, method, path),
  });
  if (!auth) return `sign-in gate ${status}: ${error}`;
  const refuse = place.provider === "fish" ? fishLiveCallRefusal : place.provider === "gemini" ? geminiLiveCallRefusal
    : place.provider === "elevenlabs" ? elevenLabsLiveCallRefusal : azureLiveCallRefusal;
  const refusal = refuse(auth);
  return refusal ? `limit: ${refusal}` : "gets a call";
}

/** A person signed in with the given profile, asking from the server's own page: a browser's cookie, as server mode has it. */
let made = 0;
let owner: ReturnType<typeof activePerson> | undefined;
function person(role: "owner" | "admin" | "member") {
  const who = role === "owner" ? (owner ??= activePerson(identity.db, "owner@acme.test", "owner")) : activePerson(identity.db, `${role}-${made++}@acme.test`, role);
  const { token } = createSession(identity.db, { person: who, deviceId: null, verified: true });
  const headers = { ...REMOTE, cookie: `${IDENTITY_SESSION_COOKIE}=${token}`, origin: `https://${REMOTE.host}`, "sec-fetch-site": "same-origin" };
  signedIn.add(headers);
  return headers;
}
const CALL = "gets a call";
const AT_LIMIT = `limit: ${LIVE_AZURE_REFUSAL}`;

describe("an Azure Live call", () => {
  it("goes to an owner's or an admin's session", () => {
    expect(verdict(person("owner"))).toBe(CALL);
    expect(verdict(person("admin"))).toBe(CALL);
  });
  it("is refused in plain words to a member", () => {
    expect(verdict(person("member"))).toBe(AT_LIMIT);
  });
  it("is refused to a request from this machine with no sign-in", () => {
    expect(verdict(LOCAL)).toMatch(/^sign-in gate 40[13]: /);
  });

  describe("from a published or shared page", () => {
    // A published page lives on another origin, and an inline one is sandboxed (`Origin: null`).
    const riding = (origin: string) => {
      const headers = { ...person("owner"), origin };
      signedIn.add(headers);
      return headers;
    };
    it("is refused, though the browser holds an admin's cookie", () => {
      expect(verdict(riding("https://abc.example.page"))).toBe("sign-in gate 403: forbidden: cross-origin request");
      expect(verdict(riding("null"))).toBe("sign-in gate 403: forbidden: cross-origin request");
    });
    it("is refused to a signed-out browser of the server", () => {
      const headers = { ...REMOTE, origin: `https://${REMOTE.host}`, "sec-fetch-site": "same-origin" };
      signedIn.add(headers);
      expect(verdict(headers)).toMatch(/^sign-in gate 401: /);
    });
    it("is refused with no credential at all", () => {
      expect(verdict({ ...REMOTE, origin: "https://abc.example.page" })).toMatch(/^sign-in gate 40[13]: /);
    });
  });

  it("is refused to a caller the rule does not recognise", () => {
    const unknown = { kind: "something-new", scopes: ["admin", "client"] } as unknown as RequestAuth;
    expect(azureLiveCallRefusal(unknown)).toBe(LIVE_AZURE_REFUSAL);
  });

  it("is refused to a session marked a team User even if its scopes say admin", () => {
    const session = { id: "s", teamRole: "member", scopes: ["admin", "client"] } as unknown as SessionRecord;
    const auth: RequestAuth = { kind: "session", session, via: "bearer", scopes: session.scopes };
    expect(azureLiveCallRefusal(auth)).toBe(LIVE_AZURE_REFUSAL);
  });
});

describe("the words for a local session without the admin scope", () => {
  it("name the provider only for a call start, and only with Azure chosen", () => {
    expect(liveScopeRefusal({ live: { provider: "azure" } }, "post", LIVE)).toBe(LIVE_AZURE_REFUSAL);
    expect(liveScopeRefusal({ live: { provider: "azure" } }, "GET", "/api/live/call")).toBeNull();
    expect(liveScopeRefusal({ live: { provider: "azure" } }, "PATCH", "/api/live/settings")).toBeNull();
    expect(liveScopeRefusal({}, "POST", LIVE)).toBeNull();
    expect(liveScopeRefusal({ live: { provider: "fish" } }, "POST", LIVE)).toBe(LIVE_FISH_REFUSAL);
    expect(liveScopeRefusal({ live: { provider: "fish" } }, "POST", "/api/live/relay")).toBeNull();
    expect(liveScopeRefusal({ live: { provider: "gemini" } }, "POST", LIVE)).toBe(LIVE_GEMINI_REFUSAL);
    expect(liveScopeRefusal({ live: { provider: "elevenlabs" } }, "POST", LIVE)).toBe(LIVE_ELEVENLABS_REFUSAL);
  });
  it("change no one's permission: the table keeps each Live route as it is", () => {
    for (const [method, path, rule] of [["POST", LIVE, "base"], ["POST", "/api/live/call/end", "base"], ["GET", "/api/live/call", "base"], ["PATCH", "/api/live/settings", "providers.manage"],
      ["POST", "/api/live/device-revoked", "providers.manage"], ["POST", "/api/live/relay", "base"]] as const) {
      expect(routeRule(method, path), `${method} ${path}`).toBe(rule);
    }
  });
});

describe("a Fish Audio Live call", () => {
  const FISH = { provider: "fish" as const };

  it("goes to the owner and an admin, as on Azure", () => {
    expect(verdict(person("admin"), FISH)).toBe(CALL);
  });

  it("goes to any signed-in person (the client gets a session of that call alone), and is refused in its own words to a caller the rule does not recognise", () => {
    expect(verdict(person("member"), FISH)).toBe(CALL);
    const unknown = { kind: "something-new", scopes: ["admin", "client"] } as unknown as RequestAuth;
    expect(fishLiveCallRefusal(unknown)).toBe(LIVE_FISH_REFUSAL);
  });
});

describe("a Gemini Live call", () => {
  const GEMINI = { provider: "gemini" as const };

  it("goes to the owner and an admin, as on Fish Audio", () => {
    expect(verdict(person("admin"), GEMINI)).toBe(CALL);
  });

  it("goes to any signed-in person, and is refused in its own words to a caller the rule does not recognise", () => {
    expect(verdict(person("member"), GEMINI)).toBe(CALL);
    const unknown = { kind: "something-new", scopes: ["admin", "client"] } as unknown as RequestAuth;
    expect(geminiLiveCallRefusal(unknown)).toBe(LIVE_GEMINI_REFUSAL);
  });
});

describe("an ElevenLabs Live call", () => {
  const ELEVENLABS = { provider: "elevenlabs" as const };

  it("goes to the owner and an admin, as on Fish Audio", () => {
    expect(verdict(person("admin"), ELEVENLABS)).toBe(CALL);
  });

  it("goes to any signed-in person, and is refused in its own words to a caller the rule does not recognise", () => {
    expect(verdict(person("member"), ELEVENLABS)).toBe(CALL);
    const unknown = { kind: "something-new", scopes: ["admin", "client"] } as unknown as RequestAuth;
    expect(elevenLabsLiveCallRefusal(unknown)).toBe(LIVE_ELEVENLABS_REFUSAL);
  });
});

describe("the Codex Live call", () => {
  it("is refused to everyone: it needed this machine's own desktop app, which the server does not have", () => {
    expect(codexLiveCallRefusal()).toBe(LIVE_CODEX_REFUSAL);
    expect(liveScopeRefusal({ live: { provider: "codex" } } as never, "POST", LIVE)).toBe(LIVE_CODEX_REFUSAL);
  });
});
