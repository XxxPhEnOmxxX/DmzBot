// WhatsApp on this machine: it speaks the real protocol to the real library, by `waWebSocketUrl` and
// `noiseCertificateRoot`, which the library has for this. The person who writes has keys of their own, so the cipher is
// exercised end to end. Every number and name is made up. No server that ships loads this file.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import {
  addTransactionCapability, aesDecryptCTR, aesDecryptGCM, aesEncryptCTR, Curve, decodeBinaryNode, encodeBinaryNode, encodeWAMessage, generateSignalPubKey, getBinaryNodeChild, getBinaryNodeChildren,
  derivePairingCodeKey, hkdf, hmacSign, initAuthCreds, makeCacheableSignalKeyStore, NOISE_WA_HEADER, proto, QueryIds, unpadRandomMax16, DEFAULT_CONNECTION_CONFIG,
  type AuthenticationCreds, type BinaryNode, type SignalDataSet, type SignalKeyStore, type SignalRepositoryWithLIDStore, type SocketConfig,
} from "baileys";
import { WebSocketServer, type WebSocket } from "ws";

import { startFakeFiles } from "./fake-whatsapp-files.ts";

const NOISE_NAME = Buffer.from("Noise_XX_25519_AESGCM_SHA256\0\0\0\0");
const SERVER = "s.whatsapp.net";
const PRE_KEYS_LEFT = 800;

const quiet: SocketConfig["logger"] = { level: "silent", child: () => quiet, trace() {}, debug() {}, info() {}, warn() {}, error() {} };

interface KeyPair { public: Uint8Array; private: Uint8Array }

/** The server's side of the Noise handshake, which the library has only as a client. */
function noiseServer(own: KeyPair, certificate: Uint8Array) {
  const ephemeral = Curve.generateKeyPair();
  let hash: Buffer = Buffer.from(NOISE_NAME), chain: Buffer = hash, key: Buffer = hash, count = 0;
  const seen = (data: Uint8Array) => { hash = createHash("sha256").update(hash).update(data).digest(); };
  const derive = (data: Uint8Array): [Buffer, Buffer] => {
    const out = Buffer.from(hkdfSync("sha256", data, chain, "", 64));
    return [out.subarray(0, 32), out.subarray(32)];
  };
  const mix = (data: Uint8Array) => { [chain, key] = derive(data); count = 0; };
  const iv = (at: number) => { const out = Buffer.alloc(12); out.writeUInt32BE(at, 8); return out; };
  const lock = (secret: Buffer, at: number, data: Uint8Array, bound?: Buffer) => {
    const cipher = createCipheriv("aes-256-gcm", secret, iv(at));
    if (bound) cipher.setAAD(bound);
    return Buffer.concat([cipher.update(data), cipher.final(), cipher.getAuthTag()]);
  };
  const unlock = (secret: Buffer, at: number, data: Uint8Array, bound?: Buffer) => {
    const cipher = createDecipheriv("aes-256-gcm", secret, iv(at));
    if (bound) cipher.setAAD(bound);
    cipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([cipher.update(data.subarray(0, -16)), cipher.final()]);
  };
  const seal = (data: Uint8Array) => { const out = lock(key, count++, data, hash); seen(out); return out; };
  const open = (data: Uint8Array) => { const out = unlock(key, count++, data, hash); seen(data); return out; };
  return {
    hello(client: Uint8Array): Uint8Array {
      seen(NOISE_WA_HEADER);
      seen(client);
      seen(ephemeral.public);
      mix(Curve.sharedKey(ephemeral.private, client));
      const fixed = seal(own.public);
      mix(Curve.sharedKey(own.private, client));
      return proto.HandshakeMessage.encode({ serverHello: { ephemeral: ephemeral.public, static: fixed, payload: seal(certificate) } }).finish();
    },
    finish({ static: fixed, payload }: { static: Uint8Array; payload: Uint8Array }) {
      const client = open(fixed);
      mix(Curve.sharedKey(ephemeral.private, client));
      const login = open(payload), [reads, writes] = derive(Buffer.alloc(0));
      let read = 0, written = 0;
      return { login, open: (data: Uint8Array) => unlock(reads, read++, data), seal: (data: Uint8Array) => lock(writes, written++, data) };
    },
  };
}

/** Splits what arrives into frames, each after its size in three bytes. */
function frames(take: (frame: Buffer) => void) {
  let rest = Buffer.alloc(0), begun = false;
  return (data: Buffer) => {
    rest = Buffer.concat([rest, data]);
    if (!begun) {
      if (rest.length < NOISE_WA_HEADER.length) return;
      rest = rest.subarray(NOISE_WA_HEADER.length);
      begun = true;
    }
    while (rest.length >= 3) {
      const end = 3 + rest.readUIntBE(0, 3);
      if (rest.length < end) return;
      const frame = rest.subarray(3, end);
      rest = rest.subarray(end);
      take(frame);
    }
  };
}
const framed = (data: Uint8Array) => { const size = Buffer.alloc(3); size.writeUIntBE(data.length, 0, 3); return Buffer.concat([size, data]); };

function memoryKeys(): SignalKeyStore {
  const kept = new Map<string, unknown>();
  return {
    get: (type, ids) => Object.fromEntries(ids.flatMap((id) => kept.has(`${type}/${id}`) ? [[id, kept.get(`${type}/${id}`)]] : [])) as never,
    set(data: SignalDataSet) {
      for (const [type, bucket] of Object.entries(data)) for (const [id, value] of Object.entries(bucket ?? {})) {
        if (value === null) kept.delete(`${type}/${id}`); else kept.set(`${type}/${id}`, value);
      }
    },
  };
}

/** What the server knows of the account of the channel, enough to write to it. */
interface Bundle { registrationId: number; identity: Uint8Array; signed: { keyId: number; publicKey: Uint8Array; signature: Uint8Array }; oneTime: { keyId: number; publicKey: Uint8Array }[] }

export interface Waiting { id: string; stanza: BinaryNode }
export interface Confirmed { id: string; how: string }

/** The phone that holds the account of a number. */
export interface FakePhone { phone: string; lid: string }

/** A group as WhatsApp holds it. `members` are hidden ids, the account's among them while it is in. */
export interface FakeGroup {
  id: string;
  subject: string;
  members: Set<string>;
  announce: boolean;
  suspended: boolean;
}
export interface FakePerson {
  lid: string;
  phone: string;
  /** Its device could not read that message, and asks the account for it. Whether it came again. `notTheirs`: it went to
   * someone else. */
  askAgain(id: string, notTheirs?: true): Promise<boolean>;
  /** Writes to the account, whether or not it is connected, and gives the id of the message. */
  write(message: proto.IMessage | string, id?: string, how?: How): Promise<string>;
  /** Writes in a group, to every device there by a key of their own. */
  writeIn(group: string, message: proto.IMessage | string, id?: string, how?: How): Promise<string>;
}
/** What WhatsApp took from the account. `times`: how often it was given with that id. */
export interface FakeSent { id: string; to: string; message: proto.IMessage; text: string; times: number }
/** How WhatsApp answers a message: with the code of an error, or not at all. */
export type FakeAnswer = { error: number } | "silent";
/** What WhatsApp says of the account when it is asked. Seconds since 1970; null, it says none. */
export interface FakeLimits { lock?: { active: boolean; until: number | null }; cap?: { status: "NONE" | "FIRST_WARNING" | "SECOND_WARNING" | "CAPPED"; until: number | null } }
/** `attrs`: over what WhatsApp says of a message, and null leaves one out. `spoiled`: the cipher does not open. `absent`:
 * WhatsApp has the message and not its content, for that reason when it says one. */
export interface How { attrs?: Record<string, string | null>; spoiled?: boolean; absent?: true | "view_once" }

/** `refs`: how many QR codes one connection is given. */
export async function startFakeWhatsApp({ confirmed, refs = 3 }: { confirmed?: (one: Confirmed) => void; refs?: number } = {}) {
  const root = Curve.generateKeyPair(), middle = Curve.generateKeyPair(), own = Curve.generateKeyPair();
  const signed = (details: proto.CertChain.NoiseCertificate.IDetails, by: KeyPair) => {
    const bytes = proto.CertChain.NoiseCertificate.Details.encode(details).finish();
    return { details: bytes, signature: Curve.sign(by.private, bytes) };
  };
  const certificate = proto.CertChain.encode({
    intermediate: signed({ serial: 1, issuerSerial: 0, key: middle.public }, root),
    leaf: signed({ serial: 2, issuerSerial: 1, key: own.public }, middle),
  }).finish();

  const http = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(http, "listening");
  const files = await startFakeFiles();
  const waiting: Waiting[] = [], confirmations: Confirmed[] = [], asked: BinaryNode[] = [], logins: number[] = [];
  let bundle: Bundle | null = null, live: { send(node: BinaryNode): void; socket: WebSocket } | null = null, ids = 0, account: { id: string; lid: string } | null = null;

  /** The device that waits to be paired, and what the code it shows was made with. */
  let device: { send(node: BinaryNode): void; close(): void; identity: Uint8Array; props: proto.DeviceProps; refs: string[]; wrapped?: Uint8Array; phone?: FakePhone } | null = null;
  let finished: ((bundle: Uint8Array) => void) | null = null, refusal: number | null = null, codesRefused = false;
  const linked: FakePhone[] = [], codesAsked: string[] = [];
  /** The hidden ids WhatsApp tells when asked by phone; "broken", it answers with an error, and "silent", not at all. */
  const hidden = new Map<string, string>();
  let lookup: "well" | "broken" | "silent" = "well", leaving: "well" | "closes" | "silent" | "refused" = "well";
  /** The devices that asked to be taken off the list of the phone. */
  const left: string[] = [];
  /** Who has the application, by each of their addresses. */
  const people = new Map<string, {
    keys: BinaryNode[]; open(enc: BinaryNode, from: string): Promise<proto.IMessage>;
    take?(enc: BinaryNode, from: string): Promise<void>; openIn?(group: string, from: string, enc: BinaryNode): Promise<proto.IMessage>;
  }>();
  const sent: FakeSent[] = [], answers: FakeAnswer[] = [], held: (() => void)[] = [];
  let holding = false, limits: FakeLimits | "broken" = {};
  const groups = new Map<string, FakeGroup>();
  const ours = (lid: string) => account?.lid.replace(/:\d+@/, "@") === lid;

  /** The account sends: it is opened by who it is for, and kept once for each id. */
  const deliver = async (node: BinaryNode, send: (node: BinaryNode) => void): Promise<void> => {
    const { id, to } = node.attrs as { id: string; to: string }, from = to.endsWith("@lid") ? account!.lid : account!.id;
    if (to.endsWith("@g.us")) return deliverToGroup(node, send);
    const inside = getBinaryNodeChildren(getBinaryNodeChild(node, "participants"), "to").find(({ attrs }) => attrs.jid!.replace(/:\d+@/, "@") === to), enc = getBinaryNodeChild(inside ?? node, "enc");
    const message = await people.get(to)!.open(enc!, from), had = sent.find((one) => one.id === id);
    if (had) had.times += 1;
    else sent.push({ id, to, message, text: message.conversation ?? message.extendedTextMessage?.text ?? "", times: 1 });
    const answer = answers.shift();
    if (answer === "silent") return;
    const reply = () => send({ tag: "ack", attrs: { class: "message", id, from: to, t: String(Math.floor(Date.now() / 1000)), ...(answer ? { error: String(answer.error) } : {}) } });
    if (holding) held.push(reply); else reply();
  };

  /** What the account sends to a group: the key of its own it hands each device, and the message under that key. */
  const deliverToGroup = async (node: BinaryNode, send: (node: BinaryNode) => void): Promise<void> => {
    const { id, to } = node.attrs as { id: string; to: string }, from = account!.lid;
    const sealed = getBinaryNodeChildren(node, "enc").find(({ attrs }) => attrs.type === "skmsg")!;
    let message: proto.IMessage | null = null;
    for (const one of getBinaryNodeChildren(getBinaryNodeChild(node, "participants"), "to")) {
      const person = people.get(one.attrs.jid!.replace(/:\d+@/, "@"));
      if (person?.take) await person.take(getBinaryNodeChild(one, "enc")!, from);
    }
    for (const lid of groups.get(to)!.members) {
      const person = people.get(lid);
      if (person?.openIn && !ours(lid)) message = await person.openIn(to, from, sealed);
    }
    if (!message) throw new Error("Nobody in the group could read it.");
    const had = sent.find((one) => one.id === id);
    if (had) had.times += 1;
    else sent.push({ id, to, message, text: message.conversation ?? message.extendedTextMessage?.text ?? "", times: 1 });
    const answered = answers.shift();
    if (answered === "silent") return;
    const reply = () => send({ tag: "ack", attrs: { class: "message", id, from: to, t: String(Math.floor(Date.now() / 1000)), ...(answered ? { error: String(answered.error) } : {}) } });
    if (holding) held.push(reply); else reply();
  };

  const groupNode = (group: FakeGroup): BinaryNode => ({
    tag: "group",
    attrs: { id: group.id.replace("@g.us", ""), subject: group.subject, addressing_mode: "lid", s_t: "1800000000", creation: "1800000000" },
    content: [
      ...[...group.members].map((jid) => ({ tag: "participant", attrs: { jid } })),
      ...(group.announce ? [{ tag: "announcement", attrs: {} }] : []),
      ...(group.suspended ? [{ tag: "suspended", attrs: {} }] : []),
    ],
  });
  /** What the server tells of a group. Like a message, it waits for an account that is not connected. */
  const tellGroup = (group: FakeGroup, child: BinaryNode, actor: string) => {
    const id = `group-${++ids}`, stanza: BinaryNode = { tag: "notification", attrs: { id, from: group.id, participant: actor, type: "w:gp2", t: String(Math.floor(Date.now() / 1000)) }, content: [child] };
    waiting.push({ id, stanza });
    live?.send(stanza);
  };

  /** The phone said yes: it signs the device in, and the device has to sign back. */
  const signIn = (secret: Uint8Array, phone: FakePhone) => {
    const one = device!, holder = Curve.generateKeyPair();
    const details = proto.ADVDeviceIdentity.encode({ rawId: 1, timestamp: Math.floor(Date.now() / 1000), keyIndex: 1 }).finish();
    const signature = Curve.sign(holder.private, Buffer.concat([Buffer.from([6, 0]), details, one.identity]));
    const identity = proto.ADVSignedDeviceIdentity.encode({ details, accountSignatureKey: holder.public, accountSignature: signature }).finish();
    one.phone = phone;
    one.send({ tag: "iq", attrs: { id: "pair-success", from: SERVER, type: "set" }, content: [{ tag: "pair-success", attrs: {}, content: [
      { tag: "device-identity", attrs: {}, content: proto.ADVSignedDeviceIdentityHMAC.encode({ details: identity, hmac: hmacSign(identity, secret) }).finish() },
      { tag: "device", attrs: { jid: `${phone.phone}:7@${SERVER}`, lid: `${phone.lid}:7@lid` } },
      { tag: "platform", attrs: { name: "android" } },
    ] }] });
  };

  const number = (node: BinaryNode | undefined, tag: string) => Number.parseInt(Buffer.from(getBinaryNodeChild(node, tag)!.content as Uint8Array).toString("hex"), 16);
  const bytes = (node: BinaryNode | undefined, tag: string) => getBinaryNodeChild(node, tag)!.content as Uint8Array;

  const answer = (node: BinaryNode): BinaryNode => {
    const { id, xmlns, type } = node.attrs, reply = (content?: BinaryNode[]): BinaryNode => ({ tag: "iq", attrs: { id: id!, from: SERVER, type: "result" }, content });
    if (xmlns === "encrypt") {
      const wanted = type === "get" ? getBinaryNodeChild(node, "key") : undefined;
      if (wanted) return reply([{ tag: "list", attrs: {}, content: getBinaryNodeChildren(wanted, "user").map(({ attrs: { jid } }) => ({ tag: "user", attrs: { jid: jid! }, content: people.get(jid!.replace(/:\d+@/, "@"))?.keys ?? [{ tag: "error", attrs: { code: "404", text: "item-not-found" } }] })) }]);
      if (getBinaryNodeChild(node, "count")) return reply([{ tag: "count", attrs: { value: String(bundle?.oneTime.length ?? 0) } }]);
      if (getBinaryNodeChild(node, "digest")) return reply([{ tag: "digest", attrs: {} }]);
      const list = getBinaryNodeChild(node, "list");
      if (type === "set" && list) {
        const skey = getBinaryNodeChild(node, "skey");
        bundle = {
          registrationId: number(node, "registration"), identity: bytes(node, "identity"),
          signed: { keyId: number(skey, "id"), publicKey: bytes(skey, "value"), signature: bytes(skey, "signature") },
          oneTime: getBinaryNodeChildren(list, "key").map((key) => ({ keyId: number(key, "id"), publicKey: bytes(key, "value") })).slice(0, PRE_KEYS_LEFT),
        };
      }
      return reply();
    }
    const linking = getBinaryNodeChild(node, "link_code_companion_reg");
    if (linking?.attrs.stage === "companion_hello") {
      codesAsked.push(linking.attrs.jid!);
      if (codesRefused) return { tag: "iq", attrs: { id: id!, from: SERVER, type: "error" }, content: [{ tag: "error", attrs: { code: "429", text: "rate-overlimit" } }] };
      device!.wrapped = bytes(linking, "link_code_pairing_wrapped_companion_ephemeral_pub");
      return reply([{ tag: "link_code_companion_reg", attrs: { stage: "companion_hello" }, content: [{ tag: "link_code_pairing_ref", attrs: {}, content: Buffer.from("code-ref") }] }]);
    }
    if (linking?.attrs.stage === "companion_finish") {
      const wrapped = bytes(linking, "link_code_pairing_wrapped_key_bundle");
      setImmediate(() => finished?.(wrapped));
      return reply();
    }
    if (xmlns === "w:g2") {
      const leaves = getBinaryNodeChild(node, "leave");
      if (leaves) {
        const group = groups.get(getBinaryNodeChild(leaves, "group")!.attrs.id!);
        if (!group || ![...group.members].some(ours)) return { tag: "iq", attrs: { id: id!, from: SERVER, type: "error" }, content: [{ tag: "error", attrs: { code: "404", text: "item-not-found" } }] };
        for (const lid of group.members) if (ours(lid)) group.members.delete(lid);
        return reply([{ tag: "leave", attrs: {} }]);
      }
      if (getBinaryNodeChild(node, "participating")) return reply([{ tag: "groups", attrs: {}, content: [...groups.values()].filter((group) => [...group.members].some(ours)).map(groupNode) }]);
      const group = groups.get(node.attrs.to!);
      return group ? reply([groupNode(group)]) : { tag: "iq", attrs: { id: id!, from: SERVER, type: "error" }, content: [{ tag: "error", attrs: { code: "404", text: "item-not-found" } }] };
    }
    const users = getBinaryNodeChild(getBinaryNodeChild(node, "usync"), "list");
    if (xmlns === "usync" && lookup === "broken") return { tag: "iq", attrs: { id: id!, from: SERVER, type: "error" }, content: [{ tag: "error", attrs: { code: "500", text: "internal" } }] };
    if (xmlns === "w:mex") {
      const { lock, cap } = limits === "broken" ? {} : limits, asksLock = getBinaryNodeChild(node, "query")!.attrs.query_id === QueryIds.REACHOUT_TIMELOCK;
      const data = asksLock ? { xwa2_fetch_account_reachout_timelock: { is_active: lock?.active ?? false, time_enforcement_ends: lock?.until == null ? "0" : String(lock.until) } }
        : { xwa2_message_capping_info: { capping_status: cap?.status ?? "NONE", ...(cap?.until == null ? {} : { cycle_end_timestamp: String(cap.until) }) } };
      return reply([{ tag: "result", attrs: {}, content: Buffer.from(JSON.stringify(limits === "broken" ? { errors: [{ message: "no" }] } : { data })) }]);
    }
    const devices = getBinaryNodeChild(getBinaryNodeChild(getBinaryNodeChild(node, "usync"), "query"), "devices");
    if (xmlns === "usync" && devices) return reply([{ tag: "usync", attrs: {}, content: [{ tag: "list", attrs: {}, content: getBinaryNodeChildren(users, "user").map(({ attrs: { jid } }) => {
      const own = [account?.id, account?.lid].some((one) => one?.replace(/:\d+@/, "@") === jid), list = own ? [{ id: "7", "key-index": "1" }] : people.has(jid!) ? [{ id: "0" }] : [];
      return { tag: "user", attrs: { jid: jid! }, content: [{ tag: "devices", attrs: {}, content: [{ tag: "device-list", attrs: {}, content: list.map((attrs) => ({ tag: "device", attrs })) }] }] };
    }) }] }]);
    if (xmlns === "usync") return reply([{ tag: "usync", attrs: {}, content: [{ tag: "list", attrs: {}, content: getBinaryNodeChildren(users, "user").map(({ attrs: { jid } }) => ({
      tag: "user", attrs: { jid: jid! }, content: hidden.has(jid!) ? [{ tag: "lid", attrs: { val: hidden.get(jid!)! } }] : [],
    })) }] }]);
    if (xmlns === "w:m") return reply([{ tag: "media_conn", attrs: { auth: "a", ttl: "3600" }, content: [{ tag: "host", attrs: { hostname: "media.whatsapp.net", maxContentLengthBytes: "1000000" } }] }]);
    if (xmlns === "privacy") return reply([{ tag: "privacy", attrs: {} }]);
    return reply();
  };

  /** Called once the account is done with what a device asked of a message. */
  const asks = new Map<string, () => void>();
  const settle = (id: string, how: string) => {
    const one = { id, how };
    confirmations.push(one);
    confirmed?.(one);
    const at = waiting.findIndex((stanza) => stanza.id === id);
    if (at >= 0) waiting.splice(at, 1);
  };

  http.on("connection", (socket) => {
    const noise = noiseServer(own, certificate);
    let keys: ReturnType<typeof noise.finish> | null = null, step = 0;
    const send = (node: BinaryNode) => { if (keys && socket.readyState === socket.OPEN) socket.send(framed(keys.seal(encodeBinaryNode(node)))); };
    const take = (node: BinaryNode): Promise<void> | void => {
      asked.push(node);
      if (node.tag === "iq" && getBinaryNodeChild(node, "pair-device-sign") && device?.phone) {
        const { phone, lid } = device.phone;
        account = { id: `${phone}:7@${SERVER}`, lid: `${lid}:7@lid` };
        [bundle, device] = [null, null];
        linked.push({ phone, lid });
        send({ tag: "stream:error", attrs: { code: "515" } });
        return;
      }
      if (node.tag === "iq" && node.attrs.xmlns === "usync" && lookup === "silent") return;
      const goes = node.tag === "iq" ? getBinaryNodeChild(node, "remove-companion-device") : undefined;
      if (goes) {
        if (leaving === "silent") return;
        if (leaving === "refused") return send({ tag: "iq", attrs: { id: node.attrs.id!, from: SERVER, type: "error" }, content: [{ tag: "error", attrs: { code: "500", text: "internal" } }] });
        left.push(goes.attrs.jid!);
        account = null;
        return send(leaving === "closes" ? { tag: "stream:error", attrs: { code: "401" }, content: [{ tag: "conflict", attrs: { type: "device_removed" } }] } : answer(node));
      }
      if (node.tag === "message" && (people.has(node.attrs.to!) || groups.has(node.attrs.to!))) return deliver(node, send);
      if (node.tag === "ack" && node.attrs.class === "receipt") asks.get(node.attrs.id!)?.();
      if (node.tag === "iq" && node.attrs.type !== "result") send(answer(node));
      else if (node.tag === "receipt" && node.attrs.type === "server-error") {
        send({ tag: "ack", attrs: { class: "receipt", id: node.attrs.id!, from: node.attrs.to! } });
        return files.askedAgain(node, getBinaryNodeChild(node, "rmr")!).then((told) => { if (told) send(told); });
      } else if (node.tag === "receipt") {
        // WhatsApp takes a receipt for a message, and the answer that asks for it again, as its confirmation.
        settle(node.attrs.id!, node.attrs.type ?? "delivered");
        send({ tag: "ack", attrs: { class: "receipt", id: node.attrs.id!, from: node.attrs.to! } });
      } else if (node.tag === "ack" && node.attrs.class === "message") settle(node.attrs.id!, node.attrs.error ? `ack ${node.attrs.error}` : "ack");
      else if (node.tag === "ack" && node.attrs.class === "notification") {
        const at = waiting.findIndex((one) => one.id === node.attrs.id);
        if (at >= 0) waiting.splice(at, 1);
      } else if (node.tag === "ib" && getBinaryNodeChild(node, "offline_batch")) {
        const batch = waiting.slice();
        batch.forEach(({ stanza }, at) => send({ ...stanza, attrs: { ...stanza.attrs, offline: String(at) } }));
        send({ tag: "ib", attrs: {}, content: [{ tag: "offline", attrs: { count: String(batch.length) } }] });
        live = { send, socket };
      }
    };
    // One at a time: a frame is decoded in a promise, and the order of what was sent matters.
    let line: Promise<void> = Promise.resolve();
    const feed = frames((frame) => {
      if (step === 0) {
        step = 1;
        const { clientHello } = proto.HandshakeMessage.decode(frame);
        socket.send(framed(noise.hello(clientHello!.ephemeral!)));
      } else if (step === 1) {
        step = 2;
        const { clientFinish } = proto.HandshakeMessage.decode(frame);
        keys = noise.finish({ static: clientFinish!.static!, payload: clientFinish!.payload! });
        const login = proto.ClientPayload.decode(keys.login);
        logins.push(Number(login.username ?? 0));
        if (!login.username) {
          const data = login.devicePairingData!, given = Array.from({ length: refs }, (_one, at) => `ref-${logins.length}-${at}`);
          device = { send, close: () => socket.terminate(), identity: data.eIdent!, props: proto.DeviceProps.decode(data.deviceProps!), refs: given };
          return send({ tag: "iq", attrs: { id: "pair-device", from: SERVER, type: "set" }, content: [{ tag: "pair-device", attrs: {}, content: given.map((ref) => ({ tag: "ref", attrs: {}, content: Buffer.from(ref) })) }] });
        }
        if (refusal !== null || !account) return send({ tag: "failure", attrs: { reason: String(refusal ?? 401) } });
        send({ tag: "success", attrs: { t: String(Math.floor(Date.now() / 1000)), lid: account.lid } });
        send({ tag: "ib", attrs: {}, content: [{ tag: "offline_preview", attrs: { count: String(waiting.length), message: String(waiting.length) } }] });
      } else {
        const data = keys!.open(frame);
        line = line.then(async () => take(await decodeBinaryNode(data)));
      }
    });
    socket.on("message", (data) => feed(data as Buffer));
    socket.on("close", () => { if (live?.socket === socket) live = null; });
    socket.on("error", () => {});
  });

  return {
    /** A group, made if there is none, with these hidden ids in it. */
    group(id: string, members: string[] = [], subject = "Group"): FakeGroup {
      let group = groups.get(id);
      if (!group) groups.set(id, group = { id, subject, members: new Set(), announce: false, suspended: false });
      for (const one of members) group.members.add(one);
      return group;
    },
    /** Puts the account in the group, by someone else's hand, and tells it. */
    addAccount(id: string, by: string): void {
      const group = groups.get(id)!, lid = account!.lid.replace(/:\d+@/, "@");
      group.members.add(lid);
      tellGroup(group, { tag: "create", attrs: {}, content: [groupNode(group)] }, by);
    },
    /** Takes a member out, the account included, and tells it. */
    removeMember(id: string, lid: string, by: string): void {
      const group = groups.get(id)!;
      group.members.delete(lid);
      tellGroup(group, { tag: "remove", attrs: {}, content: [{ tag: "participant", attrs: { jid: lid } }] }, by);
    },
    /** Puts someone else in the group, and tells it. `more`: the other address WhatsApp says they also go by. */
    addMember(id: string, jid: string, by: string, more: { phone_number?: string; lid?: string } = {}): void {
      const group = groups.get(id)!;
      group.members.add(jid);
      tellGroup(group, { tag: "add", attrs: {}, content: [{ tag: "participant", attrs: { jid, ...more } }] }, by);
    },
    /** Only administrators write, or everyone again. */
    announce(id: string, on: boolean, by: string): void {
      const group = groups.get(id)!;
      group.announce = on;
      tellGroup(group, { tag: on ? "announcement" : "not_announcement", attrs: {} }, by);
    },
    suspend(id: string, on: boolean, by: string): void {
      const group = groups.get(id)!;
      group.suspended = on;
      tellGroup(group, { tag: on ? "suspended" : "unsuspended", attrs: {} }, by);
    },
    url: `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws/chat`,
    /** What makes the library trust this server. */
    root: { publicKey: Uint8Array.from(root.public), serial: 0 },
    waiting, confirmations, asked, sent, files,
    /** How the next messages of the account are answered, one each. */
    answerNext: (...next: FakeAnswer[]) => { answers.push(...next); },
    /** Takes what comes and answers none of it, until what this gives is called. */
    hold() { holding = true; return () => { holding = false; for (const reply of held.splice(0)) reply(); }; },
    limit: (now: FakeLimits | "broken") => { limits = now; },
    /** WhatsApp tells of its own accord what `limit` says of the quota. */
    warn(): void {
      const { cap } = limits as FakeLimits;
      live?.send({ tag: "notification", attrs: { id: `warn-${++ids}`, from: SERVER, type: "mex", t: "1800000000" }, content: [{ tag: "update", attrs: { op_name: "MessageCappingInfoNotification" }, content: Buffer.from(JSON.stringify({ data: { xwa2_notify_new_chat_messages_capping_info_update: { capping_status: cap!.status, cycle_end_timestamp: String(cap!.until) } } })) }] });
    }, logins, linked, codesAsked,
    /** What the device that waits says of itself. */
    device: () => device && { props: device.props },
    /** The phone reads the QR code on the screen. False for one that is no longer good. */
    scan(value: string, phone: FakePhone): boolean {
      const [ref, , , secret] = value.split("#")[1]!.split(",");
      if (!device?.refs.includes(ref!)) return false;
      signIn(Buffer.from(secret!, "base64"), phone);
      return true;
    },
    /** The person types the code of eight characters on the phone. */
    async type(code: string, phone: FakePhone): Promise<void> {
      const one = device!, wrapped = Buffer.from(one.wrapped!), holder = Curve.generateKeyPair(), once = Curve.generateKeyPair();
      const theirs = aesDecryptCTR(wrapped.subarray(48, 80), await derivePairingCodeKey(code, wrapped.subarray(0, 32)), wrapped.subarray(32, 48));
      const salt = randomBytes(32), iv = randomBytes(16), sealed = aesEncryptCTR(once.public, await derivePairingCodeKey(code, salt), iv);
      const answered = new Promise<Uint8Array>((done) => { finished = done; });
      one.send({ tag: "notification", attrs: { id: "code", from: SERVER, type: "link_code_companion_reg", t: "1800000000" }, content: [{ tag: "link_code_companion_reg", attrs: { stage: "primary_hello" }, content: [
        { tag: "link_code_pairing_ref", attrs: {}, content: Buffer.from("code-ref") },
        { tag: "primary_identity_pub", attrs: {}, content: holder.public },
        { tag: "link_code_pairing_wrapped_primary_ephemeral_pub", attrs: {}, content: Buffer.concat([salt, iv, sealed]) },
      ] }] });
      const packed = Buffer.from(await answered), shared = Curve.sharedKey(once.private, theirs);
      const key = hkdf(shared, 32, { salt: packed.subarray(0, 32), info: "link_code_pairing_key_bundle_encryption_key" });
      const random = Buffer.from(aesDecryptGCM(packed.subarray(44), key, packed.subarray(32, 44), Buffer.alloc(0))).subarray(64);
      signIn(hkdf(Buffer.concat([shared, Curve.sharedKey(holder.private, one.identity), random]), 32, { info: "adv_secret" }), phone);
    },
    /** WhatsApp tells who has the phone, or fails to. */
    tells: (phone: string, lid: string) => { hidden.set(`${phone}@${SERVER}`, `${lid}@lid`); },
    breakLookup: (how: "broken" | "silent") => { lookup = how; },
    left,
    /** What WhatsApp does when a device asks to go: "closes", it ends the connection in place of an answer. */
    letGo: (how: typeof leaving) => { leaving = how; },
    refuseCodes: () => { codesRefused = true; },
    /** Every login from here on is turned away with that reason; null, none is. */
    refuseLogins: (reason: number | null) => { refusal = reason; },
    connected: () => live !== null,
    /** The shortcut past pairing: the session of an account paired before. */
    pair(phone = "5511900000001", lid = "90000000000001"): AuthenticationCreds {
      account = { id: `${phone}:7@${SERVER}`, lid: `${lid}:7@lid` };
      const creds = initAuthCreds(), { signedPreKey } = creds;
      bundle = {
        registrationId: creds.registrationId, identity: creds.signedIdentityKey.public,
        signed: { keyId: signedPreKey.keyId, publicKey: signedPreKey.keyPair.public, signature: signedPreKey.signature }, oneTime: [],
      };
      return { ...creds, me: { ...account, name: "DmzBot" }, platform: "android" };
    },
    person(phone: string, lid: string, name = "Ana"): FakePerson {
      const creds = initAuthCreds(), keys = addTransactionCapability(makeCacheableSignalKeyStore(memoryKeys(), quiet), quiet, { maxCommitRetries: 1, delayBetweenTriesMs: 1 });
      const repository = DEFAULT_CONNECTION_CONFIG.makeSignalRepository({ creds, keys }, quiet, async () => undefined) as SignalRepositoryWithLIDStore;
      let met = false;
      const { signedPreKey, signedIdentityKey, registrationId } = creds, whole = (value: number, size: number) => { const out = Buffer.alloc(size); out.writeUIntBE(value, 0, size); return out; };
      const open = async (enc: BinaryNode, from: string) => {
        const opened = await repository.decryptMessage({ jid: from, type: enc.attrs.type as "pkmsg" | "msg", ciphertext: enc.content as Uint8Array });
        met = true;
        return proto.Message.decode(unpadRandomMax16(opened));
      };
      const theirs = { open, keys: [
        { tag: "registration", attrs: {}, content: whole(registrationId, 4) }, { tag: "type", attrs: {}, content: Buffer.from([5]) }, { tag: "identity", attrs: {}, content: signedIdentityKey.public },
        { tag: "skey", attrs: {}, content: [{ tag: "id", attrs: {}, content: whole(signedPreKey.keyId, 3) }, { tag: "value", attrs: {}, content: signedPreKey.keyPair.public }, { tag: "signature", attrs: {}, content: signedPreKey.signature }] },
      ] };
      /** Takes the key someone hands this device, and opens what that key seals. */
      const take = async (enc: BinaryNode, from: string) => {
        const { senderKeyDistributionMessage: key } = await open(enc, from);
        if (key) await repository.processSenderKeyDistributionMessage({ authorJid: from, item: key });
      };
      const openIn = async (group: string, from: string, enc: BinaryNode) =>
        proto.Message.decode(unpadRandomMax16(await repository.decryptGroupMessage({ group, authorJid: from, msg: enc.content as Uint8Array })));
      const handed = new Set<string>();
      for (const one of [`${lid}@lid`, `${phone}@${SERVER}`]) people.set(one, Object.assign(theirs, { take, openIn }));
      /** A session with the account, made from what WhatsApp keeps of it. */
      const meet = async (to: string): Promise<void> => {
        if (met) return;
        const { registrationId, identity, signed: key, oneTime } = bundle!, preKey = oneTime.shift();
        await repository.injectE2ESession({ jid: to, session: {
          registrationId, identityKey: generateSignalPubKey(identity), signedPreKey: { ...key, publicKey: generateSignalPubKey(key.publicKey) },
          ...(preKey ? { preKey: { ...preKey, publicKey: generateSignalPubKey(preKey.publicKey) } } : {}),
        } });
        met = true;
      };
      return {
        lid: `${lid}@lid`, phone: `${phone}@${SERVER}`,
        async askAgain(id, notTheirs) {
          const one = sent.find((had) => had.id === id), before = one?.times ?? 0, from = notTheirs || !one ? `${lid}@lid` : one.to;
          const done = new Promise<void>((resolve) => { asks.set(id, resolve); });
          live!.send({ tag: "receipt", attrs: { id, from, type: "retry", t: String(Math.floor(Date.now() / 1000)) }, content: [{ tag: "retry", attrs: { count: "1", id, t: String(Math.floor(Date.now() / 1000)), v: "1" } }, { tag: "registration", attrs: {}, content: whole(registrationId, 4) }] });
          await done;
          return (sent.find((had) => had.id === id)?.times ?? 0) > before;
        },
        async writeIn(group, message, id = `3EB0${String(++ids).padStart(16, "0")}`, { attrs = {} } = {}) {
          const to = account!.lid, me = `${lid}@lid`;
          await meet(to);
          const { ciphertext, senderKeyDistributionMessage } = await repository.encryptGroupMessage({ group, meId: me, data: encodeWAMessage(typeof message === "string" ? { conversation: message } : message) });
          const content: BinaryNode[] = [];
          if (!handed.has(group)) {
            const key = await repository.encryptMessage({ jid: to, data: encodeWAMessage({ senderKeyDistributionMessage: { groupId: group, axolotlSenderKeyDistributionMessage: senderKeyDistributionMessage } }) });
            content.push({ tag: "enc", attrs: { v: "2", type: key.type }, content: key.ciphertext });
            handed.add(group);
          }
          content.push({ tag: "enc", attrs: { v: "2", type: "skmsg" }, content: ciphertext });
          const stanza: BinaryNode = {
            tag: "message", attrs: Object.fromEntries(Object.entries({ id, from: group, participant: me, type: "text", t: String(Math.floor(Date.now() / 1000)), notify: name, participant_pn: `${phone}@${SERVER}`, addressing_mode: "lid", ...attrs }).filter((one): one is [string, string] => one[1] !== null)), content,
          };
          waiting.push({ id, stanza });
          live?.send(stanza);
          return id;
        },
        async write(message, id = `3EB0${String(++ids).padStart(16, "0")}`, { attrs = {}, spoiled = false, absent } = {}) {
          const to = account!.lid;
          await meet(to);
          const { type, ciphertext } = await repository.encryptMessage({ jid: to, data: encodeWAMessage(typeof message === "string" ? { conversation: message } : message) });
          const stanza: BinaryNode = {
            tag: "message", attrs: Object.fromEntries(Object.entries({ id, from: `${lid}@lid`, type: "text", t: String(Math.floor(Date.now() / 1000)), notify: name, sender_pn: `${phone}@${SERVER}`, addressing_mode: "lid", ...attrs }).filter((one): one is [string, string] => one[1] !== null)),
            content: absent ? [{ tag: "unavailable", attrs: absent === true ? {} : { type: absent } }] : [{ tag: "enc", attrs: { v: "2", type }, content: spoiled ? Buffer.concat([ciphertext.subarray(0, -1), Buffer.from([ciphertext.at(-1)! ^ 1])]) : ciphertext }],
          };
          waiting.push({ id, stanza });
          live?.send(stanza);
          return id;
        },
      };
    },
    send: (node: BinaryNode) => live?.send(node),
    drop: () => { for (const socket of http.clients) socket.terminate(); },
    async close() {
      for (const socket of http.clients) socket.terminate();
      await files.close();
      await new Promise((done) => { http.close(done); });
    },
  };
}
export type FakeWhatsApp = Awaited<ReturnType<typeof startFakeWhatsApp>>;
