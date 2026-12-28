// A bot writes Markdown, and Telegram takes plain text with each format's place beside it (Bot API, MessageEntity), so
// nothing is escaped and what came from outside makes no format of its own. Places count UTF-16 units, as strings do here.

export interface Entity {
  type: "bold" | "italic" | "strikethrough" | "code" | "pre" | "text_link";
  offset: number;
  length: number;
  url?: string;
  language?: string;
}

type Style = "bold" | "italic" | "strikethrough";
type Token =
  | { is: "text"; text: string }
  | { is: "code"; text: string }
  | { is: "link"; label: string; url: string }
  /** `pair`: whether the other end was found; without it the mark is text. */
  | { is: "mark"; mark: string; style: Style; opens: boolean; pair: boolean };

const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([\w+#.-]*)/;
const TITLE = /^ {0,3}#{1,6}[ \t]+(?=\S)/;
const LINK = /!?\[([^[\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/y;
const ADDRESS = /https?:\/\/[^\s<>)]+/y;
const ESCAPED = /[\\`*_~[\]()#>.!+|{}-]/;
const WORD = /[\p{L}\p{N}_]/u;
const STYLES: Record<string, Style> = { "**": "bold", __: "bold", "*": "italic", _: "italic", "~~": "strikethrough" };

function tokensOf(line: string): Token[] {
  const tokens: Token[] = [], open: Extract<Token, { is: "mark" }>[] = [], count = new Map<string, number>(), noEnd = new Set<string>();
  let plain = "";
  const flush = () => { if (plain) tokens.push({ is: "text", text: plain }); plain = ""; };
  const tally = (mark: string, by: number) => count.set(mark, (count.get(mark) ?? 0) + by);
  const matched = (pattern: RegExp, at: number) => { pattern.lastIndex = at; return pattern.exec(line); };

  for (let at = 0; at < line.length;) {
    const char = line[at]!;
    if (char === "\\" && ESCAPED.test(line[at + 1] ?? "")) { plain += line[at + 1]; at += 2; continue; }
    if (char === "h") {
      const found = matched(ADDRESS, at);
      if (found) {
        let end = at + found[0].length;
        while ("*_~".includes(line[end - 1]!)) end--;
        plain += line.slice(at, end);
        at = end;
        continue;
      }
    }
    if (char === "[" || (char === "!" && line[at + 1] === "[")) {
      const found = matched(LINK, at);
      if (found) { flush(); tokens.push({ is: "link", label: found[1]!, url: found[2]! }); at += found[0].length; continue; }
    }
    if (!"`*_~".includes(char)) { plain += char; at++; continue; }

    let end = at;
    while (line[end] === char) end++;
    const run = line.slice(at, end);
    if (char === "`") {
      const close = run.length > 2 || noEnd.has(run) ? -1 : line.indexOf(run, end);
      if (close < 0) { noEnd.add(run); plain += run; at = end; continue; }
      flush();
      tokens.push({ is: "code", text: line.slice(end, close) });
      at = close + run.length;
      continue;
    }

    const before = line[at - 1] ?? " ", after = line[end] ?? " ";
    // One star or an underscore inside a word is arithmetic or a name; two stars are always meant.
    const apart = (length: number, outside: string) => (char === "*" && length === 2) || !WORD.test(outside);
    let left = run.length > 3 ? 0 : run.length;
    if (!left) plain += run;
    while (left > 0) {
      const close = /\s/.test(before) ? undefined : [...new Set([open.at(-1)?.mark, char.repeat(2), char])]
        .find((mark) => mark !== undefined && mark[0] === char && mark.length <= left && count.get(mark) && apart(mark.length, after));
      if (close) {
        let from = open.pop()!;
        while (from.mark !== close) { tally(from.mark, -1); from = open.pop()!; }
        tally(close, -1);
        from.pair = true;
        flush();
        tokens.push({ is: "mark", mark: close, style: STYLES[close]!, opens: false, pair: true });
        left -= close.length;
        continue;
      }
      const mark = char.repeat(Math.min(left, 2));
      if (STYLES[mark] && !/\s/.test(after) && apart(mark.length, before)) {
        flush();
        const token = { is: "mark" as const, mark, style: STYLES[mark], opens: true, pair: false };
        tokens.push(token);
        open.push(token);
        tally(mark, 1);
      } else plain += mark;
      left -= mark.length;
    }
    at = end;
  }
  flush();
  return tokens;
}

export function toTelegram(markdown: string): { text: string; entities: Entity[] } {
  const entities: Entity[] = [], parts: string[] = [];
  let length = 0;
  const put = (text: string) => { parts.push(text); length += text.length; };
  const mark = (type: Entity["type"], from: number, more: Pick<Entity, "url" | "language"> = {}) => {
    if (length > from) entities.push({ type, offset: from, length: length - from, ...more });
  };

  function line(source: string, title: boolean): void {
    /** How many marks of each style are open, and where its present stretch began. */
    const held = new Map<Style, { depth: number; from: number }>();
    const enter = (style: Style) => { const now = held.get(style); if (now) now.depth++; else held.set(style, { depth: 1, from: length }); };
    const leave = (style: Style) => {
      const now = held.get(style)!;
      if (--now.depth) return;
      mark(style, now.from);
      held.delete(style);
    };
    /** Code takes no other mark, so those around it stop before it and go on after. */
    const apart = (write: () => void) => {
      for (const [style, { from }] of held) mark(style, from);
      write();
      for (const now of held.values()) now.from = length;
    };
    const code = (text: string) => apart(() => { const from = length; put(text); mark("code", from); });

    if (title) enter("bold");
    for (const token of tokensOf(source)) {
      if (token.is === "text") put(token.text);
      else if (token.is === "code") code(token.text);
      else if (token.is === "mark") {
        if (!token.pair) put(token.mark);
        else if (token.opens) enter(token.style);
        else leave(token.style);
      } else {
        const label = tokensOf(token.label).map((one) => (one.is === "mark" ? (one.pair ? "" : one.mark) : one.is === "link" ? one.label : one.text)).join("");
        if (!label.trim() || label === token.url) put(token.url);
        else if (/^https?:\/\//i.test(token.url)) { const from = length; put(label); mark("text_link", from, { url: token.url }); }
        else put(`${label} (${token.url})`);
      }
    }
    if (title) leave("bold");
  }

  const lines = markdown.split("\n");
  for (let at = 0; at < lines.length; at++) {
    if (at) put("\n");
    const source = lines[at]!, fence = FENCE.exec(source);
    if (fence) {
      let end = at + 1;
      while (end < lines.length && !(lines[end]!.trim().startsWith(fence[1]!) && /^[`~]+$/.test(lines[end]!.trim()))) end++;
      const from = length;
      put(lines.slice(at + 1, end).join("\n"));
      mark("pre", from, fence[2] ? { language: fence[2] } : {});
      at = end;
      continue;
    }
    const title = TITLE.exec(source);
    if (title) {
      let end = source.trimEnd().length;
      const whole = end;
      while (source[end - 1] === "#") end--;
      line(source.slice(title[0].length, end < whole && /\s/.test(source[end - 1]!) && end > title[0].length ? end : whole).trimEnd(), true);
    } else line(source.replace(/^(\s*)[*+] /, "$1- "), false);
  }

  const text = parts.join("");
  // The service takes no empty message.
  if (!text.trim()) return { text: markdown, entities: [] };
  // The inner of two over the same text was the first to end; the outer goes first.
  return { text, entities: entities.reverse().sort((a, b) => a.offset - b.offset || b.length - a.length) };
}

/** What a person wrote, with the address a word hides shown beside it: a bot reads the text alone. `entities` is what
 * the service sent, in whatever shape it came. */
export function fromTelegram(text: string, entities: unknown): string {
  const links = (Array.isArray(entities) ? entities : []).flatMap((one: unknown) => {
    const { type, offset, length, url } = Object(one) as Record<string, unknown>;
    if (type !== "text_link" || typeof url !== "string" || !Number.isInteger(offset) || !Number.isInteger(length)) return [];
    const from = offset as number, end = from + (length as number);
    return from >= 0 && end > from && end <= text.length && text.slice(from, end) !== url ? [{ end, url: url.replace(/\s+/g, " ") }] : [];
  }).sort((a, b) => a.end - b.end);
  let out = "", last = 0;
  for (const { end, url } of links) { out += `${text.slice(last, end)} (${url})`; last = end; }
  return out + text.slice(last);
}
