// Every place that can make, change or renew a public link (ADR 0026). With nobody watching, each one either asks the
// automation's mandate for that page or refuses; a new caller fails here until it is checked and listed.
// Behaviour of each: public-links-mandate.e2e.test.ts, mandate-gate.test.ts and public-links.test.ts (live folders).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const WRITE = /\b(?:links\??!?|publicLinks|publisher)\.(request|approve|byMandate|rotate|setExpiry|refresh|publish|publishFiles)\(/g;

it("lists every caller that writes a public link or the page behind one", () => {
  const found = new Map<string, Set<string>>();
  for (const name of readdirSync(SERVER, { recursive: true, encoding: "utf8" })) {
    if (!name.endsWith(".ts") || /\.test\.|(^|\/)(testing|node_modules)\//.test(name)) continue;
    for (const [, method] of readFileSync(join(SERVER, name), "utf8").matchAll(WRITE)) {
      const file = relative(SERVER, join(SERVER, name));
      found.set(file, (found.get(file) ?? new Set()).add(method!));
    }
  }
  expect(Object.fromEntries([...found].map(([file, methods]) => [file, [...methods].sort()]).sort())).toEqual({
    // The turn's own door: nobody there, only the mandate (mandate-publish.ts) or nothing.
    // The person's signed-in routes, which no turn can call, are the other two callers in this file.
    "routes/published-pages.ts": ["publish", "publishFiles", "request"],
    "pages/mandate-publish.ts": ["approve", "byMandate", "request"],
    // Only when the publish says so, which a turn with nobody there never does.
    "pages/publisher.ts": ["refresh"],
    "routes/public-links.ts": ["approve", "request", "rotate", "setExpiry"],
    // Refuses all of these with nobody there.
    "host/page-link-tool.ts": ["rotate", "setExpiry"],
    // App hosting, not a public link: the mandate's "send and pay" class at the door.
    "routes/app-hosting.ts": ["publish"],
  });
});
