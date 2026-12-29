// What the server asks of the messages a service approved beforehand, before one is used (spec, section 6).
import { asksToStop } from "./blocks.ts";
import type { MessageTemplate } from "./driver.ts";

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
