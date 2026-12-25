import { describe, expect, it, vi } from "vitest";
import type { PagePublisher } from "../pages/publisher.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { RequestAuth } from "../request-auth.ts";
import { personKey } from "../person-key.ts";
import { testSession } from "../testing/session.ts";
import { createPagesInternalRoutes, createPublishedPageRoutes, type OwnerPages, type PagesInternalContext } from "./published-pages.ts";
import { PASS, type RouteContext } from "./table.ts";

function fakePublisher() {
  return {
    publish: vi.fn(async () => ({ status: 200, text: "Published “Bake sale” at https://abcdefghijklmnopqrstuvwxyz.dmzbot-pages.example/" })),
    unpublish: vi.fn(async () => ({ status: 200, text: "Unpublished.", card: { state: "unpublished" as const, title: "Bake sale" } })),
    publishFiles: vi.fn(async () => ({ status: 200, text: "Published." })),
    refreshLive: vi.fn(async () => 0),
  } satisfies PagePublisher;
}

function sink() {
  const sent: { status?: number; body?: any } = {};
  const json = ((_res: unknown, status: number, body: unknown) => { sent.status = status; sent.body = body; }) as PagesInternalContext["json"];
  return { sent, json, res: {} as PagesInternalContext["res"] };
}

const ANA = "p_anaanaanaanaanaanaanaa";

async function internal(handler: ReturnType<typeof createPagesInternalRoutes>, input: { path?: string; method?: string; body?: unknown; actor?: string | null; alone?: boolean } = {}) {
  const { sent, json, res } = sink();
  const post = vi.fn(() => "message-1");
  const out = await handler({ method: input.method ?? "POST", path: input.path ?? "/api/internal/pages/publish", res, json, botId: "bot-1", threadId: "thread-1", ...(input.actor === null ? {} : { actor: input.actor ?? ANA }),
    readBody: async () => input.body ?? {}, folders: async () => ({ roots: ["/work/bot-1"] }), post,
    generation: "g", unattended: () => input.alone === true, requireActive: () => {}, signal: new AbortController().signal });
  return { out, post, ...sent };
}

describe("the page tools' internal routes", () => {
  it("publishes for the person of the turn, for them alone, and asks no link without the links' side", async () => {
    const publisher = fakePublisher(), handler = createPagesInternalRoutes(publisher);
    await internal(handler, { body: { path: "site", title: "Sales" } });
    expect(publisher.publish).toHaveBeenLastCalledWith(expect.objectContaining({ person: ANA }));
    expect(await internal(handler, { body: { path: "site", title: "Sales", visibility: "public" } })).toMatchObject({ status: 403 });
    expect(publisher.publish).toHaveBeenCalledTimes(1);
  });

  it("reads past arguments publish_page does not advertise: none of them says who, where or what is renewed", async () => {
    const publisher = fakePublisher(), handler = createPagesInternalRoutes(publisher);
    await internal(handler, { alone: true, body: { path: "site", title: "Sales", person: "p_evil", botId: "bot-9", threadId: "thread-9", renewPublic: true, roots: ["/"] } });
    expect(publisher.publish).toHaveBeenLastCalledWith(expect.objectContaining({ person: ANA, botId: "bot-1", threadId: "thread-1", roots: ["/work/bot-1"], renewPublic: false }));
  });

  it("publishes and unpublishes nothing for a turn with nobody behind it", async () => {
    const publisher = fakePublisher(), handler = createPagesInternalRoutes(publisher);
    expect(await internal(handler, { actor: null, body: { path: "site", title: "Sales" } })).toMatchObject({ status: 403 });
    expect(await internal(handler, { actor: null, path: "/api/internal/pages/unpublish", body: { path: "site" } })).toMatchObject({ status: 403 });
    expect(publisher.publish).not.toHaveBeenCalled();
    expect(publisher.unpublish).not.toHaveBeenCalled();
  });

  it("passes requests that are not its own", async () => {
    const handler = createPagesInternalRoutes(fakePublisher());
    expect((await internal(handler, { path: "/api/internal/attach-file" })).out).toBe(PASS);
    expect((await internal(handler, { method: "GET" })).out).toBe(PASS);
  });

  it("publishes as the capability's own bot and conversation, from its own folders, whatever the body says", async () => {
    const publisher = fakePublisher(), handler = createPagesInternalRoutes(publisher);
    const answer = await internal(handler, { body: { path: "site", title: "Bake sale", page_id: "abcdefghijklmnopqrstuvwxyz", botId: "someone-else" } });
    expect(answer).toMatchObject({ status: 200, body: { ok: true, text: expect.stringContaining("Published") } });
    expect(publisher.publish).toHaveBeenCalledWith(expect.objectContaining({ botId: "bot-1", threadId: "thread-1", path: "site", title: "Bake sale",
      pageId: "abcdefghijklmnopqrstuvwxyz", roots: ["/work/bot-1"], call: expect.objectContaining({ assertActive: expect.any(Function) }) }));
  });

  it("renews a public link only from a turn with a person in it", async () => {
    const publisher = fakePublisher(), handler = createPagesInternalRoutes(publisher);
    await internal(handler, { body: { path: "site", title: "Sales" } });
    expect(publisher.publish).toHaveBeenLastCalledWith(expect.objectContaining({ renewPublic: true }));
    await internal(handler, { alone: true, body: { path: "site", title: "Sales" } });
    expect(publisher.publish).toHaveBeenLastCalledWith(expect.objectContaining({ renewPublic: false }));
  });

  it("passes live on, and only when the tool was given it", async () => {
    const publisher = fakePublisher(), handler = createPagesInternalRoutes(publisher);
    await internal(handler, { body: { path: "site", title: "Sales", live: true } });
    expect(publisher.publish).toHaveBeenLastCalledWith(expect.objectContaining({ live: true }));
    await internal(handler, { body: { path: "site", title: "Sales" } });
    expect(publisher.publish).toHaveBeenLastCalledWith(expect.not.objectContaining({ live: expect.anything() }));
    expect(await internal(handler, { body: { path: "site", title: "Sales", live: "yes" } })).toMatchObject({ status: 400 });
  });

  it("refuses a body that isn't the tool's, and passes on a publisher's refusal as an error", async () => {
    const publisher = fakePublisher(), handler = createPagesInternalRoutes(publisher);
    expect(await internal(handler, { body: { path: 3, title: "x" } })).toMatchObject({ status: 400 });
    expect(publisher.publish).not.toHaveBeenCalled();
    publisher.publish.mockResolvedValueOnce({ status: 403, text: "Publishing a page needs a DmzBot account." });
    expect(await internal(handler, { body: { path: "site", title: "x" } })).toMatchObject({ status: 403, body: { error: "Publishing a page needs a DmzBot account." } });
  });

  it("unpublishes by page id or path, as the capability's bot", async () => {
    const publisher = fakePublisher(), handler = createPagesInternalRoutes(publisher);
    const answer = await internal(handler, { path: "/api/internal/pages/unpublish", body: { path: "site" } });
    expect(answer).toMatchObject({ status: 200, body: { ok: true, text: "Unpublished." } });
    expect(publisher.unpublish).toHaveBeenCalledWith({ path: "site", botId: "bot-1", roots: ["/work/bot-1"], scope: { botId: "bot-1", person: ANA }, call: expect.anything() });
  });
});

describe("the card's Unpublish", () => {
  const call = async (handler: ReturnType<typeof createPublishedPageRoutes>, path: string, method = "POST") => {
    const sent: { status?: number; body?: any } = {};
    const out = await handler({ path, method, res: {}, auth: { kind: "session", session: { id: "s1" } }, json: (_res: unknown, status: number, body: unknown) => { sent.status = status; sent.body = body; } } as unknown as RouteContext);
    return { out, ...sent };
  };

  it("unpublishes the page the path names and answers with its card", async () => {
    const publisher = fakePublisher(), handler = createPublishedPageRoutes(publisher);
    expect(await call(handler, "/api/published-pages/abcdefghijklmnopqrstuvwxyz/unpublish")).toMatchObject({ status: 200, body: { ok: true, card: { state: "unpublished" } } });
    expect(publisher.unpublish).toHaveBeenCalledWith({ pageId: "abcdefghijklmnopqrstuvwxyz", scope: { person: personKey({ id: "s1" }) } });
    expect((await call(handler, "/api/published-pages/abcdefghijklmnopqrstuvwxyz/unpublish", "GET")).out).toBe(PASS);
    expect((await call(handler, "/api/published-pages/short/unpublish")).out).toBe(PASS);
  });
});

describe("an owner-only page's stable link", () => {
  const PAGE = "abcdefghijklmnopqrstuvwxyz";
  // The route asks the session for publish.create through may(); a real session record is the gate's business.
  const signedIn = (id: string, permissions: Permission[]): RequestAuth =>
    ({ ...testSession({ via: "bearer", permissions }), session: { id } as never }) as RequestAuth;
  const OWNER = signedIn("s1", ["publish.create"]);
  const OWNER_TWO = signedIn("s3", ["publish.create"]);
  const MEMBER = signedIn("s2", []);

  function ownerPage(only = true, sessionLive?: (id: string) => boolean) {
    const served: unknown[][] = [];
    const pages: OwnerPages & { served: unknown[][] } = { served, ownerOnly: () => only, publishedBy: () => personKey({ id: "s1" }), sessionLive,
      servePage: (_req, _res, method, pageId, rest, search, viewer) => { served.push([method, pageId, rest, search, viewer.key, viewer.allowed()]); },
      openUrl: (pageId, viewer) => `https://cloud.example.test/api/published-pages/${pageId}/?code=for-${viewer.key}` };
    return pages;
  }

  function serve(ownerPages: OwnerPages | undefined, target = `/api/published-pages/${PAGE}/`, method = "GET", auth: RequestAuth = OWNER) {
    const sent: { status?: number; body?: any; out?: typeof PASS | void } = {};
    const url = new URL(target, "https://cloud.example.test");
    return createPublishedPageRoutes(fakePublisher(), undefined, ownerPages)({ req: {} as never, res: {} as never,
      url, path: url.pathname, method, auth,
      json: ((_res: unknown, status: number, body: unknown) => { sent.status = status; sent.body = body; }) as never,
      readBody: async () => ({}) } as RouteContext).then((out) => Object.assign(sent, { out }));
  }

  it("serves the owner any file of the page at its link, keeping the query string, never through a redirect", async () => {
    const pages = ownerPage();
    await serve(pages);
    await serve(pages, `/api/published-pages/${PAGE}/data.csv?period=2026-11`, "HEAD");
    await serve(pages, `/api/published-pages/${PAGE}`);
    expect(pages.served).toEqual([
      ["GET", PAGE, "/", "", "session:s1", true],
      ["HEAD", PAGE, "/data.csv", "?period=2026-11", "session:s1", true],
      ["GET", PAGE, undefined, "", "session:s1", true],
    ]);
  });

  it("renews a public link when the person publishes from the screen", async () => {
    const publisher = fakePublisher();
    const apps = { botOf: () => ({ id: "bot-1" }), published: () => null, show: () => "m1",
      page: () => ({ ok: true as const, title: "App", rev: 0, files: [{ path: "index.html", data: Buffer.from("<p>x</p>") }] }) };
    const url = new URL("/api/threads/thread-1/messages/m1/app/publish", "https://cloud.example.test");
    await createPublishedPageRoutes(publisher, apps)({ req: {} as never, res: {} as never, url, path: url.pathname, method: "POST", auth: OWNER,
      json: (() => {}) as never, readBody: async () => ({}) } as RouteContext);
    expect(publisher.publishFiles).toHaveBeenCalledWith(expect.objectContaining({ renewPublic: true }));
  });

  it("ties what it serves to the session that asked, so a signed-out session's copy stops", async () => {
    const pages = ownerPage(true, () => false);
    await serve(pages);
    expect(pages.served[0]?.[5]).toBe(false);
  });

  it("gives the owner a one-time link to open the page in a browser, and nobody else", async () => {
    expect(await serve(ownerPage(), `/api/published-pages/${PAGE}/open`, "POST")).toMatchObject({ status: 200,
      body: { url: `https://cloud.example.test/api/published-pages/${PAGE}/?code=for-session:s1` } });
    expect(await serve(ownerPage(), `/api/published-pages/${PAGE}/open`, "POST", MEMBER)).toMatchObject({ status: 404 });
  });

  it("refuses another person who holds publish.create too", async () => {
    expect(await serve(ownerPage(), undefined, "GET", OWNER_TWO)).toMatchObject({ status: 404, body: { error: "Not found." } });
    expect(await serve(ownerPage(), `/api/published-pages/${PAGE}/open`, "POST", OWNER_TWO)).toMatchObject({ status: 404 });
  });

  it("refuses a viewer who is not the owner, and any page that is not owner-only", async () => {
    expect(await serve(ownerPage(), undefined, "GET", MEMBER)).toMatchObject({ status: 404, body: { error: "Not found." } });
    expect(await serve(ownerPage(), undefined, "GET", { kind: "turn" })).toMatchObject({ status: 404 });
    expect((await serve(ownerPage(false))).out).toBe(PASS);
    expect((await serve(ownerPage(false), `/api/published-pages/${PAGE}/open`, "POST")).out).toBe(PASS);
    expect((await serve(undefined)).out).toBe(PASS);
  });
});
