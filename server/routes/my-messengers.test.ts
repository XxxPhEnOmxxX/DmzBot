import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { MessengerError, type MessengerRefusal } from "../identity/messengers.ts";
import { json } from "../harness/http.ts";
import { createBlocks } from "../messengers/blocks.ts";
import { openMessengers } from "../messengers/db.ts";
import type { RequestAuth } from "../request-auth.ts";
import { callRoute } from "./call-route.ts";
import { createMyMessengersRoutes, type MyMessengersRouteDeps } from "./my-messengers.ts";

const as = (id: string, token = false) => ({ kind: "session", session: { id: `s_${id}`, userId: id, ...(token ? { token: true } : {}) } }) as unknown as RequestAuth;
const LIA = as("p_lia");
const refuse = (code: MessengerRefusal) => () => { throw new MessengerError(code); };

function fixture(more: Partial<MyMessengersRouteDeps> = {}) {
  const deps: MyMessengersRouteDeps = {
    of: vi.fn(() => ({ linked: [], codes: [], channels: [] })), startCode: vi.fn(() => ({ id: "k1", code: "123456", link: null, until: 9 })),
    confirmCode: vi.fn(async () => ({ is: "linked" as const, id: "l1" })), accountOf: vi.fn(() => null), blocks: { about: vi.fn(() => ({ asked: null, admin: false })), back: vi.fn(() => true) }, unbind: vi.fn(), refuseCode: vi.fn(),
    sensitive: vi.fn(() => ({ status: "ok" as const, personId: "p_lia" })), ...more,
  };
  const route = createMyMessengersRoutes(deps);
  /** With a response that can be written to, as the shared refusals do. */
  const raw = async (method: string, path: string, body?: unknown) => {
    let status = 0, sent = "";
    const res = { setHeader: () => res, writeHead: (code: number) => { status = code; return res; }, end: (data: string) => { sent = data; } } as unknown as ServerResponse;
    const url = new URL(`http://127.0.0.1/api/me/messengers${path}`);
    await route({ req: {} as IncomingMessage, res, url, path: url.pathname, method, auth: LIA, json, readBody: async () => body });
    return { status, body: JSON.parse(sent) as Record<string, unknown> };
  };
  return { deps, raw, call: (method: string, path = "", body?: unknown, auth = LIA) => callRoute(route, { method, path: `/api/me/messengers${path}`, body, auth }) };
}

describe("/api/me/messengers", () => {
  it("answers over the session's own person, whatever the body says", async () => {
    const { call, deps } = fixture();
    expect(await call("GET")).toEqual({ status: 200, body: { linked: [], codes: [], channels: [] } });
    expect(await call("POST", "/codes", { channel: "c1" })).toEqual({ status: 201, body: { id: "k1", code: "123456", link: null, until: 9 } });
    expect(await call("POST", "/codes/k1/confirm", {})).toEqual({ status: 200, body: { id: "l1" } });
    await call("POST", "/codes/k1/confirm", { emailCode: "654321" });
    expect(await call("DELETE", "/l1")).toMatchObject({ status: 200 });
    expect(await call("DELETE", "/codes/k2")).toMatchObject({ status: 200 });
    expect(vi.mocked(deps.refuseCode).mock.calls).toEqual([["p_lia", "k2"]]);
    expect(vi.mocked(deps.of).mock.calls).toEqual([["p_lia"]]);
    expect(vi.mocked(deps.startCode).mock.calls).toEqual([["p_lia", "c1"]]);
    expect(vi.mocked(deps.confirmCode).mock.calls).toEqual([["p_lia", "k1", undefined], ["p_lia", "k1", "654321"]]);
    expect(vi.mocked(deps.unbind).mock.calls).toEqual([["p_lia", "l1"]]);
  });

  it("says where the person asked for no more messages, and takes it back there for them alone", async () => {
    const back = vi.fn(() => true), line = { name: "Lia", how: "code" as const, at: 1, channels: ["Desk", "Press"] };
    const { call } = fixture({
      of: () => ({ linked: [{ id: "l1", ...line }], codes: [], channels: [] }), accountOf: (person, id) => (person === "p_lia" && id === "l1" ? { ref: "r1", phone: "55", channels: ["c1", "c2"] } : null),
      blocks: { about: (channel, ref, phone) => ({ asked: channel === "c2" && ref === "r1" && phone === "55" ? 7 : null, admin: true }), back },
    });
    expect((await call("GET")).body).toEqual({ linked: [{ id: "l1", ...line, stopped: ["c2"] }], codes: [], channels: [] });
    expect(await call("POST", "/l1/return", { channel: "c2" })).toMatchObject({ status: 200 });
    expect(back.mock.calls).toEqual([["c2", "r1", "55"]]);
    for (const [path, body, auth] of [["/l2/return", { channel: "c2" }, LIA], ["/l1/return", { channel: "c9" }, LIA], ["/l1/return", { channel: "c2" }, as("p_bo")]] as const) expect((await call("POST", path, body, auth)).status).toBe(404);
    expect((await call("POST", "/l1/return", {})).status).toBe(400);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("is heard by who listens for the wish when the person takes it back on the web", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-my-messengers-")), store = openMessengers(dir), blocks = createBlocks(store, () => "org/one"), heard: unknown[] = [];
    try {
      blocks.onWish((wish, channel, contact) => heard.push([wish, channel, contact]));
      store.db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/one', ?, 1)").run("r".repeat(43));
      const { call } = fixture({ accountOf: () => ({ ref: "r".repeat(43), channels: ["c1"] }), blocks });
      expect(await call("POST", "/l1/return", { channel: "c1" })).toMatchObject({ status: 200 });
      expect(heard).toEqual([["returned", "c1", null]]);
    } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it("asks for the code sent by e-mail when the address was never proven", async () => {
    const { call } = fixture({ confirmCode: async () => ({ is: "email", until: 5 }) });
    expect(await call("POST", "/codes/k1/confirm", {})).toMatchObject({ status: 409, body: { needs: "email", until: 5, errorKey: "serverError.messengers.emailFirst" } });
  });

  it("refuses a script token and a bot's turn", async () => {
    const { call, deps } = fixture();
    for (const auth of [as("p_lia", true), { kind: "turn" } satisfies RequestAuth]) for (const [method, path] of [["GET", ""], ["POST", "/codes"], ["POST", "/codes/k1/confirm"], ["DELETE", "/l1"], ["DELETE", "/codes/k1"], ["POST", "/l1/return"]] as const) {
      expect((await call(method, path, { channel: "c1" }, auth)).status).toBe(403);
    }
    for (const one of [...Object.values(deps), ...Object.values(deps.blocks)].filter((dep) => typeof dep === "function")) expect(one).not.toHaveBeenCalled();
  });

  it("asks who is at the keyboard again before a code and before the yes, and not to look or to undo", async () => {
    const sensitive = vi.fn<MyMessengersRouteDeps["sensitive"]>(() => ({ status: "reauth_required" }));
    const { deps, raw } = fixture({ sensitive });
    for (const [method, path, body] of [["POST", "/codes", { channel: "c1" }], ["POST", "/codes/k1/confirm", {}]] as const) {
      expect(await raw(method, path, body)).toMatchObject({ status: 401, body: { code: "reauth_required", errorKey: "serverError.identity.reauthRequired" } });
    }
    expect(sensitive.mock.calls).toEqual([["s_p_lia", "messenger.link"], ["s_p_lia", "messenger.link"]]);
    expect([deps.startCode, deps.confirmCode].map((one) => vi.mocked(one).mock.calls.length)).toEqual([0, 0]);
    expect([(await raw("GET", "")).status, (await raw("DELETE", "/l1")).status, (await raw("DELETE", "/codes/k1")).status]).toEqual([200, 200, 200]);
    sensitive.mockReturnValue({ status: "blocked", until: 7 });
    expect(await raw("POST", "/codes", { channel: "c1" })).toMatchObject({ status: 403, body: { until: 7 } });
  });

  it("refuses a body it does not know, and passes on what is not its own", async () => {
    const { call, deps } = fixture();
    for (const body of [{}, { channel: 1 }, { channel: "c1", person: "p_bo" }, null]) expect((await call("POST", "/codes", body)).status).toBe(400);
    for (const body of [{ emailCode: "12" }, { person: "p_bo" }]) expect((await call("POST", "/codes/k1/confirm", body)).status).toBe(400);
    expect(deps.startCode).not.toHaveBeenCalled();
    expect((await call("PUT", "/l1")).body.error).toMatch(/no route/);
    expect((await call("GET", "/codes")).body.error).toMatch(/no route/);
  });

  it.each([["missing", 404], ["off", 409], ["code", 410], ["taken", 409], ["wrong", 400], ["limit", 429], ["mail", 502]] as const)("says why it was refused: %s", async (code, status) => {
    const { call } = fixture({ startCode: refuse(code) });
    expect(await call("POST", "/codes", { channel: "c1" })).toMatchObject({ status, body: { errorKey: `serverError.messengers.${code}` } });
  });

  it("does not swallow what is not a refusal", async () => {
    const { call } = fixture({ startCode: () => { throw new Error("disk"); } });
    await expect(call("POST", "/codes", { channel: "c1" })).rejects.toThrow("disk");
  });
});
