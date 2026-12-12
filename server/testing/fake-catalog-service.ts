// A loopback stand-in for Composio's catalog, Session and connected apps, as a project key reaches them. It counts what reaches it and can hold,
// fail or drop a catalog page, so a test asserts on requests made and on whether a read waited, never on time.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import type { AppConfig } from "../config.ts";

export interface FakeCatalogService {
  url: string;
  /** Toolkits per page, in order. */
  pages: number[];
  /** Renames every toolkit, so the next walk brings a different list. */
  edition: number;
  requests: { catalog: number; connected: number; status: number };
  /** The catalog page (from 1) answered with HTTP 500, or whose connection is dropped. */
  failPage: number;
  dropPage: number;
  /** The catalog page (from 1) answered HTTP 200 with a body that is not JSON. */
  garblePage: number;
  /** Whether pages report the catalog's totals; without them a walk can only end on a page with no cursor. */
  totals: boolean;
  /** Every catalog page and toolkit list answers HTTP 503. */
  down: boolean;
  connected: Record<string, { connected: boolean; status: string }>;
  /** What the connected list says of itself; unset, it says nothing, as an older service does. */
  inventoryComplete?: boolean;
  /** Holds every answer until the returned function is called. */
  hold(): () => void;
  /** Resolves when the next request arrives. */
  arrival(): Promise<void>;
  close(): Promise<void>;
}

const accountId = (slug: string) => (slug === "gmail" ? "ca_fixture" : `ca_${slug}`);

/** A config whose project key is `installation`'s own, so nothing held for one is read for another. Name the fake in
 * DMZ_COMPOSIO_API and DMZ_COMPOSIO_TOOLKITS_API. */
export const fakeProjectConfig = (installation: number | string): AppConfig => ({ composio: { apiKey: `ak_fake_${installation}`, userId: "user" } });

export async function startFakeCatalogService(): Promise<FakeCatalogService> {
  let gate: Promise<void> | null = null;
  let arrived = () => {};
  const fake: Omit<FakeCatalogService, "url" | "close"> = {
    pages: [3, 3, 2], edition: 0, requests: { catalog: 0, connected: 0, status: 0 }, failPage: 0, dropPage: 0, garblePage: 0, totals: true, down: false,
    connected: { gmail: { connected: true, status: "ACTIVE" } },
    hold() {
      let open = () => {};
      gate = new Promise<void>((resolve) => { open = () => { gate = null; resolve(); }; });
      return open;
    },
    arrival: () => new Promise<void>((resolve) => { arrived = resolve; }),
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const catalog = url.pathname === "/toolkits";
    const sessionToolkits = /^\/tool_router\/session\/[^/]+\/toolkits$/.test(url.pathname);
    const asked = (url.searchParams.get("toolkits") ?? "").split(",").filter(Boolean);
    if (catalog) fake.requests.catalog += 1;
    if (sessionToolkits) fake.requests[asked.length ? "status" : "connected"] += 1;
    arrived();
    if (gate) await gate;
    res.setHeader("content-type", "application/json");
    if (fake.down && (catalog || sessionToolkits)) {
      res.statusCode = 503;
      return res.end(JSON.stringify({ error: "down" }));
    }
    if (catalog) {
      const page = Number((url.searchParams.get("cursor") ?? "p1").slice(1));
      if (fake.failPage === page) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: "page unavailable" }));
      }
      if (fake.dropPage === page) return void req.socket.destroy();
      if (fake.garblePage === page) return res.end("<html>bad gateway</html>");
      const start = fake.pages.slice(0, page - 1).reduce((sum, size) => sum + size, 0);
      const items = Array.from({ length: fake.pages[page - 1] ?? 0 }, (_, index) => ({ slug: `app${start + index}`, name: `App ${start + index} v${fake.edition}` }));
      return res.end(JSON.stringify({
        items,
        ...(fake.totals ? { total_items: fake.pages.reduce((sum, size) => sum + size, 0), current_page: page, total_pages: fake.pages.length } : {}),
        ...(page < fake.pages.length ? { next_cursor: `p${page + 1}` } : {}),
      }));
    }
    const session = { session_id: "session", mcp: { type: "http", url: `${url.origin}/mcp` }, config: { user_id: "user", multi_account: { enable: true, max_accounts_per_toolkit: 5 } } };
    if (sessionToolkits) {
      const slugs = asked.length ? asked : Object.keys(fake.connected);
      const items = slugs.flatMap((slug) => {
        const state = fake.connected[slug];
        return state ? [{ slug, connected_account: { id: accountId(slug), status: state.status } }] : [];
      });
      return res.end(JSON.stringify({ items }));
    }
    if (url.pathname.endsWith("/link")) return res.end(JSON.stringify({ redirect_url: "https://connect.composio.dev/fake" }));
    if (url.pathname.startsWith("/tool_router/session")) return res.end(JSON.stringify(session));
    if (url.pathname === "/auth_configs") return res.end(JSON.stringify({ items: [] }));
    if (url.pathname === "/connected_accounts") {
      // A project key that may not read the accounts leaves the inventory incomplete.
      if (fake.inventoryComplete === false) res.statusCode = 403;
      return res.end(JSON.stringify({ items: Object.entries(fake.connected).map(([slug, state]) => ({ id: accountId(slug), status: state.status, user_id: "user", toolkit: { slug } })) }));
    }
    if (req.method === "DELETE") return res.end(JSON.stringify({ success: true }));
    res.statusCode = 404;
    return res.end(JSON.stringify({ error: "not found" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return Object.assign(fake, {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  });
}

/** Whether `read` was still waiting once the stand-in held a request of its; the stand-in answers before this returns. */
export async function waitedOnService<T>(fake: FakeCatalogService, read: () => Promise<T>): Promise<{ waited: boolean; value: T }> {
  const open = fake.hold();
  const arrival = fake.arrival();
  let settled = false;
  const pending = read().then((value) => {
    settled = true;
    return value;
  });
  await Promise.race([pending, arrival]);
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  const waited = !settled;
  open();
  return { waited, value: await pending };
}
