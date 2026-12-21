export const ROOM_LINE_MAX_BYTES = 8 * 1024;
export const ROOM_WINDOW_MAX_BYTES = 48 * 1024;

export interface CappedLine {
  id: string;
  text: string;
  /** The whole line, present only when `text` is cut. */
  uncut?: string;
}

const NOTE_ROOM = 2 * 64;

const bytes = (text: string) => Buffer.byteLength(text, "utf8");

export function cutRoomLine(text: string, max = ROOM_LINE_MAX_BYTES): string {
  const size = bytes(text);
  if (size <= max) return text;
  const marker = `\n[Message cut: only its first part is shown; the whole message is ${size} bytes.]`;
  const encoded = Buffer.from(text, "utf8");
  let end = max - bytes(marker);
  while (end > 0 && (encoded[end]! & 0xc0) === 0x80) end -= 1;
  return encoded.subarray(0, end).toString("utf8") + marker;
}

const omittedNote = (count: number, first: boolean) =>
  `[${count} ${first ? "earlier " : ""}${count === 1 ? "message" : "messages"} omitted.]`;

/** Lines in `keep` are never cut nor dropped. Where the window starts is decided by every line's cut size, so it does not
 * move back when the line that started a turn is cut on a later one. */
export function capRoomWindow(
  lines: ReadonlyArray<{ id: string; text: string }>, keep: ReadonlySet<string>,
): { text: string; lines: CappedLine[] } {
  const cut = lines.map((line): CappedLine => {
    const text = cutRoomLine(line.text);
    return text === line.text ? line : { id: line.id, text, uncut: line.text };
  });
  const shown = cut.map((line, index) => (keep.has(line.id) ? lines[index]! : line));
  const size = (line: CappedLine) => bytes(line.text) + 1;
  if (cut.reduce((total, line) => total + size(line), 0) - 1 <= ROOM_WINDOW_MAX_BYTES) {
    return { text: shown.map((line) => line.text).join("\n"), lines: shown };
  }
  let room = ROOM_WINDOW_MAX_BYTES - NOTE_ROOM - cut.filter((line) => keep.has(line.id)).reduce((total, line) => total + size(line), 0);
  let start = cut.length;
  while (start > 0) {
    const line = cut[start - 1]!;
    if (!keep.has(line.id)) {
      if (size(line) > room) break;
      room -= size(line);
    }
    start -= 1;
  }
  const out: string[] = [];
  const kept: CappedLine[] = [];
  let skipped = 0;
  shown.forEach((line, index) => {
    if (index < start && !keep.has(line.id)) {
      skipped += 1;
      return;
    }
    if (skipped) out.push(omittedNote(skipped, kept.length === 0));
    skipped = 0;
    out.push(line.text);
    kept.push(line);
  });
  return { text: out.join("\n"), lines: kept };
}
