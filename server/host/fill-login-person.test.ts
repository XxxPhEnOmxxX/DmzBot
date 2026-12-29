// fill_login on a server (2026-12-17-38): a login a person saved from a card in their private chat is typed into a page
// only in their own turns. The page, the store and the reader are real; only the browser is a fake.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { loginPlace } from "../../shared/logins.ts";
import { memberAudience, type Audience } from "../audience.ts";
import { BotLogins } from "../bot-logins.ts";
import type { OnePasswordLogins } from "../onepassword.ts";
import type { BotRecord } from "../store.ts";
import { FakeLoginPage, LOGIN_FORM } from "../testing/fake-login-page.ts";
import { VaultStore } from "../vault-store.ts";
import { createFillLoginTurn } from "./fill-login-turn.ts";
import { createVaultReaders } from "./vault-readers.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const ANA = `p_${"a".repeat(22)}`, BIA = `p_${"b".repeat(22)}`;
const bot = withOnly({ id: "b1", name: "Shared", browser: true, browserProfile: "" }, "browser") as unknown as BotRecord;
const onePassword = { items: () => [], hasAutofillLogins: () => false, fresh: async () => {}, markUsed: () => {} } as unknown as OnePasswordLogins;
// Each conversation: whose it is, and who asked for the turn running in it.
const THREADS: Record<string, { audience: Audience; actor: string | null }> = {
  anas: { audience: memberAudience(ANA), actor: ANA },
  bias: { audience: memberAudience(BIA), actor: BIA },
  routine: { audience: memberAudience(ANA), actor: null },
  "bia-in-anas": { audience: memberAudience(ANA), actor: BIA },
  room: { audience: "team", actor: ANA },
};

let page: FakeLoginPage | null = null;
afterEach(() => { page?.close(); page = null; });

function setup() {
  const store = new VaultStore({ dataDir: mkdtempSync(join(tmpdir(), "dmz-fill-person-")) });
  const logins = new BotLogins(store, onePassword, () => [bot]);
  const readers = createVaultReaders({ audienceOf: (threadId) => THREADS[threadId]!.audience, personOf: () => "", actorOf: (threadId) => THREADS[threadId]!.actor });
  const save = (username: string, password: string, person?: string) => store.create({ ...loginPlace("bank.test"), username, password, source: person ? "card" : "settings", bots: ["b1"], ...(person ? { person } : {}) });
  const fill = async (threadId: string, username?: string) => {
    page?.close();
    page = new FakeLoginPage("https://bank.test/sign-in", LOGIN_FORM);
    const typed: string[] = [];
    const { fillLoginForTurn } = createFillLoginTurn({
      place: () => "browser", current: (one) => one, builtInBrowserOn: () => true, browserSelectable: () => true, moveToBrowser: () => true, myChrome: () => false,
      target: async () => ({ session: "s", spec: { command: "agent-browser", env: {} }, env: {} }), claim: () => true,
      withSecretInput: (_session, _spec, run) => run(), logins, reader: readers.turn, onePasswordTrouble: () => undefined, remember: () => {},
      loginInput: () => ({ engine: (args) => page!.engine(args), insertText: async (text) => { typed.push(text); await page!.insertText(text); }, press: (key) => page!.press(key), click: (selector) => page!.click(selector) }),
      stepContext: () => ({ threadId, turnId: null }) as never,
    });
    const answer = await fillLoginForTurn(bot, { botId: "b1", threadId, generation: "g1" }, username, false);
    return { answer, typed: typed.join("\n") };
  };
  return { save, fill, logins };
}

describe("fill_login and a login one person saved on a server", () => {
  it("fills it for her, and for no other turn, not even naming her account", async () => {
    const { save, fill } = setup();
    save("ana@acme.test", "ana-pass-314159", ANA);
    expect((await fill("anas")).typed).toContain("ana-pass-314159");
    for (const threadId of ["bias", "routine", "bia-in-anas", "room"]) {
      for (const username of [undefined, "ana@acme.test"]) {
        const tried = await fill(threadId, username);
        expect(tried.answer.ok, threadId).toBe(false);
        expect(tried.typed, threadId).toBe("");
        expect(tried.answer.text, threadId).not.toContain("ana@acme.test");
      }
    }
  });

  it("uses her own over the company's same account, and the company's for everyone else", async () => {
    const { save, fill } = setup();
    save("shared@acme.test", "company-pass-1");
    save("shared@acme.test", "ana-pass-314159", ANA);
    expect((await fill("anas", "shared@acme.test")).typed).toContain("ana-pass-314159");
    const bias = await fill("bias", "shared@acme.test");
    expect(bias.typed).toContain("company-pass-1");
    expect(bias.typed).not.toContain("ana-pass-314159");
  });
});
