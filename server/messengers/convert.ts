// Makes a message fit what a connection declares (spec, section 9). A model gets the format wrong now and
// then, and nobody should receive a broken table. Pure: the same message, ability and words give the same pieces.
import type { MediaKind, MessengerAbilities } from "./driver.ts";

/** A file of the conversation, by a name only the server knows how to open. */
export interface OutFile { ref: string; kind: MediaKind; name: string; mime: string; bytes: number }
/** A file made here, out of what did not fit in text. */
export interface MadeFile { kind: "document"; name: string; mime: string; content: string }
/** One message to the service. */
export interface Piece { text?: string; file?: OutFile | MadeFile; choices?: string[] }

export type ConvertLine = "tableInFile" | "tableOnWeb" | "tableName" | "textInFile" | "textOnWeb" | "textName" | "fileOnWeb" | "fileNotSent";
export interface ConvertTo {
  /** Where the person sees the conversation on the web; null for who has no web, who then gets everything in text. */
  link: string | null;
  /** Whether files may go. */
  media: boolean;
  signature?: string | null;
  say(line: ConvertLine, params?: Record<string, string>): string;
}

const LIST_ROWS = 8, LIST_COLUMNS = 4, MESSAGES = 3;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** Of a trimmed line. */
const DELIMITER = /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/;
const isRow = (line: string | undefined): line is string => line !== undefined && line.includes("|") && line.trim() !== "";
const cellsOf = (line: string) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll("\\|", "|"));

type Block = { is: "text"; text: string } | { is: "code"; text: string } | { is: "table"; head: string[]; rows: string[][] };

function blocksOf(text: string): Block[] {
  const blocks: Block[] = [], lines = text.split("\n");
  let plain: string[] = [];
  const flush = () => { if (plain.length) blocks.push({ is: "text", text: plain.join("\n") }); plain = []; };
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!, fence = FENCE.exec(line)?.[1];
    if (fence) {
      let end = at + 1;
      while (end < lines.length && !(lines[end]!.trim().startsWith(fence) && /^[`~]+$/.test(lines[end]!.trim()))) end++;
      flush();
      blocks.push({ is: "code", text: lines.slice(at, end + 1).join("\n") });
      at = end;
    } else if (isRow(line) && lines[at + 1]?.includes("|") && DELIMITER.test(lines[at + 1]!.trim())) {
      const rows: string[][] = [];
      let end = at + 2;
      for (; isRow(lines[end]); end++) rows.push(cellsOf(lines[end]!));
      flush();
      blocks.push({ is: "table", head: cellsOf(line), rows });
      at = end - 1;
    } else plain.push(line);
  }
  flush();
  return blocks;
}

const listOf = (head: readonly string[], rows: readonly string[][]) => rows.map(([first = "", ...rest]) => {
  const others = rest.map((cell, n) => (cell ? `${head[n + 1] ? `${head[n + 1]}: ` : ""}${cell}` : "")).filter(Boolean).join("; ");
  return `- ${first ? `**${first.replaceAll("**", "")}**` : ""}${first && others ? " — " : ""}${others}`;
}).join("\n");

/** Security: a cell may come from outside, and a spreadsheet runs what looks like a formula. A number or a phone is none. */
const cellOf = (raw: string) => {
  const cell = /^[=+@-]/.test(raw) && !/^[+-]?[\d\s().,%-]*$/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
};
/** The mark at the start is what makes a spreadsheet read the accents. */
const sheetOf = (rows: readonly (readonly string[])[]) => `\uFEFF${rows.map((row) => row.map(cellOf).join(",")).join("\r\n")}\r\n`;

type Style = MessengerAbilities["text"]["style"];
// What a mark may span stops at the next one, so no text made for it takes long.
const CODE_OR_ADDRESS = /(`[^`\n]+`|!?\[[^[\]\n]*\]\([^()\s]+\)|https?:\/\/[^\s)]+)/;
const MARKS = /\*\*(?=\S)((?:[^*]|\*(?!\*))+?\*?)(?<=\S)\*\*|(?<![\w*])\*(?=[^\s*])([^*]*[^\s*])\*(?![\w*])|~~(?=\S)([^~]+)(?<=\S)~~/g;

function marked(text: string, style: Style): string {
  const wrap = (mark: string, inner: string) => (style === "plain" ? inner : `${mark}${inner}${mark}`);
  return text.replace(MARKS, (_whole, bold?: string, slanted?: string, gone?: string) => {
    if (bold !== undefined) return wrap("*", marked(bold, style));
    return slanted !== undefined ? wrap("_", marked(slanted, style)) : wrap("~", marked(gone!, style));
  });
}
function lineIn(line: string, style: Style): string {
  const title = /^ {0,3}#{1,6}[ \t]+(\S.*)$/.exec(line)?.[1]?.trimEnd().replace(/(?<=\s)(?<!#)#+$/, "").trimEnd();
  if (title !== undefined) {
    const inner = lineIn(title.replaceAll("**", ""), "plain");
    return style === "plain" ? inner : `*${inner}*`;
  }
  return line.replace(/^(\s*)[*+] /, "$1- ").split(CODE_OR_ADDRESS).map((part, n) => {
    if (n % 2 === 0) return marked(part, style);
    if (part.startsWith("`")) return style === "plain" ? part.slice(1, -1) : part;
    const link = /^!?\[([^\]]*)\]\((.+)\)$/.exec(part);
    return link ? (link[1] && link[1] !== link[2] ? `${link[1]} (${link[2]})` : link[2]!) : part;
  }).join("");
}
const styled = (text: string, style: Style) => (style === "markdown" ? text : text.split("\n").map((line) => lineIn(line, style)).join("\n"));

const WHOLE = /`[^`\n]+`|\[[^[\]\n]*\]\([^()\s]*\)|https?:\/\/\S+/g;
/** How far past the limit a link is followed. */
const AHEAD = 2_000;
const ENDS = [/\n[^\S\n]*\n/g, /\n/g, /[.!?…]\s/g, /\s/g];

/** Where to end the first message, and what the next begins with. */
function cut(text: string, max: number): [string, string] {
  const fences: { from: number; to: number; open: string; close: string }[] = [];
  const near = text.slice(0, max + AHEAD);
  let at = 0, open: (typeof fences)[number] | null = null;
  for (const line of near.split("\n")) {
    const fence = FENCE.exec(line)?.[1];
    if (open) {
      if (fence?.startsWith(open.close) && line.trim() === fence) { open.to = at + line.length; open = null; }
    } else if (fence) fences.push(open = { from: at, to: near.length, open: line, close: fence });
    at += line.length + 1;
  }
  const whole = [...near.matchAll(WHOLE)].map((found) => ({ from: found.index, to: found.index + found[0].length })).concat(fences);
  const free = (point: number) => !whole.some(({ from, to }) => point > from && point < to);
  const parted = (point: number): [string, string] => [text.slice(0, point).trimEnd(), text.slice(point).replace(/^(?:[^\S\n]*\n)+|^[^\S\n]+/, "")];

  // A good end past the first third is better than a better one too early.
  for (const least of [max / 3, 0]) for (const end of ENDS) {
    const points = [...text.slice(0, max + 1).matchAll(end)].map((found) => found.index + (end === ENDS[2] ? 1 : 0)).filter((point) => point > least && point <= max && free(point));
    if (points.length) return parted(points.at(-1)!);
  }
  const first = fences[0];
  if (first?.from === 0) {
    const last = text.lastIndexOf("\n", max - first.close.length - 1);
    if (last > first.open.length) return [`${text.slice(0, last)}\n${first.close}`, `${first.open}\n${text.slice(last + 1)}`];
  }
  const half = max > 1 && /[\uD800-\uDBFF]/.test(text[max - 1]!) ? max - 1 : max;
  return [text.slice(0, half), text.slice(half)];
}

function split(text: string, max: number): string[] {
  const parts: string[] = [];
  let rest = text.replace(/^(?:[^\S\n]*\n)+/, "").trimEnd();
  while (rest.length > max) {
    const [head, tail] = cut(rest, max);
    if (head.trim()) parts.push(head);
    rest = tail;
  }
  if (rest.trim()) parts.push(rest);
  return parts;
}

export function convert(message: { text?: string; files?: readonly OutFile[]; choices?: readonly string[] }, can: MessengerAbilities, to: ConvertTo): Piece[] {
  const { max, style } = can.text, { link, say } = to, files: Piece[] = [], after: string[] = [];
  const room = (kind: MediaKind) => (to.media ? can.media.out[kind] : 0);
  const make = (name: string, mime: string, content: string): boolean => {
    if (Buffer.byteLength(content) > room("document")) return false;
    files.push({ file: { kind: "document", name, mime, content } });
    return true;
  };

  let tables = 0;
  const body = blocksOf(message.text ?? "").map((block) => {
    if (block.is === "code") return style === "plain" ? block.text.split("\n").filter((line) => !FENCE.test(line)).join("\n") : block.text;
    if (block.is === "text") return styled(block.text, style);
    const { head, rows } = block;
    const list = () => styled(listOf(head, rows), style);
    if (rows.length <= LIST_ROWS && head.length <= LIST_COLUMNS) return list();
    if (make(`${say("tableName")}-${tables + 1}.csv`, "text/csv", sheetOf([head, ...rows]))) { tables++; return say("tableInFile"); }
    return link === null ? list() : say("tableOnWeb", { link });
  }).join("\n");

  for (const file of message.files ?? []) {
    const kind = [file.kind, "document" as const].find((one) => file.bytes <= room(one) && room(one) > 0);
    if (kind) files.push({ file: { ...file, kind } });
    else after.push(link === null ? say("fileNotSent", { name: file.name }) : say("fileOnWeb", { name: file.name, link }));
  }

  const mark = style === "markdown" ? "**" : style === "messenger" ? "*" : "", signature = to.signature ? `${mark}${to.signature}${mark}` : "";
  const longest = can.choiceChars ?? Infinity, buttons = message.choices?.length && message.choices.length <= can.choices && message.choices.every((choice) => choice.length <= longest) ? [...message.choices] : undefined;
  if (message.choices?.length && !buttons) after.unshift(message.choices.map((choice, n) => `${n + 1}. ${choice}`).join("\n"));
  const under = (text: string) => [text.trim() ? text : "", ...after].filter(Boolean).join("\n\n");
  const signed = (text: string) => [signature, text].filter(Boolean).join("\n");

  let parts = split(signed(under(body)), max);
  if (parts.length > MESSAGES) {
    const before = files.length;
    // The whole answer goes in one file, its tables included.
    if (make(`${say("textName")}.md`, "text/markdown", message.text ?? "")) {
      files.splice(0, files.length, files[before]!, ...files.slice(0, before).filter(({ file }) => file && "ref" in file));
      parts = split(signed(under(say("textInFile"))), max);
    } else if (link !== null) parts = split(signed(under(say("textOnWeb", { link }))), max);
  }
  const pieces: Piece[] = parts.map((text) => ({ text }));
  if (buttons && pieces.length) pieces.at(-1)!.choices = buttons;
  // Alone, the signature goes with the file it signs.
  const [first] = files, mute = can.soundAlone && (first?.file?.kind === "audio" || first?.file?.kind === "voice");
  if (signature && parts.length === 1 && parts[0] === signature && first && !mute) return [{ text: signature, ...files[0] }, ...files.slice(1)];
  return [...pieces, ...files];
}
