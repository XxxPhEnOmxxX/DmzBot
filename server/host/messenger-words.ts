// What a message of a messenger says to a bot of its files, and how someone else's words are kept apart from it: the same in
// a person's own conversation, a contact's and a group's.
import { escapeAttribute, TURN_IMAGE_MAX_BYTES, TURN_IMAGE_MAX_COUNT } from "../../src/lib/composer-attachments.ts";
import type { NotTaken, TakenFile } from "../messengers/media.ts";
import { defuse } from "../records-block.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";

const NOT_TAKEN = {
  "not-allowed": "server.messengers.fileNotAllowed", unsupported: "server.messengers.fileNotSupported", "too-large": "server.messengers.fileTooLarge",
  "no-room": "server.messengers.fileNoRoom", failed: "server.messengers.fileFailed",
} as const satisfies Record<NotTaken, ServerLineKey>;
const UNHEARD = {
  "no-voice-key": "server.messengers.unheardNoKey", "no-converter": "server.messengers.unheardNoConverter", unreadable: "server.messengers.unheardUnreadable",
  "too-long": "server.messengers.unheardTooLong", silent: "server.messengers.unheardSilent", failed: "server.messengers.unheardFailed", "over-limit": "server.messengers.unheardOverLimit",
} as const satisfies Record<NonNullable<TakenFile["unheard"]>, ServerLineKey>;

/** What a turn still takes of pictures. */
export interface ImageRoom { count: number; bytes: number }
export const imageRoom = (): ImageRoom => ({ count: TURN_IMAGE_MAX_COUNT, bytes: TURN_IMAGE_MAX_BYTES });

export const quoted = (text: string) => text.split(/\r\n|\r|\n/).map((line) => `> ${line}`).join("\n");
/** Security: only a file that came is attached, never one that a message names. */
export const untagged = (text: string) => text.replace(/<(?=\/?attached-(?:image|file)\b)/gi, "‹");
/** Recorded there and then by whoever wrote, as far as the service tells: a mark of the service's, no proof of whose voice
 * it is. Without a clear mark it is not. */
export const ownRecording = (file: TakenFile, others: boolean) => file.kind === "voice" && others === false;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 120);

/** `others`: not the request of whoever sent it. `images`: what this turn still takes of them; past it a picture is a file as any other. */
export function fileWords(language: string | undefined, file: TakenFile, others: boolean, images: ImageRoom): string[] {
  const name = oneLine(file.name), { path, bytes = 0, words, unheard } = file;
  if (path === undefined) return [serverLine(language, NOT_TAKEN[file.not ?? "failed"], { name })];
  const image = file.kind === "image" && file.mime?.startsWith("image/") === true && images.count > 0 && bytes <= images.bytes;
  if (image) { images.count -= 1; images.bytes -= bytes; }
  const tag = `<attached-${image ? "image" : "file"} path="${escapeAttribute(path)}" name="${escapeAttribute(name)}" />`;
  if (unheard) return [tag, serverLine(language, UNHEARD[unheard])];
  if (words === undefined) return [tag];
  if (ownRecording(file, others)) return [untagged(words), tag, serverLine(language, "server.messengers.recordedWords")];
  return [tag, `${serverLine(language, "server.messengers.audioWords")}\n${quoted(untagged(defuse(words)))}`];
}
