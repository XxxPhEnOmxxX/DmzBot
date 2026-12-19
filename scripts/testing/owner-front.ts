// The built app of a server-mode fixture, for a browser a suite drives itself: every request goes over as `pnpm dev`'s
// proxy hands it (scripts/dev-proxy.ts), with the session on the API alone. The browser keeps no cookie, and the server
// relaxes no rule.
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";

import { FIXTURE_PUBLIC_URL } from "../../server/testing/fixture-fetch.ts";
import { devProxy } from "../dev-proxy.ts";

export interface OwnerFront {
  url: string;
  close(): Promise<void>;
}

export async function openOwnerFront(target: string, owner: { cookie: string }): Promise<OwnerFront> {
  const rules = Object.entries(devProxy(target, { publicUrl: FIXTURE_PUBLIC_URL, cookie: owner.cookie }));
  const api = rules.find(([path]) => path === "/api")![1].headers!;
  const { cookie: _session, ...outside } = api;
  const { hostname, port } = new URL(target);
  const server = createServer((incoming, answer) => {
    const isApi = incoming.url === "/api" || incoming.url?.startsWith("/api/");
    const forwarded = httpRequest({ hostname, port: Number(port), method: incoming.method, path: incoming.url, headers: { ...incoming.headers, ...(isApi ? api : outside) } }, (response) => {
      answer.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(answer);
    });
    forwarded.on("error", () => answer.destroy());
    answer.on("close", () => forwarded.destroy());
    incoming.pipe(forwarded);
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}
