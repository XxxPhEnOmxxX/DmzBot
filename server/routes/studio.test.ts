import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_ROOT, studioViewSchema, type StudioView } from "../../shared/studio.ts";
import { VisibleSet, type VisibilityBot } from "../bot-visibility.ts";
import type { RequestAuth } from "../request-auth.ts";
import "../server-line-packs.ts";
import { StudioRefusal, type StudioOperations } from "../studio/apply.ts";
import { createStudioHistory } from "../studio/history-reader.ts";
import type { StudioMarks } from "../studio/marks.ts";
import type { StudioDeps } from "../studio/view.ts";
import { PASS, type RouteContext } from "./pass.ts";
import { createStudioRoutes } from "./studio.ts";

const session = (more: object = {}) => ({ kind: "session", via: "cookie", session: { id: "s", userId: "lia", identityPerson: true, ...more }, principal: { permissions: new Set() } }) as unknown as RequestAuth;
afterEach(() => { vi.restoreAllMocks(); });

function setup(over: Partial<StudioDeps> = {}, operations: Partial<StudioOperations> = {}, marks: Partial<StudioMarks> = {}, history: (who?: unknown, ask?: { ids?: string[] }) => Promise<unknown> = async () => ({ rows: [] })) {
  const bots: (VisibilityBot & { name: string })[] = [{ id: "a", name: "Till", threadId: "t-a", visibility: "everyone" }];
  const deps: StudioDeps = {
    company: () => "Office", org: { view: () => ({ units: [] }) as never }, person: () => ({ id: "lia", name: "Lia" }),
    bots: () => bots as never, people: { everyone: () => [] }, holds: { heldBots: () => [], assemblingOf: () => null, groupPause: () => ({ paused: false }) as never },
    apps: async () => [],
    items: { profileOff: () => [], servers: () => [], appReleased: () => false, grants: { list: () => [], atOnce: () => () => false }, lineOf: () => [], units: () => [], skills: () => ({ skills: [] }), memory: () => [], computer: () => undefined },
    automations: () => ({ routines: () => [], webhooks: () => [], appTriggers: () => [] }),
    links: async () => ({ links: [], ends: () => null, personalOwner: () => null }),
    layout: { ordered: (places) => [...places] },
    ...over,
  };
  const routes = createStudioRoutes({
    studio: deps, operations: operations as StudioOperations, marks: marks as StudioMarks, asks: { of: async (person) => [{ threadId: "t", requestId: person, reason: "", nodes: [], preview: null }] }, history: history as never, linkTargets: async () => null, language: () => "pt-BR",
    viewer: (auth) => ({ person: "p_lia", auth, visible: new VisibleSet(bots, [], { kind: "member", person: "p_lia", org: true }, undefined, { of: () => undefined, person: "p_lia", ownerActive: () => true }) }),
  });
  const get = async (auth: RequestAuth = session(), headers: Record<string, string> = {}, path = "/api/studio", method = "GET", sentBody: unknown = {}) => {
    const sent: { status?: number; body?: any; headers: Record<string, string> } = { headers: {} };
    const res = { setHeader: (name: string, value: string) => { sent.headers[name.toLowerCase()] = value; }, writeHead: (status: number) => { sent.status = status; return res; }, end: () => res };
    const answer = await routes({ method, path: path.split("?")[0]!, auth, req: { headers }, res, url: new URL(`http://x${path}`), readBody: async () => sentBody, json: (_res: unknown, status: number, body: unknown) => { sent.status = status; sent.body = body; } } as unknown as RouteContext);
    return answer === PASS ? PASS : sent;
  };
  return { bots, get: get as (...args: Parameters<typeof get>) => Promise<{ status?: number; body?: any; headers: Record<string, string> }>, raw: get };
}

describe("GET /api/studio", () => {
  it("answers the whole reading with its digest as the ETag", async () => {
    const { status, body, headers } = await setup().get();
    expect(status).toBe(200);
    expect(studioViewSchema.parse(body)).toEqual(body);
    expect((body as StudioView).nodes.map((node) => node.id)).toEqual([STUDIO_ROOT, "bot:a", expect.stringMatching(/^person:/u)]);
    expect(body.version).toMatch(/^[0-9a-f]{64}$/u);
    expect(headers).toMatchObject({ etag: `"${body.version}"`, "cache-control": "private, no-cache" });
  });

  it("answers 304 to the digest it gave, also through a proxy that weakened it", async () => {
    const { get, bots } = setup(), { version } = (await get()).body;
    for (const sent of [`"${version}"`, `W/"${version}"`, `"other", "${version}"`]) {
      const again = await get(session(), { "if-none-match": sent });
      expect([again.status, again.body]).toEqual([304, undefined]);
    }
    bots[0]!.name = "Counter";
    expect((await get(session(), { "if-none-match": `"${version}"` })).status).toBe(200);
  });

  it("keeps the digest when only the order of what it read changed", async () => {
    const { get, bots } = setup();
    bots.push({ id: "b", name: "Desk", threadId: "t-b", visibility: "everyone" });
    const { version } = (await get()).body;
    bots.reverse();
    expect((await get()).body.version).toBe(version);
  });

  it("gives whole only the items of the branches asked for, and each choice of them has its own digest", async () => {
    const { get, bots } = setup();
    bots[0]!.createdBy = "p_lia";
    bots.push({ id: "b", name: "Desk", threadId: "t-b", visibility: "everyone", createdBy: "p_lia" });
    const ask = async (query: string) => (await get(session(), {}, `/api/studio${query}`)).body as StudioView;
    const whole = await ask(""), one = await ask("?open=bot:a"), none = await ask("?open=");
    const holders = (view: StudioView) => [...new Set(view.items.map(({ holder }) => holder))].sort();
    expect([holders(whole), holders(one), holders(none)]).toEqual([["bot:a", "bot:b"], ["bot:a"], []]);
    expect(one.nodes.find(({ id }) => id === "bot:b")!.has).toEqual({ memory: ["MEMORY.md"] });
    expect(new Set([whole, one, none].map(({ version }) => version)).size).toBe(3);
    for (const view of [whole, one, none]) expect(studioViewSchema.parse(view)).toEqual(view);
    expect((await get(session(), { "if-none-match": `"${one.version}"` }, "/api/studio?open=bot:a")).status).toBe(304);
  });

  it("tells what waits to the person of the session, and to no token", async () => {
    expect(await setup().get(session(), {}, "/api/studio/asks")).toMatchObject({ status: 200, body: { asks: [{ requestId: "p_lia" }] } });
    for (const auth of [session({ token: { scopes: [] } }), { kind: "turn" } as unknown as RequestAuth]) expect(await setup().get(auth, {}, "/api/studio/asks")).toMatchObject({ status: 403 });
  });

  it("refuses a script token and whoever is no person", async () => {
    for (const auth of [session({ token: { scopes: [] } }), session({ userId: undefined }), { kind: "turn" } as unknown as RequestAuth]) expect(await setup().get(auth)).toMatchObject({ status: 403, body: { errorKey: "serverError.identity.forbidden" } });
  });

  it("answers its own path and method alone", async () => {
    expect(await setup().raw(session(), {}, "/api/studio/else")).toBe(PASS);
    expect(await setup().raw(session(), {}, "/api/studio", "PUT")).toBe(PASS);
  });

  it("names each family that could not be read, and gives the rest", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fails = () => { throw new Error("disk"); };
    const { get } = setup({
      apps: async () => fails(), links: async () => fails(),
      automations: () => ({ routines: fails, webhooks: () => [], appTriggers: () => [] }),
      eventChannels: () => ({ channels: { list: fails, secret: fails } }) as never,
    });
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.unavailable).toEqual(["app", "event-channel", "link", "routine"]);
    expect(body.nodes).toHaveLength(3);
  });

  it("does not wait for apps that take too long", async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const asked = setup({ apps: () => new Promise(() => {}) }).get();
      await vi.advanceTimersByTimeAsync(3_000);
      expect((await asked).body.unavailable).toEqual(["app"]);
    } finally { vi.useRealTimers(); }
  });
});

describe("the operations", () => {
  const PATHS = ["/api/studio/preview", "/api/studio/apply", "/api/studio/changes/c1/undo", "/api/studio/changes/c1/preview"];
  const recording = () => {
    const calls: unknown[][] = [];
    const ran = (name: string, answer: unknown) => async ({ person }: { person: string }, ...rest: unknown[]) => { calls.push([name, person, ...rest]); return answer as never; };
    return { calls, operations: { preview: ran("preview", { mark: "m" }), apply: ran("apply", { change: "c1", undoable: true }), undo: ran("undo", { notice: "n" }), previewUndo: ran("previewUndo", { mark: "u" }) } };
  };

  it("hand each call to its operation, for who is signed in", async () => {
    const { calls, operations } = recording(), { get } = setup({}, operations), asked = [{ op: "create_group", name: "Sul" }];
    const answers = [];
    for (const [path, body] of [[PATHS[0]!, { operations: asked }], [PATHS[1]!, { operations: asked, mark: "m" }], [PATHS[2]!, {}], [PATHS[2]!, { mark: "u" }], [PATHS[3]!, {}]] as const) answers.push(await get(session(), {}, path, "POST", body));
    expect(answers.map(({ status, body }) => [status, body])).toEqual([[200, { mark: "m" }], [200, { change: "c1", undoable: true }], [200, { notice: "n" }], [200, { notice: "n" }], [200, { mark: "u" }]]);
    expect(calls).toEqual([["preview", "p_lia", asked], ["apply", "p_lia", asked, "m"], ["undo", "p_lia", "c1", undefined], ["undo", "p_lia", "c1", "u"], ["previewUndo", "p_lia", "c1"]]);
  });

  it("are refused to a script token, and answer no other method", async () => {
    const { calls, operations } = recording(), { get, raw } = setup({}, operations);
    for (const path of PATHS) {
      expect(await get(session({ token: { scopes: [] } }), {}, path, "POST")).toMatchObject({ status: 403 });
      expect(await raw(session(), {}, path, "GET")).toBe(PASS);
    }
    expect(calls).toEqual([]);
  });

  it("answer a refusal with its code, the person's words and what there is to confirm", async () => {
    const preview = { mark: "n" } as never;
    const { get } = setup({}, { apply: async () => { throw new StudioRefusal(409, "changed", "server.studio.refused.changed", preview); } });
    expect(await get(session(), {}, PATHS[1], "POST", {})).toMatchObject({ status: 409, body: { code: "changed", error: "Algo mudou desde que você viu isto. Confira de novo.", preview } });
  });
});

describe("GET /api/studio/marks/:id", () => {
  const kept = { id: "m1", nodes: ["bot:a", "bot:gone", STUDIO_ROOT], undo: { change: "c1" } };
  const marks = { get: (person: string, id: string) => (person === "p_lia" && id === "m1" ? kept : null) };
  const ask = (id: string, auth = session()) => setup({}, {}, marks).get(auth, {}, `/api/studio/marks/${id}`);

  it("answers the mark with only the nodes the person sees now", async () => {
    expect(await ask("m1")).toMatchObject({ status: 200, body: { id: "m1", nodes: ["bot:a", STUDIO_ROOT], undo: { change: "c1" } } });
  });

  it("lets nothing of a node the person does not see out of the answer: no name, kind or id", async () => {
    const hidden = { id: "m2", nodes: ["bot:gone", "unit:gone"], undo: { change: "c2" } };
    const answer = await setup({}, {}, { get: () => hidden }).get(session(), {}, "/api/studio/marks/m2");
    expect(answer.body).toEqual({ id: "m2", nodes: [], undo: { change: "c2" } });
    expect(JSON.stringify(answer.body)).not.toContain("gone");
  });

  it("says it with the lines the history gives this person for that change, and nothing of the change otherwise", async () => {
    const told = { ...kept, change: "c1", request: "turn-1" };
    const rows: Record<string, object> = { c1: { id: "c1", lines: ["Pausou Conciliador."] } };
    const get = (found: object) => setup({}, {}, { get: () => found as never }, async (_who?: unknown, ask?: { ids?: string[] }) => ({ rows: (ask?.ids ?? []).flatMap((id) => rows[id] ?? []) })).get(session(), {}, "/api/studio/marks/m1");
    const answer = await get(told);
    expect(answer.body).toEqual({ id: "m1", nodes: ["bot:a", STUDIO_ROOT], undo: { change: "c1" }, request: "turn-1", lines: ["Pausou Conciliador."] });
    expect((await get({ ...told, change: "c7" })).body).not.toHaveProperty("lines");
  });

  it("says nothing in words of a node the person does not see, by the history's own reading", async () => {
    const operations = [{ op: "pause", node: "bot:a", paused: true }, { op: "pause", node: "bot:gone", paused: true }];
    const made = { id: "c1", at: 1, by: "u", via: "bot", botId: null, operations, undo: null, touched: [], undoneAt: null, undoneBy: null };
    const changes = { page: () => [], find: (id: string) => (id === "c1" ? made : undefined) };
    const read = createStudioHistory({
      changes: changes as never, view: async () => ({ nodes: [{ id: "bot:a", name: "Cobrança" }], links: [], items: [] }) as never, groups: () => [],
      linkEnded: () => false, gone: () => false, personName: () => "Lia", personId: () => "u", language: () => "pt-BR",
    });
    const answer = await setup({}, {}, { get: () => ({ ...kept, change: "c1" }) as never }, read as never).get(session(), {}, "/api/studio/marks/m1");
    expect(answer.body).toMatchObject({ lines: ["Pausou Cobrança."] });
    expect(JSON.stringify(answer.body)).not.toContain("gone");
  });

  it("answers 404 to a mark that is not theirs or is gone, and 403 to a script", async () => {
    expect(await ask("other")).toMatchObject({ status: 404, body: { code: "missing" } });
    expect((await ask("m1", session({ token: true }))).status).toBe(403);
  });
});
