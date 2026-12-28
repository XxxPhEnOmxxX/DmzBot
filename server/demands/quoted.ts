// Whether words were really said: a quote counts only as it stands in the message, whole words of it.
const plain = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
const WORD = /[\p{L}\p{N}]/u;

export function saysLiterally(message: string, quote: string): boolean {
  const text = plain(message), words = plain(quote);
  if (!WORD.test(words)) return false;
  for (let at = text.indexOf(words); at !== -1; at = text.indexOf(words, at + 1)) {
    const before = /.$/su.exec(text.slice(0, at))?.[0] ?? "", after = /^./su.exec(text.slice(at + words.length))?.[0] ?? "";
    const first = /^./su.exec(words)![0], last = /.$/su.exec(words)![0];
    if (!(WORD.test(before) && WORD.test(first)) && !(WORD.test(after) && WORD.test(last))) return true;
  }
  return false;
}
