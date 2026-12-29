// Server mode: each person has a DmzBot of their own, made on their first authenticated request and never shared (spec
// 2026-12-13-04, "DmzBot próprio"). The place has no DmzBot of its own there.
import { ensureDefaultBot, type DefaultBotStore, type PersonalStart } from "../default-bot.ts";
import { flushLaterSaves } from "../save-batch.ts";
import { personKey } from "../person-key.ts";
import { withWritePurpose } from "../request-context.ts";
import { defaultBotPerson } from "../../shared/default-bot.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";

export interface OwnDmzBotDeps {
  store(): DefaultBotStore;
  dataDir: string;
  /** The directory's answer: only an active person is given a DmzBot. */
  active(key: string): boolean;
  /** Opens the person's main conversation (dmzbotOwnChat.claim), before anyone is told of the bot. */
  claim(bot: BotRecord): unknown;
  /** What the administrator's defaults for new bots take away from it. */
  limits?(bot: BotRecord): Partial<BotRecord>;
  /** What it has connected, once those limits are on it. */
  starts?: PersonalStart;
}

export function createOwnDmzBot(deps: OwnDmzBotDeps) {
  // The bot each person is known to have, so a later request costs a lookup and no read of the ledger.
  const known = new Map<string, string>();
  // ensureDefaultBot runs whole before the next request is served, so two at once for the same person still make one.
  function ensureForKey(person: string): BotRecord | null {
    const remembered = known.get(person);
    const present = remembered ? deps.store().bot(remembered) : undefined;
    if (present) return present;
    if (!deps.active(person)) return null;
    const existing = deps.store().bots.find((bot) => bot.defaultBot && defaultBotPerson(bot) === person);
    if (existing) { known.set(person, existing.id); return existing; }
    // The one write a GET may make for this: the first request makes the person's DmzBot.
    const made = withWritePurpose("own-dmzbot", () => { const bot = ensureDefaultBot(deps.store(), { dataDir: deps.dataDir, person, opened: (one) => void deps.claim(one), limits: deps.limits, starts: deps.starts }); flushLaterSaves(); return bot; });
    if (made) known.set(person, made.id);
    return made;
  }
  return {
    /** The DmzBot of the person this request comes from, made if they have none yet. */
    ensureFor(auth: RequestAuth): BotRecord | null {
      if (auth.kind !== "session" || !auth.session.identityPerson) return null;
      return ensureForKey(personKey(auth.session));
    },
    /** The same for a person named by their key (an inbox line about to reach someone who has not signed in yet). */
    ensureForKey,
  };
}
