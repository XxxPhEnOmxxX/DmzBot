import { describe, expect, it, vi } from "vitest";

import { MessengerError, type MessengerRefusal } from "../identity/messengers.ts";
import type { RequestAuth } from "../request-auth.ts";
import { callRoute } from "./call-route.ts";
import { createMyMessengersRoutes, type MyMessengersRouteDeps } from "./my-messengers.ts";

const as = (id: string, token = false) => ({ kind: "session", session: { id: `s_${id}`, userId: id, ...(token ? { token: true } : {}) } }) as unknown as RequestAuth;
const LIA = as("p_lia");
const refuse = (code: MessengerRefusal) => () => { throw new MessengerError(code); };

function fixture(more: Partial<MyMessengersRouteDeps> = {}) {
  const deps: MyMessengersRouteDeps = {
    of: vi.fn(() => ({ linked: [], codes: [], channels: [] })), startCode: vi.fn(() => ({ id: "k1", code: "123456", link: null, until: 9 })),
    confirmCode: vi.fn(async () => ({ is: "linked" as const, id: "l1" })), unbind: vi.fn(), ...more,
  };
  const route = createMyMessengersRoutes(deps);
  return { deps, call: (method: string, path = "", body?: unknown, auth = LIA) => callRoute(route, { method, path: `/api/me/messengers${path}`, body, auth }) };
}

describe("/api/me/messengers", () => {
  it("answers over the session's own person, whatever the body says", async () => {
    const { call, deps } = fixture();
    expect(await call("GET")).toEqual({ status: 200, body: { linked: [], codes: [], channels: [] } });
    expect(await call("POST", "/codes", { channel: "c1" })).toEqual({ status: 201, body: { id: "k1", code: "123456", link: null, until: 9 } });
    expect(await call("POST", "/codes/k1/confirm", {})).toEqual({ status: 200, body: { id: "l1" } });
    await call("POST", "/codes/k1/confirm", { emailCode: "654321" });
    expect(await call("DELETE", "/l1")).toMatchObject({ status: 200 });
    expect(vi.mocked(deps.of).mock.calls).toEqual([["p_lia"]]);
    expect(vi.mocked(deps.startCode).mock.calls).toEqual([["p_lia", "c1"]]);
    expect(vi.mocked(deps.confirmCode).mock.calls).toEqual([["p_lia", "k1", undefined], ["p_lia", "k1", "654321"]]);
    expect(vi.mocked(deps.unbind).mock.calls).toEqual([["p_lia", "l1"]]);
  });

  it("asks for the code sent by e-mail when the address was never proven", async () => {
    const { call } = fixture({ confirmCode: async () => ({ is: "email", until: 5 }) });
    expect(await call("POST", "/codes/k1/confirm", {})).toMatchObject({ status: 409, body: { needs: "email", until: 5, errorKey: "serverError.messengers.emailFirst" } });
  });

  it("refuses a script token and whoever has no session", async () => {
    const { call, deps } = fixture();
    for (const auth of [as("p_lia", true), { kind: "loopback" } as unknown as RequestAuth]) for (const [method, path] of [["GET", ""], ["POST", "/codes"], ["POST", "/codes/k1/confirm"], ["DELETE", "/l1"]] as const) {
      expect((await call(method, path, { channel: "c1" }, auth)).status).toBe(403);
    }
    for (const one of Object.values(deps)) expect(one).not.toHaveBeenCalled();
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
