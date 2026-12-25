import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { json, readBody } from "../harness/http.ts";
import { ownerTestSession } from "../testing/session.ts";
import { createConnectorRoutes, type ConnectorRouteDeps } from "./connectors.ts";
import { dispatchRoutes } from "./table.ts";

let server: Server | undefined;
afterEach(async () => {
  const active = server;
  server = undefined;
  if (active) await new Promise<void>((resolve, reject) => active.close((error) => error ? reject(error) : resolve()));
});

/** The app has these accounts left after a removal; `personal`: the call is about a person's own app. */
async function serve(options: { left?: string[]; personal?: boolean; unreadable?: boolean } = {}) {
  const forgotten: string[] = [];
  const route = createConnectorRoutes({
    cfg: () => ({}) as never,
    composio: {
      removeService: async () => ({ removed: 1 }),
      removeAccount: async () => ({ removed: 1 }),
      connectionStatus: async (_cfg: unknown, slugs: readonly string[]) => {
        if (options.unreadable) throw new Error("down");
        const accounts = (options.left ?? []).map((id) => ({ id }));
        return Object.fromEntries(slugs.map((slug) => [slug, { connected: accounts.length > 0, accounts }]));
      },
    } as never,
    settingsApps: { remove: async () => (options.personal ? { status: 200, body: { removed: 1 } } : null) } as never,
    connectionHealth: { added: () => {}, removed: () => {} },
    forgetApp: (slug: string) => { forgotten.push(slug); },
  } as unknown as ConnectorRouteDeps);
  const active = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    await dispatchRoutes([route], { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: ownerTestSession(), json, readBody });
  });
  server = active;
  await new Promise<void>((ready) => active.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(active.address() as AddressInfo).port}`;
  return { forgotten, remove: (path: string) => fetch(`${base}${path}`, { method: "DELETE" }) };
}

describe("disconnecting an app of the company", () => {
  it("drops its releases, so that connecting it again inherits nothing", async () => {
    const { forgotten, remove } = await serve();
    expect((await remove("/api/connectors/x")).status).toBe(200);
    expect(forgotten).toEqual(["twitter"]);
  });

  it("drops them when the last account goes, and keeps them while one is left", async () => {
    const last = await serve();
    await last.remove("/api/connectors/gmail/accounts/ca_1");
    expect(last.forgotten).toEqual(["gmail"]);
  });

  it("keeps them while another account is connected", async () => {
    const { forgotten, remove } = await serve({ left: ["ca_2"] });
    await remove("/api/connectors/gmail/accounts/ca_1");
    expect(forgotten).toEqual([]);
  });

  it("keeps them when the account is taken out to be signed in again", async () => {
    const { forgotten, remove } = await serve();
    await remove("/api/connectors/gmail/accounts/ca_1?replacing=1");
    expect(forgotten).toEqual([]);
  });

  it("drops them when what is left cannot be read, and leaves a person's own app alone", async () => {
    const unread = await serve({ unreadable: true });
    await unread.remove("/api/connectors/gmail/accounts/ca_1");
    expect(unread.forgotten).toEqual(["gmail"]);
    const personal = await serve({ personal: true });
    await personal.remove("/api/connectors/notion");
    expect(personal.forgotten).toEqual([]);
  });
});
