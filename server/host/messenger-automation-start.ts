// An automation writes first to someone outside (spec 2026-12-27-97, sections 2 and 3, U2). Nobody says yes at the time, so
// security invariants: a phone only, proved by the run's own events; the service is asked only about a proved one; what was
// true before the service answered is asked again after it; and no more people a day than the mandate says.
import { redactSecretsInText } from "../redact.ts";
import type { TurnRef } from "../../shared/mandate.ts";
import type { MessageTemplate } from "../messengers/driver.ts";
import type { NotStarted, StartRequest } from "../messengers/starts.ts";
import type { StartOrigin } from "../messengers/start-rule.ts";
import { rendered, saysHowToStop } from "../messengers/templates.ts";
import type { OrderAsk, OrderEnd, Told, Way } from "./messenger-order.ts";
import { readRecipient, type Reached } from "./messenger-recipient.ts";
import type { SourceAnswer } from "./messenger-source.ts";

type Automation = Extract<StartOrigin, { way: "automation" }>;
/** `run`: the entry channel's run behind this turn (routes/channel-event.ts, `channelRunOf`). */
export interface AutomationTurn extends TurnRef { botId: string; run?(): { id: string; channel: string } | null }
/** Why the responsible is told: it did not reach the person. */
export type OutsideRule = Exclude<SourceAnswer, "proven"> | "no-channel" | "no-consent" | "day-limit";

export interface AutomationStartDeps {
  proves(turn: AutomationTurn, automation: string, phone: string): SourceAnswer;
  /** The mandate's number of the day; absent: none. */
  perDay(automation: string): number | undefined;
  /** Whether the mandate declares that who the automation writes to agreed to receive messages. */
  agreed(automation: string): boolean;
  /** The distinct people this automation wrote first in the last day, and whether this phone on the channel is one. */
  writtenToday(automation: string, channel: string, bot: string, phone: string): { people: number; among: boolean };
  /** The channels where this automation of this person may write to people outside now. */
  ways(bot: string, person: string, automation: string): Way[];
  templatesOn(channel: string): Promise<readonly MessageTemplate[]>;
  reach(asked: { channel: string; bot: string; by: string; phone: string; automation: string }): Promise<Reached>;
  start(asked: { conversation: string; bot: string; origin: Automation; text: string; matter: string; thread: string; template?: StartRequest["template"]; relation?: "agreed" }): { ok: true; id: string; until?: number } | { ok: false; why: NotStarted; at?: number };
  toUser(asked: { person: string; bot: string; text: string; origin: Automation }): boolean;
  /** Tells who answers for the automation, once in each run. */
  outsideRule(turn: AutomationTurn, why: OutsideRule): void;
}

const TEXT_MAX = 2_000, MATTER_MAX = 120;
const SAID: Record<OutsideRule, string> = {
  "not-authorised": "this automation is not authorised to write first to people outside. Whoever answers for it can authorise it on the web.",
  "tool-source": "only a connected app can be the source of a number.",
  "no-run": "only the run that received the event can write to the number it brought.",
  "app-changed": "you changed the app before looking up the number, so this run can no longer prove a number from it.",
  "not-in-source": "that number did not come from the source of this run, so it cannot be written to. Never write a number from anywhere else.",
  "no-country": "the number in this run's events came without its country code, so it cannot be written to. Never add one yourself: whoever answers for the automation can say on the web which country such numbers are of.",
  "invalid-number": "the number in this run's events is not a valid phone number, so it cannot be written to.",
  "no-channel": "this automation may not write first to people outside by any such channel.",
  "no-consent": "the authorization does not declare that the people agreed to receive messages. Tell whoever answers for this automation, who can declare it on the web, and do not try again.",
  "day-limit": "this automation already wrote to as many people as its authorisation allows in a day.",
};

export function createAutomationStart(deps: AutomationStartDeps) {
  const no = (text: string): Told => ({ ok: false, text: `Not done: ${text}` });

  return {
    async ask(turn: AutomationTurn, origin: Automation, asking: OrderAsk | OrderEnd): Promise<Told> {
      const { botId: bot, threadId } = turn, { person, automation } = origin;
      if ("close" in asking) return no("an automation cannot close a matter.");
      const { to, text: given, template: chosen, matter: about, channel: wanted, at } = asking;
      if (at !== undefined) return no("an automation writes when it runs, without at.");
      const meant = readRecipient(to), free = redactSecretsInText(given?.trim() ?? ""), matter = about.replace(/\s+/g, " ").trim();
      if (!meant || !("phone" in meant)) return no("give one person's phone, with + and the country. Never a name or a list.");
      const { phone } = meant;
      if (chosen && free) return no("give either text or a template, not both.");
      if (!chosen && (!free || free.length > TEXT_MAX)) return no(`the message has to have from 1 to ${TEXT_MAX} characters.`);
      if (!matter || matter.length > MATTER_MAX) return no(`the matter has to have from 1 to ${MATTER_MAX} characters.`);

      const refuse = (why: OutsideRule): Told => { deps.outsideRule(turn, why); return no(SAID[why]); };
      /** Everything that can stop being true while the service is asked; `on`: the channel already chosen. */
      function stands(on?: string): { ways: Way[] } | OutsideRule {
        const proof = deps.proves(turn, automation, phone);
        if (proof !== "proven") return proof;
        const max = deps.perDay(automation);
        if (max === undefined) return "not-authorised";
        const ways = deps.ways(bot, person, automation).filter(({ channel, name, finds }) => finds && (on === undefined ? wanted === undefined || channel === wanted || name.toLowerCase() === wanted.trim().toLowerCase() : channel === on));
        if (!ways.length) return "no-channel";
        // With more than one the call has to say which, and nothing leaves.
        if (ways.length > 1) return { ways };
        if (ways[0]!.templates && !deps.agreed(automation)) return "no-consent";
        const { people, among } = deps.writtenToday(automation, ways[0]!.channel, bot, phone);
        return !among && people >= max ? "day-limit" : { ways };
      }
      const first = stands();
      if (typeof first === "string") return refuse(first);
      if (first.ways.length > 1) return no(`say which channel: ${first.ways.map(({ name }) => name).join(", ")}.`);
      const way = first.ways[0]!;

      let text = free, template: StartRequest["template"];
      if (chosen && !way.templates) return no("that channel has no templates: give text.");
      if (way.templates) {
        // Who never heard from us takes only an approved one; who wrote may be given free words, which the start decides.
        const usable = (await deps.templatesOn(way.channel)).filter((one) => saysHowToStop(one.text));
        const help = usable.length ? `Approved there:\n${usable.map(({ name, language, fields }) => `${name} (${language})${fields.length ? `; fields: ${fields.join(", ")}` : ""}`).join("\n")}` : "No approved template on that channel may be sent.";
        if (!chosen) return no(`that service takes only an approved template. Call again with template {name, language, fields}, without text. ${help}`);
        const found = usable.filter((one) => one.name === chosen.name && (chosen.language === undefined || one.language === chosen.language));
        if (found.length !== 1) return no(`${found.length ? "give the language of that template." : "there is no such template that says how to stop."} ${help}`);
        const values = Object.fromEntries(Object.entries(chosen.fields ?? {}).map(([field, value]) => [field, redactSecretsInText(value.trim())])), filled = rendered(found[0]!, values);
        if (filled === null) return no(`give each field of the template, one line of up to 200 characters, and no other. ${help}`);
        text = filled;
        template = { ...found[0]!, values };
      }

      const reached = await deps.reach({ channel: way.channel, bot, by: person, phone, automation });
      const second = stands(way.channel);
      if (typeof second === "string") return refuse(second);
      if (reached.is === "no") return no(reached.why === "not-found" ? "nobody at that service has that phone." : `that person cannot be written to (${reached.why}).`);
      if (reached.is === "user") return deps.toUser({ person: reached.person, bot, text, origin }) ? { ok: true, text: "It is a user of yours, so it was told in their conversation with you." } : no("it is a user with no conversation with you to tell.");
      const started = deps.start({ conversation: reached.conversation, bot, origin, text, matter, thread: threadId, ...(template ? { template, relation: "agreed" as const } : {}) });
      if (!started.ok) return no(`it did not leave (${started.why}).`);
      return { ok: true, text: started.until === undefined ? "It is on its way." : `It goes at ${new Date(started.until).toISOString()}.` };
    },
  };
}
export type AutomationStart = ReturnType<typeof createAutomationStart>;
