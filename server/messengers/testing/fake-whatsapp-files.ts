// Where WhatsApp keeps files, on this machine: what a person sent is there under its cipher, and what the account sends
// comes there under its own. The connection reaches it through the agent that ships, whose names are resolved and dialled
// here (whatsapp-qr-test.worker.ts), so what that agent refuses is refused here too.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { aesEncryptGCM, hkdf, hkdfInfoKey, proto, type BinaryNode, type MediaType } from "baileys";

const MAC = 10, PART = 65_536, HOST = "mmg.whatsapp.net";
const sha = (data: Uint8Array) => createHash("sha256").update(data).digest();

const keysOf = (mediaKey: Uint8Array, type: MediaType) => { const all = Buffer.from(hkdfSync("sha256", mediaKey, "", hkdfInfoKey(type), 112)); return { iv: all.subarray(0, 16), cipherKey: all.subarray(16, 48), macKey: all.subarray(48, 80) }; };

/** What a message says of a file it brings. */
export interface FakeFile { url: string; directPath: string; mediaKey: Buffer; fileSha256: Buffer; fileEncSha256: Buffer; fileLength: number; mimetype: string }
/** What the phone does when it is asked to send a file again. */
export type FakePhoneAnswer = "again" | "no" | "silent";

export async function startFakeFiles() {
  const kept = new Map<string, Buffer>(), moved = new Map<string, string>(), handed = new Map<string, number>(), got: string[] = [], put: string[] = [];
  let ids = 0, taking = true, under = 0;
  const http = createServer((req, res) => {
    const { pathname } = new URL(req.url!, `https://${HOST}`);
    void (async () => {
      if (req.method === "POST") {
        const parts: Buffer[] = [];
        for await (const part of req) parts.push(part as Buffer);
        put.push(pathname);
        if (!taking) return res.writeHead(500).end("{}");
        const path = `/up/${++ids}`;
        kept.set(path, Buffer.concat(parts));
        return res.end(JSON.stringify({ url: `https://${HOST}${path}`, direct_path: path }));
      }
      got.push(pathname);
      const to = moved.get(pathname), bytes = kept.get(pathname);
      if (to) return res.writeHead(302, { location: to }).end();
      if (!bytes) return res.writeHead(404).end();
      under += 1;
      res.once("close", () => { under -= 1; });
      for (let at = 0; at < bytes.length && !res.destroyed; at += PART) {
        const part = bytes.subarray(at, at + PART);
        handed.set(pathname, (handed.get(pathname) ?? 0) + part.length);
        if (!res.write(part)) await Promise.race([once(res, "drain"), once(res, "close")]);
        // The network between them is not this fast, and what is refused has time to be.
        await new Promise((done) => { setImmediate(done); });
      }
      return res.end();
    })().catch(() => { res.destroy(); });
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");

  const answers: FakePhoneAnswer[] = [], phoneAsked: string[] = [], ofMessage = new Map<string, { file: FakeFile; bytes: Buffer }>();
  return {
    port: (http.address() as AddressInfo).port,
    /** The paths asked for, and those something was sent to. */
    got, put, phoneAsked,
    /** `type`: the one its key is made for. */
    keep(bytes: Buffer, type: MediaType = "document", more: Partial<FakeFile> = {}): FakeFile {
      const mediaKey = randomBytes(32), { cipherKey, iv, macKey } = keysOf(mediaKey, type), cipher = createCipheriv("aes-256-cbc", cipherKey, iv);
      const sealed = Buffer.concat([cipher.update(bytes), cipher.final()]), whole = Buffer.concat([sealed, createHmac("sha256", macKey).update(iv).update(sealed).digest().subarray(0, MAC)]);
      const directPath = `/v/${++ids}`;
      kept.set(directPath, whole);
      return { url: `https://${HOST}${directPath}`, directPath, mediaKey, fileSha256: sha(bytes), fileEncSha256: sha(whole), fileLength: bytes.length, mimetype: "application/octet-stream", ...more };
    },
    /** What the account sent, as who it is for reads it. */
    open({ directPath, mediaKey }: { directPath?: string | null; mediaKey?: Uint8Array | null }, type: MediaType): Buffer {
      const whole = kept.get(directPath!)!, { cipherKey, iv, macKey } = keysOf(mediaKey!, type), sealed = whole.subarray(0, -MAC);
      if (!createHmac("sha256", macKey).update(iv).update(sealed).digest().subarray(0, MAC).equals(whole.subarray(-MAC))) throw new Error("The file does not open.");
      const cipher = createDecipheriv("aes-256-cbc", cipherKey, iv);
      return Buffer.concat([cipher.update(sealed), cipher.final()]);
    },
    sealed: (path: string) => kept.get(path)!,
    /** One bit of it is another. */
    spoil(path: string): void { const bytes = Buffer.from(kept.get(path)!); bytes[20]! ^= 1; kept.set(path, bytes); },
    move(path: string, to: string): void { moved.set(path, to); },
    /** WhatsApp let go of it, and the phone still has it. */
    lose(id: string, file: FakeFile, ...next: FakePhoneAnswer[]): void { ofMessage.set(id, { file, bytes: kept.get(file.directPath)! }); kept.delete(file.directPath); answers.push(...next); },
    refuseUploads: (refuses: boolean) => { taking = !refuses; },
    /** How many files are being handed over. */
    under: () => under,
    handed: (path: string) => handed.get(path) ?? 0,
    /** The phone is asked for the file of a message again. What WhatsApp tells the account, if anything. */
    async askedAgain(asked: BinaryNode, rmr: BinaryNode): Promise<BinaryNode | null> {
      const id = asked.attrs.id!, had = ofMessage.get(id), how = answers.shift() ?? "silent";
      phoneAsked.push(id);
      if (how === "silent" || !had) return null;
      const { ResultType } = proto.MediaRetryNotification, directPath = `/again/${++ids}`;
      if (how === "again") kept.set(directPath, had.bytes);
      const value = proto.MediaRetryNotification.encode({ stanzaId: id, ...(how === "again" ? { directPath, result: ResultType.SUCCESS } : { result: ResultType.NOT_FOUND }) }).finish(), iv = randomBytes(12);
      const sealed = aesEncryptGCM(value, hkdf(had.file.mediaKey, 32, { info: "WhatsApp Media Retry Notification" }), iv, Buffer.from(id));
      return { tag: "notification", attrs: { id, type: "mediaretry", from: asked.attrs.to!, t: "1800000000" }, content: [rmr, { tag: "encrypt", attrs: {}, content: [{ tag: "enc_p", attrs: {}, content: sealed }, { tag: "enc_iv", attrs: {}, content: iv }] }] };
    },
    async close(): Promise<void> { http.closeAllConnections(); await new Promise((done) => { http.close(done); }); },
  };
}
