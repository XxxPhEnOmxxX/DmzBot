// Loaded with --import in an isolated fixture: start-up throws in a tick right before the listen, as an `error` event
// nobody listens to would, so a test can see what becomes of an exception nothing catches there.
import { registerHooks } from "node:module";

const dataDir = process.env.DMZ_DATA_DIR;
if (!dataDir || dataDir !== process.env.HOME) throw new Error("The start-up exception requires an explicitly isolated fixture");
const index = new URL("../index.ts", import.meta.url).href, seam = "\nraiseListenFailure(server);";
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== index) return result;
    const source = String(result.source);
    if (source.split(seam).length !== 2) throw new Error("The start-up seam changed in server/index.ts");
    return { ...result, source: source.replace(seam, () => `\nprocess.nextTick(() => { throw new Error("test fault: start-up"); });${seam.slice(1)}`) };
  },
});
