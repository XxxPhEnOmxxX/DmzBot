// Loaded with --import in fixtures when DMZ_TEST_DAYS is a folder: the process's clock is as many days away from the real
// one as <folder>/days says, read again as it runs, and what waits an hour, once or every hour, is done as soon as
// <folder>/hour-over is written, once for each time. Nothing of the server itself changes.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const folder = process.env.DMZ_TEST_DAYS;
if (folder) {
  const HOUR = 3_600_000, DAY = 24 * HOUR, RealDate = Date, every = globalThis.setInterval, once = globalThis.setTimeout;
  let skew = 0;
  const read = () => { try { skew = Number(readFileSync(join(folder, "days"), "utf8")) * DAY || 0; } catch { /* not written yet */ } };
  const written = () => { try { return statSync(join(folder, "hour-over")).mtimeMs; } catch { return 0; } };
  read();
  every(read, 20).unref();
  globalThis.Date = class extends RealDate {
    constructor(...given) { if (given.length) super(...given); else super(RealDate.now() + skew); }
    static now() { return RealDate.now() + skew; }
  };
  const onMark = (work, again) => {
    let seen = written();
    const timer = every(() => {
      const at = written();
      if (at <= seen) return;
      seen = at;
      if (!again) clearInterval(timer);
      work();
    }, 50);
    return timer;
  };
  globalThis.setInterval = (work, ms, ...given) => (ms === HOUR ? onMark(() => work(...given), true) : every(work, ms, ...given));
  // `promisify` reads the real one's own symbol, so everything but the call is kept.
  globalThis.setTimeout = Object.assign((work, ms, ...given) => (ms === HOUR ? onMark(() => work(...given), false) : once(work, ms, ...given)), once);
  for (const symbol of Object.getOwnPropertySymbols(once)) Object.defineProperty(globalThis.setTimeout, symbol, Object.getOwnPropertyDescriptor(once, symbol));
}
