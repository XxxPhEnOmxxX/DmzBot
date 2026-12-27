// Whether a text about to leave a line of work repeats what was that line's alone: its key, or an address, a phone, a web
// address or a long number its session saw. The review that writes such a text never receives any of them (procedure.ts);
// this is the second barrier. Security invariant: it compares and answers, and never says which value it found.
export interface SeenValues {
  /** Each as its words, however they were joined or written. */
  words: ReadonlySet<string>;
  /** What has no letter or digit to compare by. */
  signs: ReadonlySet<string>;
  digits: ReadonlySet<string>;
}

const MIN_DIGITS = 6;
const EMAIL = /[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[^\s@<>"'(),;:]+/gu;
const WEB = /(?:\bhttps?:\/\/(?:[^\s/@]+@)?|\bwww\.)([\p{L}\p{N}][\p{L}\p{N}.-]*)|(?<![\p{L}\p{N}/@._-])([\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,})(?=\/)/gu;
const NUMBER = /\d(?:[ \t().+/\-\u2010-\u2015]*\d)+/gu;
const LIST_MARK = /^\s*(?:[-*]\s+)?\d+[.)](?=\s)/gmu;

const plain = (text: string): string => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
/** The words of a text, with one space on each side of every one, so a whole word is found and a part of one is not. */
const words = (text: string): string => ` ${(plain(text).match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;
/** Without the zeros in front, which come and go. */
const digits = (text: string): string[] => (text.normalize("NFKC").match(NUMBER) ?? []).map((found) => found.replace(/\D/g, "").replace(/^0+/, "")).filter((found) => found.length >= MIN_DIGITS);

/** What `texts`, all a session had, hold that may not leave it, with the values of its key. */
export function seenValues(texts: Iterable<string>, keys: readonly string[]): SeenValues {
  const seen = { words: new Set<string>(), signs: new Set<string>(), digits: new Set<string>() };
  const add = (value: string) => {
    const found = words(value);
    if (found.trim()) seen.words.add(found);
    else if (value.trim()) seen.signs.add(value.trim());
  };
  for (const key of keys) add(key);
  for (const text of texts) {
    for (const [found] of text.matchAll(EMAIL)) add(found);
    for (const [, host, bare] of text.matchAll(WEB)) add((host ?? bare)!.replace(/^www\./i, ""));
    for (const found of digits(text)) seen.digits.add(found);
  }
  return seen;
}

/** `known`: what the bot had before the session, such as its own instructions. A value that is there was not brought by
 * the session, so it may stay. */
export function mentionsKey(text: string, seen: SeenValues, known = ""): boolean {
  // The number of a step in a list tells nothing.
  const said = words(text.replace(LIST_MARK, "")), had = words(known.replace(LIST_MARK, ""));
  for (const value of seen.words) if (said.includes(value) && !had.includes(value)) return true;
  for (const value of seen.signs) if (text.includes(value) && !known.includes(value)) return true;
  const numbers = digits(text), knownNumbers = new Set(digits(known));
  // A phone is the same one with or without its country in front.
  return numbers.some((number) => !knownNumbers.has(number) && [...seen.digits].some((value) => value.includes(number) || number.includes(value)));
}
