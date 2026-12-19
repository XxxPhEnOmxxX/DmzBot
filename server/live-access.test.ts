// Every way a call start reaches the server, through the sign-in gate and then the Azure limit, as the server runs them.
import type { IncomingMessage } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { azureLiveCallRefusal, elevenLabsLiveCallRefusal, fishLiveCallRefusal, geminiLiveCallRefusal, LIVE_AZURE_REFUSAL, LIVE_ELEVENLABS_REFUSAL, LIVE_FISH_REFUSAL, LIVE_GEMINI_REFUSAL, liveScopeRefusal } from "./live-access.ts";
import { createSessionShell, type SessionRecord } from "./identity/session-record.ts";
import { IDENTITY_SESSION_COOKIE } from "./identity/server-mode.ts";
import { createIdentityGate, createSession } from "./identity/sessions.ts";
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { requiredScope, resolveRequestAuth, type RequestAuth } from "./request-auth.ts";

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

interface Place { othersOnLoopback?: boolean; provider?: "azure" | "openai" | "fish" | "gemini" | "elevenlabs" }

/** A request from this machine that holds no session: server mode refuses it at the gate (its 401 is below), so the Live rule is only ever reached with the
 * loopback auth built by hand, which the rule still judges for production callers (the CLI's service trust, an operator's owner trust). */
const HERE = (trust?: "service"): RequestAuth => ({ kind: "loopback", scopes: ["admin", "client"], ...(trust ? { trust } : {}) });

/** The Live rule's own answer for a caller already admitted: "gets a call", or the limit the person reads. */
function limit(auth: RequestAuth, place: Place = {}): string {
  const refuse = place.provider === "fish" ? fishLiveCallRefusal : place.provider === "gemini" ? geminiLiveCallRefusal
    : place.provider === "elevenlabs" ? elevenLabsLiveCallRefusal : azureLiveCallRefusal;
  const refusal = refuse(auth, { othersOnLoopback: place.othersOnLoopback ?? false });
  return refusal ? `limit: ${refusal}` : "gets a call";
}

/** "gets a call", or the words the person reads and who said them. */
function verdict(headers: Record<string, string>, place: Place = {}): string {
  const { auth, status, error } = resolveRequestAuth({ headers, method: "POST" } as unknown as IncomingMessage, {
    sessions, ...(signedIn.has(headers) ? { identity: createIdentityGate(identity.db) } : {}), cookieName: COOKIE, streamPath: "/api/events", url: new URL(LIVE, "http://x"),
    scopeRefusal: (method, path) => liveScopeRefusal({ live: { provider: place.provider ?? "azure" } }, method, path),
  });
  if (!auth) return `sign-in gate ${status}: ${error}`;
  return limit(auth, place);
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
  describe("from this machine, with no session", () => {
    it("is stopped at the sign-in gate, which any bot's shell on this machine would meet too", () => {
      expect(verdict(LOCAL)).toMatch(/^sign-in gate 401: /);
      expect(verdict({ ...LOCAL, "x-dmzbot-desktop-owner": "desktop-secret" })).toMatch(/^sign-in gate 401: /);
    });
  });

  describe("on a server one person uses", () => {
    it("goes to the owner, locally or signed in", () => {
      expect(limit(HERE())).toBe(CALL);
      expect(verdict(person("owner"))).toBe(CALL);
    });
  });

  describe("on a self-hosted server others use too", () => {
    const place = { othersOnLoopback: true };
    it("goes to an admin's session", () => {
      expect(verdict(person("admin"), place)).toBe(CALL);
    });
    it("is refused to a member, and to a local request, which may be any bot's shell", () => {
      expect(verdict(person("member"), place)).toBe(AT_LIMIT);
      expect(limit(HERE(), place)).toBe(AT_LIMIT);
    });
  });

  describe("on a person's own Cloud", () => {
    it("goes to the owner's session, and is refused to a bot's shell", () => {
      expect(verdict(person("admin"), { othersOnLoopback: true })).toBe(CALL);
      expect(limit(HERE("service"))).toBe(AT_LIMIT);
    });
  });

  describe("on a Team Cloud", () => {
    const place = { othersOnLoopback: true };
    it("goes to a Super admin and an Admin", () => {
      expect(verdict(person("owner"), place)).toBe(CALL);
      expect(verdict(person("admin"), place)).toBe(CALL);
    });
    it("is refused in plain words to a User", () => {
      expect(verdict(person("member"), place)).toBe(AT_LIMIT);
    });
    it("is refused to a bot's shell", () => {
      expect(limit(HERE("service"), place)).toBe(AT_LIMIT);
    });
  });

  describe("on a shared company workspace", () => {
    const place = { othersOnLoopback: true };
    it("is refused to a local request, even where an operator made loopback the owner", () => {
      expect(limit(HERE("service"), place)).toBe(AT_LIMIT);
      expect(limit(HERE(), place)).toBe(AT_LIMIT);
    });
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
      expect(verdict({ ...REMOTE, origin: "https://abc.example.page" })).toMatch(/^sign-in gate 401: unauthorized: sign in to this server/);
    });
  });

  it("is refused to a caller the rule does not recognise", () => {
    const unknown = { kind: "something-new", scopes: ["admin", "client"] } as unknown as RequestAuth;
    expect(azureLiveCallRefusal(unknown, { othersOnLoopback: false })).toBe(LIVE_AZURE_REFUSAL);
  });

  it("is refused to a session marked a team User even if its scopes say admin", () => {
    const session = { id: "s", teamRole: "member", scopes: ["admin", "client"] } as unknown as SessionRecord;
    const auth: RequestAuth = { kind: "session", session, via: "bearer", scopes: session.scopes };
    expect(azureLiveCallRefusal(auth, { othersOnLoopback: false })).toBe(LIVE_AZURE_REFUSAL);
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
  it("change no one's scope: every Live route stays closed to a client session", () => {
    for (const [method, path] of [["POST", LIVE], ["POST", "/api/live/call/end"], ["GET", "/api/live/call"], ["PATCH", "/api/live/settings"], ["POST", "/api/live/device-revoked"], ["POST", "/api/live/relay"]] as const) {
      expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
    }
  });
});

describe("a Fish Audio Live call", () => {
  const FISH = { provider: "fish" as const };
  const TEAM = { ...FISH, othersOnLoopback: true };

  it("goes to the owner and a team admin, as on Azure", () => {
    expect(limit(HERE(), FISH)).toBe(CALL);
    expect(verdict(person("admin"), FISH)).toBe(CALL);
    expect(verdict(person("admin"), TEAM)).toBe(CALL);
  });

  it("goes to any signed-in person (the client gets a session of that call alone), and is refused in its own words to a local request others share", () => {
    expect(verdict(person("member"), FISH)).toBe(CALL);
    expect(verdict(person("member"), TEAM)).toBe(CALL);
    expect(limit(HERE(), { ...FISH, othersOnLoopback: true })).toBe(`limit: ${LIVE_FISH_REFUSAL}`);
    const unknown = { kind: "something-new", scopes: ["admin", "client"] } as unknown as RequestAuth;
    expect(fishLiveCallRefusal(unknown, { othersOnLoopback: false })).toBe(LIVE_FISH_REFUSAL);
  });
});

describe("a Gemini Live call", () => {
  const GEMINI = { provider: "gemini" as const };
  const TEAM = { ...GEMINI, othersOnLoopback: true };

  it("goes to the owner and a team admin, as on Fish Audio", () => {
    expect(limit(HERE(), GEMINI)).toBe(CALL);
    expect(verdict(person("admin"), GEMINI)).toBe(CALL);
    expect(verdict(person("admin"), TEAM)).toBe(CALL);
  });

  it("goes to any signed-in person, and is refused in its own words to a local request others share", () => {
    expect(verdict(person("member"), GEMINI)).toBe(CALL);
    expect(verdict(person("member"), TEAM)).toBe(CALL);
    expect(limit(HERE(), { ...GEMINI, othersOnLoopback: true })).toBe(`limit: ${LIVE_GEMINI_REFUSAL}`);
  });
});

describe("an ElevenLabs Live call", () => {
  const ELEVENLABS = { provider: "elevenlabs" as const };
  const TEAM = { ...ELEVENLABS, othersOnLoopback: true };

  it("goes to the owner and a team admin, as on Fish Audio", () => {
    expect(limit(HERE(), ELEVENLABS)).toBe(CALL);
    expect(verdict(person("admin"), ELEVENLABS)).toBe(CALL);
    expect(verdict(person("admin"), TEAM)).toBe(CALL);
  });

  it("goes to any signed-in person, and is refused in its own words to a local request others share", () => {
    expect(verdict(person("member"), ELEVENLABS)).toBe(CALL);
    expect(verdict(person("member"), TEAM)).toBe(CALL);
    expect(limit(HERE(), { ...ELEVENLABS, othersOnLoopback: true })).toBe(`limit: ${LIVE_ELEVENLABS_REFUSAL}`);
  });
});
