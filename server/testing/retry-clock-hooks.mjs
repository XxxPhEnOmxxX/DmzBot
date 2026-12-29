// Loaded with --import in isolated fixtures when DMZ_TEST_RETRY_CLOCK=1: a routine run's automatic second start waits a
// second instead of 15, and a run waiting for its conversation to be free looks again every second instead of every 30,
// and a run stopped for memory starts again a second later instead of 30, so a fixture can watch a retry without sitting through it. Whether a run is retried, and how often, does not change.
import { registerHooks } from 'node:module';

const dataDir = process.env.DMZ_DATA_DIR;
if (!dataDir || dataDir !== process.env.HOME || process.env.DMZ_TEST_RETRY_CLOCK !== '1') {
  throw new Error('The retry clock requires an explicitly isolated fixture');
}
const seams = new Map([
  [new URL('../routine-recovery.ts', import.meta.url).href, [
    ['export const ROUTINE_RETRY_MS = 15_000;', 'export const ROUTINE_RETRY_MS = 1_000;'],
    ['export const ROUTINE_BUSY_RECHECK_MS = 30_000;', 'export const ROUTINE_BUSY_RECHECK_MS = 1_000;'],
  ]],
  [new URL('../host/team-notices.ts', import.meta.url).href, [['export const MEMORY_RETRY_MS = 30_000;', 'export const MEMORY_RETRY_MS = 1_000;']]],
]);
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (!seams.has(url)) return result;
    let source = String(result.source);
    for (const [from, to] of seams.get(url)) {
      if (source.split(from).length !== 2) throw new Error(`Retry clock seam changed: ${from}`);
      source = source.replace(from, to);
    }
    return { ...result, source };
  },
});
