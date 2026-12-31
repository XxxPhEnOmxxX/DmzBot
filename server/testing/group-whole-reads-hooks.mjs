// Loaded with --import by tests alone: in that process only, the modes "follows" and "acts" of a messenger's group are
// there (WHOLE_READS of shared/messengers.ts), which the product keeps off until they are proven. Security invariant: no
// setting and no environment variable reaches it, and nothing of the product imports it (whole-reads-hook-ratchet).
import { registerHooks } from "node:module";

const target = new URL("../../shared/messengers.ts", import.meta.url).href;
const declared = /export const WHOLE_READS = (?:false|true);/;

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== target) return result;
    const own = String(result.source);
    if (!declared.test(own)) throw new Error("WHOLE_READS is no longer declared as this hook expects.");
    return { ...result, source: own.replace(declared, "export const WHOLE_READS = true;") };
  },
});
