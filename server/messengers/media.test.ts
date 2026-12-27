import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openMessengers } from "./db.ts";
import type { IncomingMedia, MediaSink } from "./driver.ts";
import type { Received } from "./intake.ts";
import { createMedia, type MediaDeps } from "./media.ts";

const KEY = "k".repeat(43), PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
let dir: string, store: ReturnType<typeof openMessengers>;
let allowed: boolean, up: boolean, files: Record<string, Buffer | Error | "hangs">, limits: Record<IncomingMedia["kind"], number>;
let asked: string[], saved: { name: string; mime: string; bytes: Buffer; uploadId: string }[], removed: string[], told: string[], heard: string[];
let save: MediaDeps["save"], hear: MediaDeps["hear"];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-messenger-media-"));
  store = openMessengers(dir);
  allowed = true; up = true; files = {}; asked = []; saved = []; removed = []; told = []; heard = [];
  limits = { image: 100, document: 100, audio: 100, voice: 100 };
  save = async (chunks, name, mime, uploadId) => {
    const parts: Uint8Array[] = [];
    for await (const part of chunks) parts.push(part);
    const bytes = Buffer.concat(parts);
    saved.push({ name, mime, bytes, uploadId });
    return { path: `/store/${uploadId}`, name, mime, bytes: bytes.length };
  };
  hear = async ({ path, mime }) => { heard.push(`${path} ${mime}`); return { text: "bring the invoice" }; };
  store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('talk', 'c', ?, 'direct', x'00', 1)").run("r".repeat(43));
});
afterEach(() => { vi.useRealTimers(); store.close(); rmSync(dir, { recursive: true, force: true }); });

const waits = (media: readonly IncomingMedia[], key = KEY) => {
  const number = Number(store.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES ('talk', ?, 1, 1)").run(key).lastInsertRowid);
  store.db.prepare("UPDATE inbox SET sealed = ? WHERE number = ?").run(store.seal("incoming", `inbox/${number}`, JSON.stringify({ is: "message", media, text: "see", missed: false })), number);
};
const item = (media: readonly IncomingMedia[], key = KEY): Received => ({
  channel: "c", conversation: "talk", who: { person: "ana" }, bot: "bot", link: "l", by: "owner", changes: [],
  messages: [{ key, at: 1, forwarded: false, missed: false, media }],
});
const make = () => createMedia({
  store, allowed: () => allowed, limits: () => limits, save: (...all) => save(...all), hear: (...all) => hear(...all), remove: (paths) => { removed.push(...paths); },
  tell: (conversation, bot) => { told.push(`${conversation} ${bot}`); },
  media: () => (up ? async (ref: string, to: MediaSink) => {
    asked.push(ref);
    const file = files[ref];
    if (file === "hangs") return new Promise<void>(() => {});
    if (file instanceof Error) throw file;
    for (let at = 0; at < file!.length; at += 8) await to.write(file!.subarray(at, at + 8));
  } : null),
});
const take = async (media: readonly IncomingMedia[]) => { waits(media); return (await make().take(item(media))).get(KEY); };

describe("a file that comes by a channel", () => {
  it("is kept as an attachment under the name and the type it came with", async () => {
    files = { p: PNG, d: Buffer.from("%PDF") };
    const found = await take([{ ref: "p", kind: "image", mime: "image/png", name: "press.png" }, { ref: "d", kind: "document", mime: "application/pdf", name: "note.pdf" }]);
    expect(found).toEqual([
      expect.objectContaining({ kind: "image", name: "press.png", path: expect.stringMatching(/^\/store\//), mime: "image/png", bytes: PNG.length }),
      expect.objectContaining({ kind: "document", name: "note.pdf", mime: "application/pdf", bytes: 4 }),
    ]);
    expect(saved.map(({ bytes }) => bytes)).toEqual([PNG, Buffer.from("%PDF")]);
    expect(heard).toEqual([]);
  });

  it("with sound is also transcribed, a voice note with no type as Ogg", async () => {
    files = { v: Buffer.from("OggS"), a: Buffer.from("ID3") };
    const found = await take([{ ref: "v", kind: "voice" }, { ref: "a", kind: "audio", mime: "audio/mpeg" }]);
    expect(heard.map((one) => one.split(" ")[1])).toEqual(["audio/ogg", "audio/mpeg"]);
    expect(found!.map(({ words }) => words)).toEqual(["bring the invoice", "bring the invoice"]);
  });

  it("that nobody could transcribe stays a file, with the reason", async () => {
    files = { v: Buffer.from("OggS") };
    hear = async () => ({ unheard: "no-converter" });
    expect(await take([{ ref: "v", kind: "voice" }])).toEqual([expect.objectContaining({ path: expect.any(String), unheard: "no-converter" })]);
  });

  it("without the permission is not fetched at all, and the person is told once", async () => {
    allowed = false;
    const media: IncomingMedia[] = [{ ref: "p", kind: "image" }, { ref: "d", kind: "document" }];
    expect(await take(media)).toEqual([expect.objectContaining({ not: "not-allowed" }), expect.objectContaining({ not: "not-allowed" })]);
    await make().take(item(media));
    expect({ asked, saved, told }).toEqual({ asked: [], saved: [], told: ["talk bot"] });
  });

  it("past what the connection takes is refused by the bytes that arrive, whatever size was said, and leaves nothing", async () => {
    files = { d: Buffer.alloc(101) };
    expect(await take([{ ref: "d", kind: "document", bytes: 5 }])).toEqual([expect.objectContaining({ not: "too-large" })]);
    expect(saved).toEqual([]);
    limits.document = 0;
    store.db.exec("DELETE FROM inbox");
    asked = [];
    expect(await take([{ ref: "d", kind: "document" }])).toEqual([expect.objectContaining({ not: "unsupported" })]);
    expect(asked).toEqual([]);
  });

  it("is refused when the store has no room", async () => {
    files = { d: Buffer.from("x") };
    save = async () => { throw Object.assign(new Error("full"), { status: 507 }); };
    expect(await take([{ ref: "d", kind: "document" }])).toEqual([expect.objectContaining({ not: "no-room" })]);
  });
});

describe("a message delivered again", () => {
  it("fetches and transcribes nothing twice, also in another run of the server", async () => {
    files = { v: Buffer.from("OggS") };
    const media: IncomingMedia[] = [{ ref: "v", kind: "voice" }], first = await take(media);
    expect((await make().take(item(media))).get(KEY)).toEqual(first);
    expect({ asked, heard: heard.length }).toEqual({ asked: ["v"], heard: 1 });
  });

  it("keeps each file to the message it came in", async () => {
    files = { a: Buffer.from("a"), b: Buffer.from("b") };
    const other = "o".repeat(43);
    waits([{ ref: "a", kind: "document" }]);
    waits([{ ref: "b", kind: "document" }], other);
    const media = make(), one = (await media.take(item([{ ref: "a", kind: "document" }]))).get(KEY)!, two = (await media.take(item([{ ref: "b", kind: "document" }], other))).get(other)!;
    expect(one[0]!.path).not.toBe(two[0]!.path);
  });

  it("comes again while the file cannot be fetched, and goes on without it after three minutes", async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    files = { d: new Error("reset") };
    const media: IncomingMedia[] = [{ ref: "d", kind: "document" }], one = make();
    waits(media);
    await expect(one.take(item(media))).rejects.toThrow();
    up = false;
    await expect(one.take(item(media))).rejects.toThrow();
    vi.advanceTimersByTime(3 * 60_000);
    expect((await one.take(item(media))).get(KEY)).toEqual([expect.objectContaining({ not: "failed" })]);
  });

  it("does not wait for a service that sends nothing", async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    files = { d: "hangs" };
    const media: IncomingMedia[] = [{ ref: "d", kind: "document" }];
    waits(media);
    const taking = expect(make().take(item(media))).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    await taking;
  });

  it("that in the end is nobody's leaves no file behind", async () => {
    files = { d: Buffer.from("x") };
    const [file] = (await take([{ ref: "d", kind: "document" }]))!;
    make().drop("talk", [KEY]);
    expect(removed).toEqual([file!.path]);
  });
});
