// Loaded with --import by the index fixtures whose server-mode server must reach fake MCP and OAuth servers on loopback
// (server/index-9.test.ts). Server mode never reaches loopback (safe-fetch.ts), where those fakes are: this opens exactly
// the ports listed, one per line, in `fake-ports` under the server's own HOME, which the test writes once the fakes listen
// (the same hole as loopback-fakes-hooks.mjs, but the ports need not be known when the server starts). Everything else
// stays closed, and the product has no switch for this.
import { registerHooks } from "node:module";
import { basename } from "node:path";

// Only a fixture's disposable home (server/testing/index-fixture.ts makes it as dmz-api-test-*).
if (!process.env.HOME || !basename(process.env.HOME).startsWith("dmz-api-test-")) {
  throw new Error("The loopback stand-in requires an explicitly isolated fixture home");
}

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
      import { readFileSync } from "node:fs";
      import { join } from "node:path";
      import * as real from ${JSON.stringify(actual)};
      export * from ${JSON.stringify(actual)};
      const ports = () => { try { return readFileSync(join(process.env.HOME, "fake-ports"), "utf8").split(/\\s+/); } catch { return []; } };
      export const serverFetch = () => (input, init) => {
        const at = new URL(input instanceof Request ? input.url : String(input));
        return at.hostname === "127.0.0.1" && ports().includes(at.port) ? globalThis.fetch(input, init) : real.safeFetch(input, init);
      };
      // The managed Postiz' own fetch (\`apps\`) is the real one; an \`mcp\` connector goes through the hole at a listed port.
      export const connectorFetch = (connector) => !connector ? serverFetch() : (input, init) => {
        const at = new URL(input instanceof Request ? input.url : String(input));
        return connector.use === "mcp" && at.hostname === "127.0.0.1" && ports().includes(at.port)
          ? globalThis.fetch(input, init) : real.connectorFetch(connector)(input, init);
      };
    ` };
  },
});
