// `pnpm dev:server`: the harness from a source checkout as a company's server, at an address nothing resolves, with no
// mail leaving: `pnpm dev:seed` then signs the owner and one person in, and Vite's proxy (scripts/dev-proxy.ts) goes as
// them. `--server-mode` is accepted and ignored. It only runs on a DMZ_DATA_DIR of its own (server/dev-server-env.ts).
import { prepareDevServerEnvironment } from "./dev-server-env.ts";

try {
  prepareDevServerEnvironment(process.env, process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
await import("./index.ts");
