/** Seconds of a whole Ogg/Opus file, by its pages (RFC 7845): the furthest position less the encoder's lead-in, at 48 kHz.
 * Undefined for another codec, a cut file, or bytes that are not Ogg to the end. */
export function oggOpusSeconds(bytes: Uint8Array): number | undefined {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let skip: number | undefined, end = 0n;
  for (let at = 0; at < file.length;) {
    if (at + 27 > file.length || file.toString("latin1", at, at + 4) !== "OggS") return undefined;
    const segments = file[at + 26]!, body = at + 27 + segments;
    if (body > file.length) return undefined;
    const next = file.subarray(at + 27, body).reduce((sum, length) => sum + length, body);
    if (next > file.length) return undefined;
    if (skip === undefined) {
      if (next - body < 19 || file.toString("latin1", body, body + 8) !== "OpusHead") return undefined;
      skip = file.readUInt16LE(body + 10);
    }
    // -1 on a page where no packet ends.
    const position = file.readBigInt64LE(at + 6);
    if (position > end) end = position;
    at = next;
  }
  return skip === undefined ? undefined : Math.max(0, Number(end) - skip) / 48_000;
}
