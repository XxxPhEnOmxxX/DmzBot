// A server-mode fixture runs personal connections as a release does. The files here ask for the exception, each with its
// reason; a new one does not get in without a line, and a line whose file no longer asks leaves.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const EXCEPTIONS: Readonly<Record<string, string>> = {
  "server/connected-app-tools.e2e.test.ts": "how a bridge spells the app tools' names, on the company's Gmail",
  "server/email-draft-card.e2e.test.ts": "the draft card's save and send, on the company's Gmail",
  "server/index-13.test.ts": "connect cards and what the bot is told, on the company's Gmail",
  "server/index-14.test.ts": "per-bot connector tool grants, on the company's Gmail",
  "server/outside-payment.e2e.test.ts": "a payment through a company app in a conversation that read outside content",
  "server/runtime-roots.e2e.test.ts": "a turn parked on connect cards and run again",
  "server/setup-connect-card.e2e.test.ts": "the setup chat's connect card",
  "server/turn-taint.e2e.test.ts": "a company app's result marking the conversation as having read outside content",
  "server/trust-controls.e2e.test.ts": "approvals, sending limits and account scopes on the company's Gmail",
};
/** What names the switch without asking for it: the switch itself, what carries it, and their tests. */
const SWITCH = ["server/personal-connections-test-hook.ts", "server/personal-connections-test-hook.test.ts", "server/testing/company-apps.ts",
  "server/testing/fixture-fetch.ts", "scripts/testing/company-apps-ratchet.test.ts", "server/bot-box/env.test.ts"];

describe("fixtures that run without the rules of each person's own", () => {
  it("are exactly the listed ones", () => {
    const asking = ["server", "scripts", "src"].flatMap((folder) => readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.(ts|tsx|mjs)$/.test(file)).map((file) => `${folder}/${file.replaceAll("\\", "/")}`))
      .filter((file) => !SWITCH.includes(file) && /testing\/company-apps\.ts|DMZ_TEST_COMPANY_APPS/.test(readFileSync(join(ROOT, file), "utf8")));
    expect(asking.sort()).toEqual(Object.keys(EXCEPTIONS).sort());
  });
});
