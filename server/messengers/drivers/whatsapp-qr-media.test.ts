// Files and voice notes by WhatsApp, with the library, its thread and the agent that ships, against the fake.
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import type { proto } from "baileys";
import { afterEach, describe, expect, it, vi } from "vitest";

import { oggBytes } from "../../testing/audio-fixtures.ts";
import { mediaSink, MediaTooLargeError, type Incoming, type IncomingMedia, type MediaKind, type OutMedia, type Outgoing } from "../driver.ts";
import type { FakeFile } from "../testing/fake-whatsapp-files.ts";
import { fixture, OURS, WAIT } from "../testing/whatsapp-qr-fixture.ts";

afterEach(() => { vi.restoreAllMocks(); });

const ANA = { phone: "5511900000002", lid: "90000000000002" }, MB = 1_000_000;
const folders = () => readdirSync(tmpdir()).filter((name) => name.startsWith("dmzbot-whatsapp-"));
let ids = 0;
const answer = (media: OutMedia, more: Partial<Outgoing> = {}): Outgoing => ({ conversation: `${OURS.lid}/${ANA.lid}`, id: `row-${++ids}-0`, reply: true, media, ...more });
const file = (kind: MediaKind, bytes: Buffer, mime: string, name = "a file"): OutMedia => ({ kind, name, mime, bytes: bytes.length, async *read() { for (let at = 0; at < bytes.length; at += 40_000) yield bytes.subarray(at, at + 40_000); } });

async function talking(options: Parameters<typeof fixture>[0] = {}) {
  const f = await fixture(options), ana = f.fake.person(ANA.phone, ANA.lid), { files } = f.fake;
  await f.ready();
  /** Ana writes it, and it is as the core has it. */
  const comes = async (message: proto.IMessage): Promise<Extract<Incoming, { is: "message" }>> => {
    const id = await ana.write(message, undefined, { attrs: { type: "media" } });
    return vi.waitFor(() => { const found = f.received.find(({ message: one }) => one.id === id); expect(found).toBeDefined(); return found!.message as Extract<Incoming, { is: "message" }>; }, WAIT);
  };
  /** The file of a message, brought whole; `max`, the most that is taken. */
  async function bring({ ref }: IncomingMedia, max = 100 * MB): Promise<Buffer> {
    const got: Buffer[] = [];
    await f.supervisor.connectionOf("one")!.media(ref, mediaSink(max, async (part) => { got.push(Buffer.from(part)); }));
    return Buffer.concat(got);
  }
  const document = async (given: Partial<FakeFile> = {}, bytes = randomBytes(300_000)) => {
    const kept = files.keep(bytes, "document", given), message = await comes({ documentMessage: { ...kept, fileName: "nota.pdf" } });
    return { bytes, kept, message, media: message.media![0]! };
  };
  const send = (message: Outgoing) => f.supervisor.connectionOf("one")!.send(message);
  return { ...f, ana, files, comes, bring, document, send };
}

/** How it failed: `status` when asking again would change nothing. */
const failure = (work: Promise<unknown>) => work.then(() => "it came", (error: Error & { status?: number }) => ({ name: error.name, final: typeof error.status === "number", words: `${error.message} ${JSON.stringify(error)}` }));

describe("a file that comes", () => {
  it("is handed over whole and as it was, of each kind", async () => {
    const f = await talking();
    for (const [type, message] of [
      ["image", (one: FakeFile) => ({ imageMessage: one })], ["audio", (one: FakeFile) => ({ audioMessage: one })], ["video", (one: FakeFile) => ({ videoMessage: one })], ["document", (one: FakeFile) => ({ documentMessage: one })],
    ] as const) {
      const bytes = randomBytes(200_000), { media } = await f.comes(message(f.files.keep(bytes, type)));
      expect((await f.bring(media![0]!)).equals(bytes), type).toBe(true);
    }
  }, 60_000);

  it("says whether it is a voice note of theirs, one passed on, or a file of sound", async () => {
    const f = await talking(), sound = () => f.files.keep(oggBytes(2), "audio", { mimetype: "audio/ogg; codecs=opus" });
    const said = await f.comes({ audioMessage: { ...sound(), ptt: true, seconds: 2 } }), passed = await f.comes({ audioMessage: { ...sound(), ptt: true, contextInfo: { isForwarded: true, forwardingScore: 1 } } }), song = await f.comes({ audioMessage: sound() });
    expect([said, passed, song].map(({ media, forwarded }) => [media![0]!.kind, forwarded ?? false])).toEqual([["voice", false], ["voice", true], ["audio", false]]);
    expect((await f.bring(said.media![0]!)).equals(oggBytes(2))).toBe(true);
  }, 60_000);

  it("spoiled on its way, or not the one the message tells of, never ends well, nor is it asked for again", async () => {
    const f = await talking(), spoiled = await f.document(), other = await f.document({ fileSha256: randomBytes(32) });
    f.files.spoil(spoiled.kept.directPath);
    for (const { media } of [spoiled, other]) expect(await failure(f.bring(media))).toMatchObject({ name: "Error", final: true });
    expect(f.files.phoneAsked).toEqual([]);
  }, 60_000);

  it("larger than its message says stops there", async () => {
    const f = await talking(), { kept, media } = await f.document({ fileLength: 200_000 }, randomBytes(8 * MB));
    expect(await failure(f.bring(media))).toMatchObject({ name: "MediaTooLargeError" });
    expect(f.files.handed(kept.directPath)).toBeLessThan(5 * MB);
  }, 60_000);

  it("is stopped by who takes it, with their own error, and the next one comes", async () => {
    const f = await talking(), { kept, media } = await f.document({}, randomBytes(8 * MB)), next = await f.document();
    await expect(f.bring(media, 100_000)).rejects.toBeInstanceOf(MediaTooLargeError);
    await vi.waitFor(() => { expect(f.files.under(), "nothing holds the rest of it").toBe(0); }, { timeout: 5000 });
    expect(f.files.handed(kept.directPath)).toBeLessThan(5 * MB);
    expect((await f.bring(next.media)).equals(next.bytes)).toBe(true);
  }, 60_000);

  it("is asked of the phone once when WhatsApp let it go, however often it is wanted", async () => {
    const f = await talking(), { bytes, kept, media, message } = await f.document();
    f.files.lose(message.id, kept, "again");
    expect((await f.bring(media)).equals(bytes)).toBe(true);
    expect((await f.bring(media)).equals(bytes)).toBe(true);
    expect(f.files.phoneAsked).toEqual([message.id]);
  }, 60_000);

  it("that the phone no longer has is given up, and one the phone says nothing of is still waited for", async () => {
    const f = await talking({ fileMs: 300 }), gone = await f.document(), quiet = await f.document();
    f.files.lose(gone.message.id, gone.kept, "no");
    expect(await failure(f.bring(gone.media))).toMatchObject({ final: true });
    f.files.lose(quiet.message.id, quiet.kept, "silent");
    for (let time = 0; time < 2; time += 1) expect(await failure(f.bring(quiet.media))).toMatchObject({ final: false });
    expect(f.files.phoneAsked).toEqual([gone.message.id, quiet.message.id]);
  }, 60_000);

  it("Security: is fetched from nowhere but WhatsApp, whatever its message says or WhatsApp answers", async () => {
    const f = await talking();
    const stranger = await f.document({ directPath: "", url: "https://files.example/x" }), inside = await f.document({ directPath: "", url: "https://inside.whatsapp.net/x" }), odd = await f.document({ directPath: "@files.example/x" });
    const [away, within] = [await f.document(), await f.document()];
    f.files.move(away.kept.directPath, "https://files.example/x");
    f.files.move(within.kept.directPath, "https://inside.whatsapp.net/x");
    for (const { media } of [stranger, inside, odd, away, within]) expect(await failure(f.bring(media))).toMatchObject({ final: true });
    expect(f.files.got).toEqual([away.kept.directPath, within.kept.directPath]);
  }, 60_000);

  it("Security: leaves nothing of its reference in the log or in an error", async () => {
    const lines: string[] = [], keep = (...all: unknown[]) => { lines.push(all.map(String).join(" ")); };
    for (const name of ["log", "info", "warn", "error"] as const) vi.spyOn(console, name).mockImplementation(keep);
    const f = await talking({ fileMs: 300 }), [spoiled, lost, away] = [await f.document(), await f.document(), await f.document()];
    f.files.spoil(spoiled.kept.directPath);
    f.files.lose(lost.message.id, lost.kept, "no");
    f.files.move(away.kept.directPath, "https://files.example/x");
    for (const { media } of [spoiled, lost, away]) lines.push(JSON.stringify(await failure(f.bring(media))));
    const all = lines.join("\n");
    for (const { kept, message } of [spoiled, lost, away]) for (const secret of [kept.directPath, kept.mediaKey.toString("base64"), message.id, ANA.lid, "nota.pdf", "files.example"]) expect(all).not.toContain(secret);
  }, 60_000);

  it("of 100 MB is never whole in memory", async () => {
    const f = await talking(), { bytes, kept, media } = await f.document({}, Buffer.alloc(100 * MB, 7));
    let taken = 0, most = 0, ahead: number | undefined;
    const before = process.memoryUsage().rss;
    await f.supervisor.connectionOf("one")!.media(media.ref, { async write(part) {
      if (ahead === undefined) { await new Promise((done) => { setTimeout(done, 1000); }); ahead = f.files.handed(kept.directPath); }
      taken += part.length; most = Math.max(most, process.memoryUsage().rss - before);
    } });
    expect(ahead! / MB, "who takes it slowly holds it back").toBeLessThan(20);
    expect(taken).toBe(bytes.length);
    expect(most / MB).toBeLessThan(60);
  }, 120_000);

  it("fails at once when the channel is closed under it", async () => {
    const f = await talking(), { media } = await f.document({}, randomBytes(8 * MB));
    let begun!: () => void;
    const started = new Promise<void>((done) => { begun = done; }), coming = failure(f.supervisor.connectionOf("one")!.media(media.ref, { write: async () => { begun(); await new Promise((done) => { setTimeout(done, 20); }); } }));
    await started;
    await f.supervisor.stop();
    expect(await coming).toMatchObject({ final: false });
  }, 60_000);
});

describe("a file that goes", () => {
  it("reaches the person as it was, with its name, its kind and what is said with it", async () => {
    const f = await talking(), photo = randomBytes(150_000), sheet = randomBytes(90_000), song = randomBytes(70_000);
    expect(await f.send(answer(file("image", photo, "image/png"), { text: "olhe" }))).toMatchObject({ is: "sent" });
    expect(await f.send(answer(file("document", sheet, "text/csv", "preços.csv")))).toMatchObject({ is: "sent" });
    expect(await f.send(answer(file("document", sheet, "text/csv", "preços.csv"), { text: "a tabela" }))).toMatchObject({ is: "sent" });
    expect(await f.send(answer(file("audio", song, "audio/mpeg")))).toMatchObject({ is: "sent" });
    expect(await f.send(answer(file("audio", song, "audio/mpeg"), { text: "ouça" })), "a sound takes no words").toEqual({ is: "refused", why: "unsupported" });
    const [image, plain, captioned, audio] = f.fake.sent.map(({ message }) => message);
    expect(image!.imageMessage).toMatchObject({ caption: "olhe", mimetype: "image/png" });
    expect(plain!.documentMessage).toMatchObject({ fileName: "preços.csv", mimetype: "text/csv" });
    const inside = captioned!.documentWithCaptionMessage!.message!.documentMessage!;
    expect(inside).toMatchObject({ caption: "a tabela", fileName: "preços.csv" });
    expect(audio!.audioMessage).toMatchObject({ mimetype: "audio/mpeg", ptt: false });
    expect(f.files.open(image!.imageMessage!, "image").equals(photo)).toBe(true);
    for (const one of [plain!.documentMessage!, inside]) expect(f.files.open(one, "document").equals(sheet)).toBe(true);
    expect(f.files.open(audio!.audioMessage!, "audio").equals(song)).toBe(true);
    expect(Number(image!.imageMessage!.fileLength)).toBe(photo.length);
  }, 60_000);

  it("as a voice note carries its mark, its length and its format", async () => {
    const f = await talking(), note = oggBytes(3.4);
    expect(await f.send(answer(file("voice", note, "audio/ogg")))).toMatchObject({ is: "sent" });
    const { audioMessage } = f.fake.sent[0]!.message;
    expect(audioMessage).toMatchObject({ ptt: true, seconds: 3, mimetype: "audio/ogg; codecs=opus" });
    expect(f.files.open(audioMessage!, "audio").equals(note)).toBe(true);
  }, 60_000);

  it("that WhatsApp does not take has not left, and goes when it is tried again", async () => {
    const f = await talking(), message = answer(file("document", randomBytes(5000), "text/csv"));
    f.files.refuseUploads(true);
    expect(await f.send(message)).toMatchObject({ is: "later" });
    expect(f.fake.sent).toEqual([]);
    f.files.refuseUploads(false);
    expect(await f.send(message)).toMatchObject({ is: "sent" });
    expect(f.fake.sent).toMatchObject([{ times: 1 }]);
  }, 60_000);

  it("that cannot be read has not left", async () => {
    const f = await talking(), broken: OutMedia = { ...file("document", randomBytes(5000), "text/csv"), async *read() { yield Buffer.from("half"); throw new Error("the disk is gone"); } };
    expect(await f.send(answer(broken))).toMatchObject({ is: "later" });
    expect([f.fake.sent, f.files.put]).toEqual([[], []]);
  }, 60_000);

  it("leaves nothing on the disk of this machine, sent, refused or cut short", async () => {
    const had = folders(), f = await talking(), mine = () => folders().filter((name) => !had.includes(name)), left = () => readdirSync(`${tmpdir()}/${mine()[0]}`);
    expect(mine()).toEqual([]);
    expect(await f.send(answer(file("image", randomBytes(5000), "image/png")))).toMatchObject({ is: "sent" });
    f.files.refuseUploads(true);
    expect(await f.send(answer(file("document", randomBytes(5000), "text/csv")))).toMatchObject({ is: "later" });
    expect(left()).toEqual([]);
    let go!: () => void;
    const stopped = f.send(answer({ ...file("document", randomBytes(5000), "text/csv"), async *read() { yield randomBytes(5000); go(); await new Promise(() => {}); } }));
    await new Promise<void>((done) => { go = done; });
    await vi.waitFor(() => { expect(left()).toHaveLength(1); }, WAIT);
    await f.supervisor.stop();
    expect(await stopped).toMatchObject({ is: "unknown" });
    expect(mine()).toEqual([]);
  }, 60_000);
});
