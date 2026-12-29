// Whether a text has one of the words a trigger waits for. The screen that tries a phrase and the server that decides use
// this same comparison, so they never disagree.

/** Without accents, since people write on a phone as it comes. */
export const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const EDGE = String.raw`[\p{L}\p{N}]`;

/** A word counts whole: with no letter or digit of any writing against it. Where words are written with no space between
 * them, as in Japanese, it is found only apart from the rest. */
export function matches(words: readonly string[], text: string): boolean {
  const said = plain(text);
  return words.some((word) => {
    const sought = plain(word).replace(/[\\^$.*+?()[\]{}|]/g, String.raw`\$&`);
    return sought !== "" && new RegExp(`(?<!${EDGE})${sought}(?!${EDGE})`, "u").test(said);
  });
}
