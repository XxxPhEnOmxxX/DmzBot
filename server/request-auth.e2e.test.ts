// A real server-mode server, asked the way a browser on its own machine asks: refused until it signs in, with reads
// included, while a script's token keeps working. The pairing, desktop-token and development-server cases of the local
// mode are gone with it (server mode refuses or lacks them: the ledger notes say where each is proved).
import { request } from "node:http";
import { describe, expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";

/** Headers set exactly as given: Chrome's Sec-Fetch-* and Origin, which a page cannot change. */
function raw(url: string, path: string, headers: Record<string, string>, method = "GET", body?: string) {
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
    const target = new URL(path, url);
    const call = request({ hostname: target.hostname, port: target.port, path: target.pathname, method, headers: { host: target.host, ...headers } }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }));
    });
    call.on("upgrade", (res, socket) => { socket.destroy(); resolve({ status: res.statusCode ?? 0, headers: res.headers, body: "" }); });
    call.on("error", reject);
    call.end(body);
  });
}

const fromPage = (origin: string) => ({ origin, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" });
const otherPage = { origin: "http://localhost:3000", "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "empty" };
const navigation = { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", "sec-fetch-user": "?1" };

const SECRET = "sk-live-secret-0123456789";

describe("a browser on a server-mode server's own machine", () => {
  it("is refused every read and write until it signs in, while a script's token and the person's cookie work", async () => {
    const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
    const url = fixture.info.url;
    try {
      for (const headers of [fromPage(url), otherPage, navigation]) {
        for (const [method, path] of [["GET", "/api/bots"], ["GET", "/api/config"], ["GET", "/api/auth/session"], ["GET", "/api/mcp/servers"], ["PATCH", "/api/config"]]) {
          const refused = await raw(url, path!, { ...headers, "content-type": "application/json" }, method, method === "PATCH" ? "{}" : undefined);
          expect(refused.status, `${method} ${path}`).toBe(401);
        }
      }
      const socket = await raw(url, "/api/desktop-viewer/vps/bot-x/websockify", {
        origin: url, upgrade: "websocket", connection: "Upgrade", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
      });
      expect(socket.status).toBe(401);
      // Public routes still answer a stranger: the sign-in page needs them.
      expect(await raw(url, "/api/health", fromPage(url)).then((answer) => JSON.parse(answer.body))).toMatchObject({ app: "dmzbot" });

      // The CLI is Node's fetch with the script token the owner minted.
      const cli = await fetch(`${url}/api/bots`, { headers: { authorization: `Bearer ${fixture.auth!.token}` } });
      expect(cli.status).toBe(200);
      // The person's own cookie, through the proxy, is a signed-in browser.
      expect((await fixture.api!("GET", "/api/bots")).status).toBe(200);
      // And a cookie is never honoured without the proxy's public origin: this machine's page, another origin's, gets nothing (refused outright).
      expect((await raw(url, "/api/bots", { ...otherPage, cookie: fixture.auth!.cookie })).status).toBe(403);
    } finally {
      await fixture.close();
    }
  }, 60_000);

  it("is not given the keys saved in an MCP server's arguments without a session", async () => {
    const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
    const url = fixture.info.url;
    try {
      const saved = await fixture.api!("POST", "/api/mcp/servers", { name: "docs", command: "npx", args: ["-y", "docs-mcp", "--api-key", SECRET] });
      expect(saved.status).toBe(201);
      const sessionless = await fixture.api!("GET", "/api/mcp/servers", undefined, { as: null });
      expect(sessionless.status).toBe(401);
      expect(JSON.stringify(sessionless.body)).not.toContain(SECRET);
      const fromThisMachine = await fetch(`${url}/api/mcp/servers`);
      expect(fromThisMachine.status).toBe(401);
      expect(await fromThisMachine.text()).not.toContain(SECRET);
      const signedIn = await fixture.api!("GET", "/api/mcp/servers");
      expect(signedIn.status).toBe(200);
      expect(JSON.stringify(signedIn.body)).toContain("docs");
    } finally {
      await fixture.close();
    }
  }, 60_000);
});
