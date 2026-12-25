import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";

import type { InternalAddress } from "../internal-addresses.ts";
import type { RequestAuth } from "../request-auth.ts";
import { suggestAddress } from "../address-suggestions.ts";
import { personKey } from "../person-key.ts";
import { createInternalAddressRoutes } from "./internal-addresses.ts";
import { PASS } from "./pass.ts";

const person = (permissions: string[], extra: object = {}) =>
  ({ kind: "session", principal: { permissions: new Set(permissions) }, session: { userId: "u1", ...extra } }) as unknown as RequestAuth;
const admin = person(["agents.network"]);

function setup(start: InternalAddress[] = []) {
  let entries = start;
  const record = vi.fn();
  const changed = vi.fn();
  const resolve = vi.fn(async (host: string) => (host === "postiz.local" ? [{ address: "10.0.0.5" }] : []));
  const route = createInternalAddressRoutes({ entries: () => entries, save: (next) => { entries = next; }, record, changed, resolve, ownPort: (port) => port === 8799 });
  const call = async (method: string, body?: object, auth: RequestAuth = admin, path = "/api/agent-addresses") => {
    const out: { status?: number; body?: any } = {};
    const result = await route({
      req: { headers: { "content-type": "application/json" } } as unknown as IncomingMessage,
      res: { setHeader() {} } as unknown as ServerResponse,
      url: new URL(`http://x${path}`), path, method, auth,
      json: ((_res: unknown, status: number, value: unknown) => { out.status = status; out.body = value; }) as never,
      readBody: (async () => body) as never,
    });
    return result === PASS ? "pass" as const : out;
  };
  return { call, record, changed, entries: () => entries };
}

const saved: InternalAddress = { use: "apps", scheme: "https", host: "postiz.local", port: 4007, addresses: ["10.0.0.5"] };

describe("/api/agent-addresses", () => {
  it("starts empty and leaves other paths alone", async () => {
    const { call } = setup();
    expect(await call("GET")).toEqual({ status: 200, body: { entries: [] } });
    expect(await call("GET", undefined, admin, "/api/agent-addresses-x")).toBe("pass");
  });

  it("hands a bot's suggested address to the person it was suggested to, and to them alone", async () => {
    const ana = person(["agents.network"], { id: "s1" });
    suggestAddress("m9", personKey({ id: "s1", userId: "u1" } as never), "postgres://db.local:5432");
    const { call } = setup();
    expect(await call("GET", undefined, ana)).toEqual({ status: 200, body: { entries: [], suggested: { m9: "postgres://db.local:5432" } } });
    expect(await call("GET", undefined, person(["agents.network"], { id: "s2", userId: "u2" }))).toEqual({ status: 200, body: { entries: [] } });
    expect((await call("GET", undefined, person(["server.manage"]))) as object).toMatchObject({ status: 403 });
  });

  it("is only for who holds agents.network, signed in", async () => {
    const { call, entries } = setup([saved]);
    for (const auth of [person(["connectors.manage", "server.manage"]), person(["agents.network"], { token: true })]) {
      for (const method of ["GET", "POST", "PUT", "DELETE"]) {
        expect((await call(method, { use: "apps", address: "http://127.0.0.1:4000" }, auth)) as { status: number }).toMatchObject({ status: 403 });
      }
    }
    expect(entries()).toEqual([saved]);
  });

  it("adds an exact address with what it resolves to, and records it", async () => {
    const { call, record, changed, entries } = setup();
    expect(await call("POST", { use: "apps", address: "https://postiz.local:4007" })).toEqual({ status: 200, body: { entries: [{ use: "apps", address: "https://postiz.local:4007", addresses: ["10.0.0.5"] }] } });
    expect(entries()).toEqual([saved]);
    expect(record).toHaveBeenCalledWith("u1", "agents.address-added", { list: "apps", address: "https://postiz.local:4007" });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(await call("POST", { use: "apps", address: "https://POSTIZ.local:4007/" })).toMatchObject({ status: 409, body: { errorKey: "serverError.addresses.exists" } });
  });

  it.each([
    ["https://10.0.0.5", "apps", undefined],
    ["http://10.0.0.0/8", "apps", "invalid"],
    ["https://gone.local:1", "apps", "unresolved"],
    ["https://169.254.169.254", "apps", "never"],
    ["http://10.0.0.5:5432", "browser", "port"],
    ["http://127.0.0.1:8799", "browser", "dmz"],
  ])("checks %s before saving it", async (address, use, refusal) => {
    const { call, entries } = setup();
    const out = await call("POST", { use, address });
    if (refusal) {
      expect(out).toMatchObject({ status: 400, body: { errorKey: `serverError.addresses.${refusal}` } });
      expect(entries()).toEqual([]);
    } else expect(out).toMatchObject({ status: 200 });
  });

  it("refuses a body that names no list", async () => {
    expect(await setup().call("POST", { use: "both", address: "https://10.0.0.5" })).toMatchObject({ status: 400 });
    expect(await setup().call("POST", { address: "https://10.0.0.5" })).toMatchObject({ status: 400 });
  });

  it("changes one address for another, or checks the same one again", async () => {
    const { call, record, entries } = setup([{ ...saved, addresses: ["10.0.0.9"] }]);
    expect(await call("PUT", { use: "apps", previous: "https://postiz.local:4007", address: "https://postiz.local:4007" })).toMatchObject({ status: 200 });
    expect(entries()).toEqual([saved]);
    expect(await call("PUT", { use: "apps", previous: "https://postiz.local:4007", address: "https://10.0.0.7" })).toMatchObject({ status: 200 });
    expect(entries()).toMatchObject([{ host: "10.0.0.7", port: 443 }]);
    expect(record).toHaveBeenLastCalledWith("u1", "agents.address-changed", { list: "apps", address: "https://10.0.0.7:443", previous: "https://postiz.local:4007" });
    expect(await call("PUT", { use: "apps", previous: "https://postiz.local:4007", address: "https://10.0.0.8" })).toMatchObject({ status: 404 });
  });

  it("takes an address away and records it", async () => {
    const { call, record, changed, entries } = setup([saved, { ...saved, use: "browser" }]);
    expect(await call("DELETE", { use: "apps", address: "https://postiz.local:4007" })).toMatchObject({ status: 200 });
    expect(entries()).toEqual([{ ...saved, use: "browser" }]);
    expect(record).toHaveBeenCalledWith("u1", "agents.address-removed", { list: "apps", address: "https://postiz.local:4007" });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(await call("DELETE", { use: "apps", address: "https://postiz.local:4007" })).toMatchObject({ status: 404 });
  });

  it("keeps a database address on the data list, never with a user or password", async () => {
    const { call, record, entries } = setup();
    const out = await call("POST", { use: "data", address: "postgres://ana:s3cret@postiz.local:5432" });
    expect(out).toMatchObject({ status: 400, body: { errorKey: "serverError.addresses.invalid" } });
    expect(JSON.stringify(out)).not.toContain("s3cret");
    expect([entries(), record.mock.calls]).toEqual([[], []]);
    expect(await call("POST", { use: "data", address: "postgres://postiz.local" })).toEqual({ status: 200, body: { entries: [{ use: "data", address: "postgres://postiz.local:5432", addresses: ["10.0.0.5"] }] } });
    expect(record).toHaveBeenCalledWith("u1", "agents.address-added", { list: "data", address: "postgres://postiz.local:5432" });
    expect(await call("DELETE", { use: "data", address: "postgresql://postiz.local:5432" })).toEqual({ status: 200, body: { entries: [] } });
  });
});
