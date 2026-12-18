// For a server-mode test about something else that uses the company's mail: the fixture runs without the rules of each
// person's own (server/personal-connections-test-hook.ts). Who may import this is a closed list
// (scripts/testing/company-apps-ratchet.test.ts).
import { TEST_BOX_HOOK_ENV } from "../bot-box/test-box-hook.ts";

export const COMPANY_APPS: Readonly<Record<string, string>> = { [TEST_BOX_HOOK_ENV]: "TestOnly_company-apps_0123456789abcdefABCDEF", DMZ_TEST_COMPANY_APPS: "1" };
