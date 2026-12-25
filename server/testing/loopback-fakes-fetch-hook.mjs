// Loaded with --import by a test's child process (an MCP proxy) that must reach the test's fake MCP server on loopback,
// which the server's fetch never reaches (safe-fetch.ts). It opens exactly the ports in DMZ_TEST_FAKE_PORTS to that
// process's fetch; everything else stays closed, and the product has no switch for this.
import { registerHooks } from "node:module";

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
      const open = (port) => ports().includes(port);
      export const serverFetch = () => (input, init) => {
        const at = new URL(input instanceof Request ? input.url : String(input));
        return ports().includes("*") || ((at.hostname === "127.0.0.1" || at.hostname === "localhost") && open(at.port)) ? globalThis.fetch(input, init) : real.safeFetch(input, init);
      };
      // A company MCP server's requests carry an \`mcp\` connector: the same hole. Any other connector stays real.
      export const connectorFetch = (connector) => !connector ? serverFetch() : (input, init) => {
        const at = new URL(input instanceof Request ? input.url : String(input));
        return connector.use === "mcp" && (ports().includes("*") || ((at.hostname === "127.0.0.1" || at.hostname === "localhost") && open(at.port)))
          ? globalThis.fetch(input, init) : real.connectorFetch(connector)(input, init);
      };
    ` };
  },
});
