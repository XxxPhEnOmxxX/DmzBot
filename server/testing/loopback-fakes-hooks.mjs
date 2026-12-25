// Loaded only by identity/personal-mcp.e2e.test.ts, via --import. Server mode never reaches loopback (safe-fetch.ts), where
// that test's fake authorization and MCP servers are: this opens exactly their ports to the server's own fetch. It also
// stands a real credential broker where the bot box would (the box's own test hook runs none, and a person's server is
// mounted through the broker or not at all). Everything else stays closed, and the product has no switch for this.
import { mkdtempSync } from "node:fs";
import { registerHooks } from "node:module";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const actual = new URL("../safe-fetch.ts?actual", import.meta.url).href;
const mock = "dmz-test:safe-fetch";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith("/safe-fetch.ts") && context.parentURL !== mock) return { url: mock, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url !== mock) return nextLoad(url, context);
    return { format: "module", shortCircuit: true, source: `
      import * as real from ${JSON.stringify(actual)};
      export * from ${JSON.stringify(actual)};
      const ports = () => (process.env.DMZ_TEST_FAKE_PORTS ?? "").split(",");
      export const serverFetch = () => (input, init) => {
        const at = new URL(input instanceof Request ? input.url : String(input));
        return at.hostname === "127.0.0.1" && ports().includes(at.port) ? globalThis.fetch(input, init) : real.safeFetch(input, init);
      };
      // The managed Postiz' own fetch (\`apps\`) is the real one. A company MCP server's requests carry an \`mcp\` connector
      // and, at a listed port, go through the hole above like any other.
      export const connectorFetch = (connector) => !connector ? serverFetch() : (input, init) => {
        const at = new URL(input instanceof Request ? input.url : String(input));
        return connector.use === "mcp" && at.hostname === "127.0.0.1" && ports().includes(at.port)
          ? globalThis.fetch(input, init) : real.connectorFetch(connector)(input, init);
      };
    ` };
  },
});

const { botBox } = await import("../bot-box/box.ts");
const { openCredentialBroker } = await import("../bot-box/broker.ts");
const credentials = await openCredentialBroker({ socketPath: join(mkdtempSync(join(tmpdir(), "dmz-broker-")), "broker.sock") });
const bridge = createServer((socket) => {
  const upstream = connect(credentials.socketPath);
  socket.pipe(upstream).pipe(socket);
  upstream.on("error", () => socket.destroy());
});
await new Promise((resolve) => bridge.listen(0, "127.0.0.1", resolve));
bridge.unref();
const { mintForThread, touchThread, revoke, revokeThread, lookup } = credentials;
botBox.broker = () => ({ port: bridge.address().port, mintForThread, touchThread, revoke, revokeThread, lookup });
