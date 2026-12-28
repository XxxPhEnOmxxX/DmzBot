// fill_login for one turn: filled by the server as one browser action, answered with a status in words, never a value.
import { hasBrowser } from "../connections.ts";
import { loginPageCheck } from "../../shared/logins.ts";
import type { Surface } from "../../shared/wire.ts";
import type { BotLogins } from "../bot-logins.ts";
import { productName } from "../brand.ts";
import { BROWSER_CONTROL_REFUSAL } from "../browser-runtime.ts";
import type { StepContext } from "../browser-steps.ts";
import { CODE_FROM_INBOX, fillLogin, type FillConsent, type FillLoginDeps, type FillLoginOutcome, type LoginBrowserInput } from "../login-fill.ts";
import type { VaultReader } from "../vault-store.ts";
import { redactSecretsInText } from "../redact.ts";
import type { BotRecord } from "../store.ts";
import { surfaceLabel } from "../surface.ts";
import type { LoginMailCodes } from "./login-mail-codes.ts";

type Spec = { command: string; env: Record<string, string> };
type Turn = { botId: string; threadId: string; generation: string };
type Answer = { ok: boolean; text: string; needsCard?: true };

export interface FillLoginTurnDeps {
  place(bot: BotRecord, threadId: string): Surface | null;
  current(bot: BotRecord, threadId: string): BotRecord;
  builtInBrowserOn(): boolean;
  /** The bot's own browser can be this conversation's place on its next turn. */
  browserSelectable(bot: BotRecord): boolean;
  /** Continues this request in the bot's own browser once the turn ends; false when this turn cannot move. */
  moveToBrowser(turn: Turn): boolean;
  /** The bot's browser profile is the person's own Chrome. */
  myChrome(bot: BotRecord): boolean;
  /** Null while the browser engine is not installed. */
  target(bot: BotRecord, threadId: string): Promise<{ session: string; spec: Spec; env: NodeJS.ProcessEnv } | null>;
  claim(turn: Turn, resource: string): boolean;
  withSecretInput(session: string, spec: Spec, fill: () => Promise<FillLoginOutcome>, ctx: StepContext): Promise<FillLoginOutcome>;
  logins: Pick<BotLogins, "candidates" | "sitesFor" | "markUsed"> & { hasAutofillLogins?(botId: string, reader?: VaultReader): boolean };
  /** Whose saved logins a turn in this conversation reaches (host/vault-readers.ts). */
  reader(threadId: string): VaultReader;
  /** Why 1Password's logins may be missing just now. */
  onePasswordTrouble(): string | undefined;
  loginInput(session: string, spec: Spec, env: NodeJS.ProcessEnv): LoginBrowserInput;
  remember: FillLoginDeps["remember"];
  stepContext(bot: BotRecord, turn: Turn): StepContext;
  /** Absent where no mailbox can be read for a sign-in. */
  mailCodes?: Pick<LoginMailCodes, "find" | "offerConnect">;
  /** False once the turn that asked has ended. */
  turnActive?(turn: Turn): boolean;
}

const onlyInBrowser = () => `Saved logins are filled only in your own browser, the one your browser tools drive, where ${productName()} checks the page's site before it types a password`;

export function createFillLoginTurn(deps: FillLoginTurnDeps) {
  // Security: on a screen the server cannot prove which site a focused box belongs to, so a secret is never typed there.
  function elsewhere(bot: BotRecord, turn: Turn, place: Surface | null, signsInByEmail: boolean, consent: FillConsent): Answer {
    const current = deps.current(bot, turn.threadId);
    const where = place ? surfaceLabel(place) : null;
    const notHere = where ? `. On the screen of ${where} it cannot prove which site a box belongs to, so it never types one there` : "";
    const signIn = where ? `Call request_sign_in so the person signs in on ${where}.` : "Call request_sign_in instead.";
    if (!deps.browserSelectable(current)) {
      const why = !hasBrowser(current) || current.computer === "off" || !deps.builtInBrowserOn()
        ? "the built-in browser is off for you here"
        : "your browser is not available here: it is not installed yet, or this AI model cannot use browser tools";
      return { ok: false, text: where ? `${onlyInBrowser()}${notHere}, and ${why}. ${signIn}` : `fill_login works in the built-in browser, and this conversation has none. ${signIn}` };
    }
    const reader = deps.reader(turn.threadId), hasLogins = deps.logins.hasAutofillLogins?.(bot.id, reader) ?? deps.logins.sitesFor(bot.id, reader).length > 0;
    if (!signsInByEmail && !hasLogins) {
      const trouble = deps.onePasswordTrouble();
      return { ok: false, text: `You have no saved logins to fill${trouble ? ` (1Password could not be read just now: ${trouble})` : ""}. ${signIn}` };
    }
    // There is a login a yes would release, or an address: the card comes before the conversation moves.
    if (consent === "none") return { ok: false, needsCard: true, text: `${onlyInBrowser()}${notHere}.` };
    if (!deps.moveToBrowser(turn)) {
      return { ok: false, text: `${onlyInBrowser()}${notHere}, and this run cannot move to your browser. ${signIn} For runs like this to sign in by themselves, the person can choose Browser under where this bot works.` };
    }
    const chrome = deps.myChrome(current) ? ", which is the Chrome this installation can reach (My Chrome), with whatever sign-ins it has" : "";
    return { ok: false, text: `${onlyInBrowser()}${notHere}. ${productName()} is moving this conversation to your own browser${chrome}. End this turn now without using the screen tools: the request continues there with your browser tools. Open the site's sign-in page in that browser, then call fill_login.` };
  }

  async function connectMailbox(bot: BotRecord, turn: Turn, outcome: FillLoginOutcome): Promise<Answer> {
    const offer = await deps.mailCodes!.offerConnect(bot, turn).catch(() => ({ shown: false } as { shown: boolean; line?: string }));
    if (offer.shown) return { ok: outcome.ok, text: `${outcome.text} ${productName()} showed the person a secure Connect card for Gmail. End this turn now: you continue automatically once it is connected, then call fill_login again.` };
    return { ok: outcome.ok, text: `${outcome.text} ${offer.line ?? CODE_FROM_INBOX}` };
  }

  async function fillLoginForTurn(bot: BotRecord, capability: Turn, rawUsername: unknown, rawSubmit: unknown, rawEmail?: unknown, consent: FillConsent = "full"): Promise<Answer> {
    const threadId = capability.threadId;
    const place = deps.place(bot, threadId);
    const email = typeof rawEmail === "string" && rawEmail.trim() ? rawEmail.trim().slice(0, 320) : undefined;
    if (place !== "browser") return elsewhere(bot, capability, place, email !== undefined, consent);
    const current = deps.current(bot, threadId);
    if (!hasBrowser(current) || current.computer === "off" || !deps.builtInBrowserOn()) {
      return { ok: false, text: "The built-in browser is off for you here, so fill_login has nothing to fill. Call request_sign_in instead." };
    }
    const browser = await deps.target(current, threadId);
    if (!browser) return { ok: false, text: "The browser is not available on this computer right now. Call request_sign_in instead." };
    const { session, spec, env } = browser;
    if (!deps.claim(capability, `browser:${session}`)) {
      return { ok: false, text: "Another conversation is using this browser. Wait until it finishes, then call fill_login again." };
    }
    const username = typeof rawUsername === "string" ? rawUsername.slice(0, 512) : undefined;
    try {
      const outcome = await deps.withSecretInput(session, spec, () => fillLogin({
        username,
        ...(email ? { email } : {}),
        submit: rawSubmit !== false,
        consent,
        botId: bot.id,
        candidates: (host, pageUrl) => deps.logins.candidates(bot.id, host, pageUrl, deps.reader(threadId)),
        available: async () => deps.logins.sitesFor(bot.id, deps.reader(threadId)),
        trouble: deps.onePasswordTrouble,
      }, {
        ...deps.loginInput(session, spec, env),
        remember: deps.remember,
        turnActive: () => deps.turnActive?.(capability) !== false,
        ...(deps.mailCodes ? { emailCode: (ask) => deps.mailCodes!.find(current, capability, ask, () => deps.turnActive?.(capability) !== false) } : {}),
      }), deps.stepContext(current, capability));
      if (outcome.ok && outcome.loginId) deps.logins.markUsed(outcome.loginId);
      if (outcome.wantsMailbox && deps.mailCodes) return await connectMailbox(current, capability, outcome);
      return { ok: outcome.ok, text: outcome.text, ...(outcome.needsCard ? { needsCard: true as const } : {}) };
    } catch (error) {
      if (error instanceof Error && error.message === BROWSER_CONTROL_REFUSAL) {
        return { ok: false, text: "The person is using this browser right now. Wait for them to hand it back, then call fill_login again." };
      }
      const reason = error instanceof Error ? error.message : String(error);
      return { ok: false, text: `Could not fill the login: ${redactSecretsInText(reason, bot.id)} Call request_sign_in if it keeps failing.` };
    }
  }

  /** For the approval card: the site (origin) a fill_login would type on, and the username of the one saved login it would
   * use, or the address it would sign in with. No secret is read. */
  async function loginTarget(bot: BotRecord, turn: Turn, rawUsername: unknown, rawEmail?: unknown): Promise<{ site: string; login?: string; email?: string } | undefined> {
    const threadId = turn.threadId;
    if (deps.place(bot, threadId) !== "browser") return undefined;
    const current = deps.current(bot, threadId);
    if (!hasBrowser(current) || current.computer === "off" || !deps.builtInBrowserOn()) return undefined;
    const browser = await deps.target(current, threadId);
    if (!browser || !deps.claim(turn, `browser:${browser.session}`)) return undefined;
    const data = await deps.loginInput(browser.session, browser.spec, browser.env).engine(["get", "url"]);
    const pageUrl = typeof data?.url === "string" ? data.url : "";
    const page = loginPageCheck(pageUrl);
    if (!page.ok) return undefined;
    const site = new URL(pageUrl).origin;
    const email = typeof rawEmail === "string" ? rawEmail.trim().slice(0, 320) : "";
    if (email) return { site, email };
    const wanted = typeof rawUsername === "string" ? rawUsername.trim().toLowerCase() : "";
    const logins = (await deps.logins.candidates(bot.id, page.pageHost, pageUrl, deps.reader(threadId)))
      .filter((login) => !wanted || login.username.toLowerCase() === wanted);
    const login = logins.length === 1 ? logins[0]!.username.trim() : "";
    return { site, ...(login ? { login } : {}) };
  }

  return { fillLoginForTurn, loginTarget };
}
