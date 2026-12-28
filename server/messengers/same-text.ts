// What is left of a text to tell whether it is one sent to many (spec 2026-12-27-97, section 5): without what changes from
// one person to the next. Another word makes another text, and that is not seen.

const GREETINGS = [
  "oi", "ola", "alo", "opa", "e ai", "bom dia", "boa tarde", "boa noite", "tudo bem", "tudo bom", "como vai", "prezado", "prezada", "prezados", "caro", "cara",
  "hi", "hello", "hey", "good morning", "good afternoon", "good evening", "how are you", "dear",
];
/** A greeting, with up to three words of who it is to when a mark closes them: "Bom dia, dona Ana!". */
const GREETING = new RegExp(`^[^\\p{L}]*(?:${GREETINGS.map((one) => one.replace(" ", "[^\\p{L}]+")).join("|")})(?!\\p{L})(?:(?: *, *| +)\\p{L}+(?: +\\p{L}+){0,2} *(?=[,!:\\n]))?`, "u");

const plain = (text: string): string => text.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase();
const wordsOf = (text: string): string[] => text.match(/\p{L}+/gu) ?? [];

/** `name`: how the person who gets it is known. */
export function sameTextOf(text: string, name = ""): string {
  let rest = plain(text);
  for (let before = ""; before !== rest;) { before = rest; rest = rest.replace(GREETING, ""); }
  const theirs = new Set(wordsOf(plain(name)));
  return wordsOf(rest).filter((word) => !theirs.has(word)).join("");
}
