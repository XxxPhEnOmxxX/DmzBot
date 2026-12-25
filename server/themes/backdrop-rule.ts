// The one piece of a theme's CSS that may be worn without the person's yes in a conversation that read outside content
// (ADR 0030): a single rule painting the chat backdrop. A closed grammar, not a CSS parser: what it does not know is refused.
// Security invariant: nothing it accepts may read differently in a window, so it takes no comment, escape, unquoted
// address or line break inside a string.
import { themeCssProblem } from "../../shared/theme.ts";

const WS = "[ \\t\\n\\r\\f]*";
const STRING = `(?:"[^"\\\\\\n\\r\\f]*"|'[^'\\\\\\n\\r\\f]*')`;
const sticky = (source: string) => new RegExp(source, "iy");
const OPEN = sticky(`${WS}\\[data-look=(?:"chat-backdrop"|'chat-backdrop')\\]${WS}\\{`);
const PROPERTY = sticky(`${WS}background(?:-color|-image|-size|-position|-repeat|-attachment|-origin|-clip|-blend-mode)?${WS}:`);
const CALL = sticky(`${WS}(?:url\\(${WS}${STRING}${WS}\\)|((?:repeating-)?(?:linear|radial|conic)-gradient|color-mix|rgba?|hsla?|oklab|oklch|var)\\()`);
const PLAIN = sticky(`${WS}(?:[#\\w.%+-]+|[,/])`);
const CLOSE = sticky(`${WS}\\)`);
const IMPORTANT = sticky(`${WS}!${WS}important`);
const END_OF_VALUE = sticky(`${WS}([;}])`);
const TAIL = sticky(`${WS}$`);

export function isBackdropRule(css: string): boolean {
  let at = 0;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const found = pattern.exec(css);
    if (found) at = pattern.lastIndex;
    return found;
  };
  if (themeCssProblem(css) || !take(OPEN)) return false;
  while (!take(sticky(`${WS}\\}`))) {
    if (!take(PROPERTY)) return false;
    let depth = 0;
    for (;;) {
      const call = take(CALL);
      if (call) depth += call[1] ? 1 : 0;
      else if (depth && take(CLOSE)) depth -= 1;
      else if (!take(PLAIN)) break;
    }
    take(IMPORTANT);
    const end = take(END_OF_VALUE);
    if (depth || !end) return false;
    if (end[1] === "}") break;
  }
  return Boolean(take(TAIL));
}
