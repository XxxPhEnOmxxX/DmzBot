// What the server asks of the messages a service approved beforehand, before one is used (spec, section 6).
import { createHash } from "node:crypto";

import type { ChosenTemplate, MessengerTemplateView } from "../../shared/messengers.ts";
import { MessengerError } from "../identity/messengers.ts";
import { asksToStop } from "./blocks.ts";
import type { MessageTemplate, MessengerConnection } from "./driver.ts";

/** Ours. A character is one as read, so an emoji counts once. */
export const FIELD_MAX_CHARS = 200;
const FIELD = /\{\{(\w+)\}\}/g;
const ONE_LINE = /^[^\t\n\v\f\r\u0085\u2028\u2029]*$/;

/** The text as it gets there. Null unless each of its fields, and no other, has one line that is not empty. */
export function rendered({ text, fields }: Pick<MessageTemplate, "text" | "fields">, values: Readonly<Record<string, string>>): string | null {
  const fits = (field: string) => {
    if (!Object.hasOwn(values, field)) return false;
    const value = values[field]!;
    return value.trim() !== "" && ONE_LINE.test(value) && [...value].length <= FIELD_MAX_CHARS;
  };
  if (Object.keys(values).length !== new Set(fields).size || !fields.every(fits)) return null;
  return text.replace(FIELD, (whole, field: string) => (Object.hasOwn(values, field) ? values[field]! : whole));
}

/** Why it cannot be turned on, or null. A reminder has no field, so that nothing of what waits can go in it. */
export function refusalToOffer({ usable, fields }: Pick<MessageTemplate, "usable" | "fields">, { reminder }: { reminder: boolean }): "state" | "unsupported" | "fields" | null {
  if (usable !== true) return usable;
  return reminder && fields.length ? "fields" : null;
}

/** An order to answer with one word: the verb, and the word right after it. */
const ORDERED = /(?<!\p{L})(?:responda|envie|digite|escreva|reply|send|text|type)(?:\s+(?:com|a palavra|with|the word))?\s*:?\s*["'“‘*]*(\p{L}+)(?!\p{L})/giu;

/** Whether the text itself tells how to stop, by a word the server takes as a stop when it is typed. The first message to
 * someone has to, where it cannot be added to it. */
export const saysHowToStop = (text: string): boolean => [...text.matchAll(ORDERED)].some(([, word]) => asksToStop(word!));

/** Tells a text that changed since it was seen. */
export const markOf = (text: string): string => createHash("sha256").update(text).digest("base64url");
export type OfferedTemplate = MessageTemplate;

const keyOf = ({ name, language }: { name: string; language: string }) => `${language}/${name}`;
/** Security: turned on for the text and the category that were seen, and no other: the service lets both be edited. */
export const asSeen = (chosen: Pick<ChosenTemplate, "mark" | "category">, listed: MessageTemplate): boolean => chosen.mark === markOf(listed.text) && chosen.category === listed.category;

export function viewOfTemplates(list: readonly MessageTemplate[], chosen: readonly ChosenTemplate[]): MessengerTemplateView[] {
  const by = new Map(chosen.map((one) => [keyOf(one), one]));
  return list.map((one) => {
    const had = by.get(keyOf(one)), same = had !== undefined && asSeen(had, one);
    return {
      name: one.name, language: one.language, category: one.category, text: one.text, fields: one.fields, state: one.state, usable: one.usable,
      mark: markOf(one.text), on: same && one.usable === true, reminder: same && had.reminder, changed: had !== undefined && !same, saysStop: saysHowToStop(one.text),
    };
  });
}

/** Ours: how old the list may be when something is about to leave with it. */
const FRESH_MS = 3_600_000;

export interface TemplateCatalogDeps {
  connectionOf(channel: string): Pick<MessengerConnection, "templates"> | null;
  chosenOf(channel: string): readonly ChosenTemplate[];
  now?: () => number;
}

/** The list of each channel as last read from the service: when its screen is opened, and when it is an hour old and
 * something is to leave. */
export function createTemplateCatalog({ connectionOf, chosenOf, now = Date.now }: TemplateCatalogDeps) {
  const kept = new Map<string, { at: number; list: readonly MessageTemplate[] }>();
  async function read(channel: string): Promise<readonly MessageTemplate[]> {
    const connection = connectionOf(channel);
    if (!connection) throw new MessengerError("off");
    const list = await connection.templates?.() ?? [];
    kept.set(channel, { at: now(), list });
    return list;
  }
  return {
    read,
    listed: (channel: string): readonly MessageTemplate[] | null => kept.get(channel)?.list ?? null,
    /** Those a bot may send by it now. */
    async usableOn(channel: string): Promise<(MessageTemplate & { reminder: boolean })[]> {
      const chosen = chosenOf(channel);
      if (!chosen.length) return [];
      const had = kept.get(channel), list = had && now() - had.at < FRESH_MS ? had.list : await read(channel);
      return list.flatMap((one) => {
        const on = chosen.find((other) => keyOf(other) === keyOf(one));
        return on && one.usable === true && asSeen(on, one) ? [{ ...one, reminder: on.reminder }] : [];
      });
    },
  };
}
export type TemplateCatalog = ReturnType<typeof createTemplateCatalog>;
