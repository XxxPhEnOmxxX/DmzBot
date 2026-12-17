// What a server-mode fixture may change about personal connections, having no bot box of its own. SECURITY: both need a
// build without the release mark and the fake box's key (bot-box/test-box-hook.ts), and are gone from a release bundle.
import { testBoxHook } from "./bot-box/test-box-hook.ts";

declare const __DMZ_RELEASE_BUILD__: boolean | undefined;

/** `company` (DMZ_TEST_COMPANY_APPS=1): no personal rules, for a test about something else that uses the company's mail;
 * the files that may ask are listed in scripts/testing/company-apps-ratchet.test.ts. `fake-box` (DMZ_TEST_PERSONAL_BOX=1):
 * the rules, as on a server whose box passed. */
export function testPersonalConnections(env: NodeJS.ProcessEnv, build: { test: boolean }, log: (line: string) => void = console.error): "company" | "fake-box" | null {
  if (typeof __DMZ_RELEASE_BUILD__ !== "undefined" && __DMZ_RELEASE_BUILD__) return null;
  if (!testBoxHook(env, build, () => {})) return null;
  const asked = env.DMZ_TEST_COMPANY_APPS === "1" ? "company" : env.DMZ_TEST_PERSONAL_BOX === "1" ? "fake-box" : null;
  if (asked) log(`personal connections: TEST BUILD HOOK ACTIVE - ${asked === "company" ? "no rules of each person's own" : "the bot box is taken as passed"}. This server is for tests only.`);
  return asked;
}
