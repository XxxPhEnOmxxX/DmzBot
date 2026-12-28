// The page is generated and committed. The merge queue runs every ratchet here, and not the page's own tests.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { APP_HOST_HTML, buildAppHostHtml } from "../build-app-host.ts";

it("shared/app-frame/app-host.html is what its build script makes", async () => {
  const current = readFileSync(APP_HOST_HTML, "utf8") === await buildAppHostHtml();
  expect(current, "stale: run node --experimental-strip-types scripts/build-app-host.ts").toBe(true);
});
