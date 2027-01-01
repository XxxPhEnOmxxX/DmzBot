// Loaded with --import by tests alone: in that process only, a trigger of a group may be turned on also without the single
// line, which the product asks for (host/messenger-trigger-host.ts). Security invariant: no
// setting and no environment variable reaches it, and nothing of the product imports it.
import { registerHooks } from "node:module";

const target = new URL("../host/messenger-trigger-host.ts", import.meta.url).href;
const declared = "expires: () => singleLine?.() === true";

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== target) return result;
    const own = String(result.source);
    if (!own.includes(declared)) throw new Error("The guard of group triggers is no longer declared as this hook expects.");
    return { ...result, source: own.replace(declared, "expires: () => true") };
  },
});
