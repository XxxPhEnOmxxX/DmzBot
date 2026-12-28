// Loaded with --import in fixtures when DMZ_TEST_LATER is a folder: the process lives as many hours later as
// <folder>/hours says when it starts, and what it does every hour it does as soon as <folder>/hour-over is there, once for
// each time that file is written. Nothing of the server itself changes.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const folder = process.env.DMZ_TEST_LATER;
if (folder) {
  const HOUR = 3_600_000, RealDate = Date, over = join(folder, "hour-over"), said = join(folder, "hours");
  const later = existsSync(said) ? Number(readFileSync(said, "utf8")) * HOUR : 0;
  globalThis.Date = class extends RealDate {
    constructor(...given) { if (given.length) super(...given); else super(RealDate.now() + later); }
    static now() { return RealDate.now() + later; }
  };
  const every = globalThis.setInterval;
  globalThis.setInterval = (work, ms, ...given) => {
    if (ms !== HOUR) return every(work, ms, ...given);
    const written = () => (existsSync(over) ? statSync(over).mtimeMs : 0);
    let seen = written();
    return every(() => { const at = written(); if (at > seen) { seen = at; work(...given); } }, 100);
  };
}
