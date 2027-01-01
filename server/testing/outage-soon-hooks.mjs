// Loaded with --import by tests alone: in that process only, a messenger's channel counts as fallen after five seconds
// out instead of ten minutes (messengers/supervisor.ts). No setting and no environment variable reaches it.
import { registerHooks } from "node:module";

const target = new URL("../messengers/supervisor.ts", import.meta.url).href;
const declared = "const OUT_MS = 10 * 60_000;";

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== target) return result;
    const own = String(result.source);
    if (!own.includes(declared)) throw new Error("OUT_MS is no longer declared as this hook expects.");
    return { ...result, source: own.replace(declared, "const OUT_MS = 5_000;") };
  },
});
