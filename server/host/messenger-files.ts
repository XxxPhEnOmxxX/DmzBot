// The files of the messengers in the attachment store: what comes in is kept as an upload of the web would be, and a
// voice note is made of a recording as it leaves.
import { join } from "node:path";

import { ATTACHMENTS_DIR, IMAGE_MAX_BYTES, openStoredFile, saveFile, saveImageUpload } from "../attachments.ts";
import { sniffRaster } from "../generated-image.ts";
import { AudioRefused, toVoice } from "../messengers/audio.ts";
import type { OutFile } from "../messengers/convert.ts";
import type { MediaDeps } from "../messengers/media.ts";

/** A picture only when its bytes are one that engines take; anything else is a file. */
export const keepIncoming: MediaDeps["save"] = async (chunks, name, mime, uploadId) => {
  if (!mime.toLowerCase().startsWith("image/")) return await saveFile(chunks, name, mime, { uploadId });
  // The connection's limit bounds it.
  const parts: Uint8Array[] = [];
  for await (const part of chunks) parts.push(part);
  const bytes = Buffer.concat(parts), real = bytes.length <= IMAGE_MAX_BYTES ? sniffRaster(bytes) : null;
  if (real) return { ...await saveImageUpload(bytes, real, uploadId), name };
  return await saveFile((async function* () { yield bytes; })(), name, mime, { uploadId });
};

export async function voiceNoteOf({ ref, mime }: OutFile, maxBytes: number, signal: AbortSignal): Promise<{ bytes: Buffer; mime: string } | null> {
  if (!openStoredFile(ref)) return null;
  try { return await toVoice({ path: join(ATTACHMENTS_DIR, ref), mime }, { maxBytes }, { signal }); }
  catch (error) {
    if (!signal.aborted) console.warn(`messengers: a voice note goes as a file (${error instanceof AudioRefused ? error.why : "failed"})`);
    return null;
  }
}
