import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { ownerTestSession, testSession } from "../testing/session.ts";

import type { SecretCards } from "../host/secret-cards.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createSecretCardRoutes, secretAnswerRefusal, type SecretAnswerContext } from "./secret-cards.ts";
import type { RouteContext } from "./table.ts";

const ADMIN = testSession({ email: "ada@example.test", permissions: ["connectors.manage"] });
const MEMBER = testSession({ email: "ada@example.test" });
const team = (owner: string | null, person: string | null): SecretAnswerContext => ({ shared: true, owner, person });

describe("who may type a secret into a card", () => {
  it("is this computer's own app, never a local service", () => {
    const desktop = { shared: false, owner: null, person: null };
    expect(secretAnswerRefusal(ownerTestSession(), desktop)).toBeNull();
    expect(secretAnswerRefusal({ kind: "turn" }, desktop)).toMatch(/local service cannot/u);
  });

  // An admin who answers an ordinary card for a member never types a member's secret.
  it("on a team, is only the person the conversation belongs to, or an admin when it names no one", () => {
    expect(secretAnswerRefusal(MEMBER, team("p:ada", "p:ada"))).toBeNull();
    expect(secretAnswerRefusal(MEMBER, team("p:ada", "p:bob"))).toBe("Only the person this conversation belongs to can enter this secret.");
    expect(secretAnswerRefusal(ADMIN, team("p:ada", "p:boss"))).toBe("Only the person this conversation belongs to can enter this secret.");
    expect(secretAnswerRefusal(ADMIN, team(null, "p:boss"))).toBeNull();
    expect(secretAnswerRefusal(MEMBER, team(null, "p:bob"))).toBe("Only a workspace admin can enter this secret.");
  });
});

describe("who may type a secret on a server, where a bot has an owner", () => {
  const server = (owner: string | null, starter: string | null, person: string | null): SecretAnswerContext => ({ shared: true, owner, starter, person });

  it("is whoever started the conversation and the bot's active owner, and nobody else, an admin included", () => {
    expect(secretAnswerRefusal(MEMBER, server("p:otto", "p:ada", "p:ada"))).toBeNull();
    expect(secretAnswerRefusal(MEMBER, server("p:otto", "p:ada", "p:otto"))).toBeNull();
    expect(secretAnswerRefusal(MEMBER, server("p:otto", "p:ada", "p:bob"))).toBe("Only the person this conversation belongs to can enter this secret.");
    expect(secretAnswerRefusal(ADMIN, server("p:otto", "p:ada", "p:boss"))).toBe("Only the person this conversation belongs to can enter this secret.");
  });

  it("is a private chat's person alone, when the context names no starter", () => {
    expect(secretAnswerRefusal(MEMBER, server("p:ada", null, "p:ada"))).toBeNull();
    expect(secretAnswerRefusal(MEMBER, server("p:ada", null, "p:otto"))).toBe("Only the person this conversation belongs to can enter this secret.");
  });

  it("is an admin only when no person is known", () => {
    expect(secretAnswerRefusal(ADMIN, server(null, null, "p:boss"))).toBeNull();
    expect(secretAnswerRefusal(MEMBER, server(null, null, "p:bob"))).toBe("Only a workspace admin can enter this secret.");
  });
});

describe("POST /api/bots/<bot>/secret-cards/<card>/save", () => {
  const PATH = "/api/bots/atlas/secret-cards/card-1/save";
  function route(over: Partial<{ visible: boolean; context: SecretAnswerContext }> = {}) {
    const saveCustomSecret = vi.fn(() => ({ status: 200, body: { provided: true, resumed: true } }));
    const cards = { secretMessage: vi.fn(() => ({ id: "card-1" })), saveCustomSecret } as unknown as SecretCards;
    const handler = createSecretCardRoutes({
      cards,
      threadVisible: () => over.visible ?? true,
      answerContext: () => over.context ?? team("p:ada", "p:ada"),
    });
    return { handler, saveCustomSecret };
  }
  const context = (body: unknown, contentType = "application/json", auth: RequestAuth = MEMBER): RouteContext => ({
    req: { headers: { "content-type": contentType } } as unknown as IncomingMessage, res: {} as ServerResponse,
    path: PATH, method: "POST", url: new URL(PATH, "http://fixture.invalid"), auth,
    readBody: vi.fn(async () => body), json: vi.fn(),
  });

  it("hands the value to the card's own save, and answers without it", async () => {
    const { handler, saveCustomSecret } = route();
    const ctx = context({ threadId: "thread-1", value: "sk_live_canary" });
    await handler(ctx);
    expect(saveCustomSecret).toHaveBeenCalledExactlyOnceWith("atlas", "thread-1", "card-1", "sk_live_canary");
    expect(ctx.json).toHaveBeenCalledExactlyOnceWith(ctx.res, 200, { provided: true, resumed: true });
  });

  it("records what was kept even when the card then fails, and leaves it out of the answer", async () => {
    const item = { kind: "secret" as const, verb: "create" as const, id: "s1", name: "Stripe" };
    const record = vi.fn();
    const cards = { secretMessage: () => ({ id: "card-1" }), saveCustomSecret: () => ({ status: 500, body: { error: "x" }, saved: item }) } as unknown as SecretCards;
    const ctx = context({ threadId: "thread-1", value: "sk_live_canary" });
    await createSecretCardRoutes({ cards, record, threadVisible: () => true, answerContext: () => team("p:ada", "p:ada") })(ctx);
    expect(record).toHaveBeenCalledExactlyOnceWith(MEMBER, item);
    expect(ctx.json).toHaveBeenCalledExactlyOnceWith(ctx.res, 500, { error: "x" });
  });

  it("keeps the unowned conversation refusal as uncoded English", async () => {
    const { handler, saveCustomSecret } = route({ context: team(null, "p:bob") });
    const ctx = context({ threadId: "thread-1", value: "sk_live_canary" });
    await handler(ctx);
    expect(saveCustomSecret).not.toHaveBeenCalled();
    expect(ctx.json).toHaveBeenCalledExactlyOnceWith(ctx.res, 403, { error: "Only a workspace admin can enter this secret." });
  });

  it.each([
    ["a form post", { contentType: "text/plain" }, 415],
    ["a conversation the session cannot see", { visible: false }, 404],
    ["someone else's conversation", { context: team("p:ada", "p:bob") }, 403],
  ] as const)("refuses %s before anything is kept", async (_name, over, status) => {
    const { handler, saveCustomSecret } = route("visible" in over || "context" in over ? over as never : {});
    const ctx = context({ threadId: "thread-1", value: "sk_live_canary" }, "contentType" in over ? over.contentType : "application/json");
    await handler(ctx);
    expect(saveCustomSecret).not.toHaveBeenCalled();
    expect(vi.mocked(ctx.json).mock.calls[0]?.[1]).toBe(status);
    expect(JSON.stringify(vi.mocked(ctx.json).mock.calls)).not.toContain("sk_live_canary");
  });
});

describe("Use a saved one: GET .../saved and POST .../use", () => {
  const BASE = "/api/bots/atlas/secret-cards/card-1";
  function route(over: Partial<{ visible: boolean; context: SecretAnswerContext }> = {}) {
    const savedChoices = vi.fn(() => [{ id: "s1", name: "Stripe secret key" }]);
    const useSavedSecret = vi.fn(async () => ({ status: 200, body: { provided: true, resumed: true } }));
    const cards = { secretMessage: vi.fn(() => ({ id: "card-1" })), savedChoices, useSavedSecret } as unknown as SecretCards;
    const handler = createSecretCardRoutes({
      cards, threadVisible: () => over.visible ?? true, answerContext: () => over.context ?? team(null, "p:boss"),
    });
    return { handler, savedChoices, useSavedSecret };
  }
  const context = (method: "GET" | "POST", end: string, body: unknown = {}, contentType = "application/json"): RouteContext => ({
    req: { headers: { "content-type": contentType } } as unknown as IncomingMessage, res: { setHeader: vi.fn() } as unknown as ServerResponse,
    path: `${BASE}/${end}`, method, url: new URL(`${BASE}/${end}?threadId=thread-1`, "http://fixture.invalid"), auth: ADMIN,
    readBody: vi.fn(async () => body), json: vi.fn(),
  });

  it("names the choices and uses the one picked", async () => {
    const { handler, useSavedSecret } = route();
    const list = context("GET", "saved");
    await handler(list);
    expect(list.json).toHaveBeenCalledExactlyOnceWith(list.res, 200, { choices: [{ id: "s1", name: "Stripe secret key" }] });
    const use = context("POST", "use", { threadId: "thread-1", itemId: "s1" });
    await handler(use);
    expect(useSavedSecret).toHaveBeenCalledExactlyOnceWith("atlas", "thread-1", "card-1", "s1");
    expect(use.json).toHaveBeenCalledExactlyOnceWith(use.res, 200, { provided: true, resumed: true });
  });

  it("refuses a form post, a hidden conversation and someone else's card before anything is used", async () => {
    for (const [over, contentType, status] of [[{}, "text/plain", 415], [{ visible: false }, "application/json", 404], [{ context: team("p:ada", "p:bob") }, "application/json", 403]] as const) {
      const { handler, useSavedSecret } = route(over);
      const use = context("POST", "use", { threadId: "thread-1", itemId: "s1" }, contentType);
      await handler(use);
      expect(useSavedSecret).not.toHaveBeenCalled();
      expect(vi.mocked(use.json).mock.calls[0]?.[1]).toBe(status);
    }
  });
});

describe("POST /api/bots/<bot>/secret-cards/<card>/(provided|resume|dismiss)", () => {
  const BASE = "/api/bots/atlas/secret-cards/card-1";
  function route(over: Partial<{ visible: boolean; context: SecretAnswerContext }> = {}) {
    const resumeSecretCard = vi.fn(() => true);
    const cards = { secretMessage: vi.fn(() => ({ id: "card-1", secret: { label: "Stripe secret key", requestKey: "rk-1" } })), resumeSecretCard } as unknown as SecretCards;
    const handler = createSecretCardRoutes({
      cards,
      threadVisible: () => over.visible ?? true,
      answerContext: () => over.context ?? team("p:ada", "p:ada"),
    });
    return { handler, resumeSecretCard };
  }
  const context = (end: string, auth: RequestAuth = MEMBER): RouteContext => ({
    req: { headers: { "content-type": "application/json" } } as unknown as IncomingMessage, res: {} as ServerResponse,
    path: `${BASE}/${end}`, method: "POST", url: new URL(`${BASE}/${end}`, "http://fixture.invalid"), auth,
    readBody: vi.fn(async () => ({ threadId: "thread-1" })), json: vi.fn(),
  });

  // The same person rule the save and use branches apply: a member who can see a shared
  // conversation still cannot settle a credential card that belongs to someone else.
  it.each(["provided", "resume", "dismiss"] as const)("refuses %s for a member who is not the conversation's person", async (end) => {
    const { handler, resumeSecretCard } = route({ context: team("p:ada", "p:bob") });
    const ctx = context(end);
    await handler(ctx);
    expect(resumeSecretCard).not.toHaveBeenCalled();
    expect(vi.mocked(ctx.json).mock.calls[0]?.[1]).toBe(403);
    expect(JSON.stringify(vi.mocked(ctx.json).mock.calls[0]?.[2])).toContain("Only the person this conversation belongs to can enter this secret.");
  });

  it.each(["provided", "resume", "dismiss"] as const)("keeps %s out of reach in a conversation the session cannot see", async (end) => {
    const { handler, resumeSecretCard } = route({ visible: false });
    const ctx = context(end);
    await handler(ctx);
    expect(resumeSecretCard).not.toHaveBeenCalled();
    expect(vi.mocked(ctx.json).mock.calls[0]?.[1]).toBe(404);
  });
});

describe("POST .../provided, resume and dismiss with a body that is no object", () => {
  it.each(["provided", "resume", "dismiss"])("refuses it with a 400 on %s", async (end) => {
    const handler = createSecretCardRoutes({ cards: {} as SecretCards, threadVisible: () => true, answerContext: () => team("p:ada", "p:ada") });
    const path = `/api/bots/atlas/secret-cards/card-1/${end}`;
    const ctx: RouteContext = {
      req: { headers: {} } as unknown as IncomingMessage, res: {} as ServerResponse, path, method: "POST",
      url: new URL(path, "http://fixture.invalid"), auth: MEMBER, readBody: vi.fn(async () => null), json: vi.fn(),
    };
    await expect(handler(ctx)).rejects.toMatchObject({ status: 400 });
  });
});
