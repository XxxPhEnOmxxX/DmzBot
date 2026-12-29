// The session of the WhatsApp library, in the thread: kept by the server, one request per step. It is what makes the
// connection stand a fall: a message the library opens goes to the journal in the same write that spends its key, and the
// library, which tells WhatsApp the message is here as soon as it is open, waits for that write.
import { AsyncLocalStorage } from "node:async_hooks";
import { BufferJSON, initAuthCreds, jidDecode, MISSING_KEYS_ERROR_TEXT, proto, type AuthenticationCreds, type SignalDataSet, type SignalDataTypeMap, type SignalKeyStore, type SignalKeyStoreWithTransaction, type SignalRepositoryWithLIDStore, type SocketConfig } from "baileys";

import type { LineAnswer, LineAsks, LineOver } from "./whatsapp-qr-link.ts";
import { conversationOf } from "./whatsapp-qr-news.ts";

/** An answer that takes longer is not coming, and what it was about may or may not be on disk. */
export const ANSWER_MS = 10_000;
const CREDS = "creds/main";
/** The type under which an entry of the journal goes along with what a step changed. No type of the library has it. */
const OPENED = "opened";
const HANDED = "sender-key-memory";

/** What opens an edit of a message, by the library's name for it. */
const SECRETS = "message-secret", SECRET_KEPT_MS = 30 * 86_400_000;
/** How long WhatsApp is waited for when asked who has a phone. */
const FIND_MS = 10_000;

export interface Opened { conversation: string; id: string; at: number; value: Buffer; phone?: boolean }
/** `parts`: of the session, to keep along with them. */
/** `senderKey`: the key of who writes in a group, which the message handed over. */
export interface Described { opened: Opened[]; parts?: SignalDataSet; senderKey?: Parameters<SignalRepositoryWithLIDStore["processSenderKeyDistributionMessage"]>[0] }

type Question = LineAsks extends infer One ? One extends LineAsks ? Omit<One, "id"> : never : never;

/** Asks the server. A question without an answer never settles: `over` ends the thread, and the library, told of an error,
 * would answer WhatsApp. */
export function createAsker(post: (message: LineAsks) => void, over: (why: LineOver) => void, answerMs = ANSWER_MS) {
  const open = new Map<number, (answer: LineAnswer) => void>();
  let ids = 0;
  return {
    ask(question: Question): Promise<LineAnswer> {
      const id = ++ids;
      return new Promise((done) => {
        const timer = setTimeout(() => over("late"), answerMs);
        open.set(id, (answer) => { clearTimeout(timer); open.delete(id); done(answer); });
        post({ ...question, id } as LineAsks);
      });
    },
    answered(answer: LineAnswer): void { open.get(answer.id)?.(answer); },
  };
}
export type Ask = ReturnType<typeof createAsker>["ask"];

/** When the message it is of was written; now, when it does not say. */
const secretAt = (value: unknown): number => Number((value as SignalDataTypeMap["message-secret"] | null)?.timestampS) * 1000 || Date.now();
const packed = (value: unknown): Buffer => Buffer.from(JSON.stringify(value, BufferJSON.replacer));
const unpacked = (value: Uint8Array): unknown => JSON.parse(Buffer.from(value).toString(), BufferJSON.reviver);

export async function openSession(ask: Ask): Promise<{ creds: AuthenticationCreds; keys: SignalKeyStore; save(value?: AuthenticationCreds): Promise<void> }> {
  const read = async (names: string[]) => { const answer = await ask({ ask: "read", names }); return new Map("values" in answer ? answer.values : []); };
  const kept = (await read([CREDS])).get(CREDS);
  const creds = kept ? unpacked(kept) as AuthenticationCreds : initAuthCreds();
  /** A secret goes with its conversation, and in time. Its name begins with the address of the chat. */
  const secretOf = (id: string, at: number): { until: number; of?: { conversation: string; at: number } } => {
    const conversation = conversationOf(jidDecode(creds.me?.lid)?.user ?? "", id.split("_")[0]!.replace(/%([0-9a-f]{2})/g, (_all, code: string) => String.fromCharCode(Number.parseInt(code, 16))));
    return { until: Date.now() + SECRET_KEPT_MS, ...(conversation === null ? {} : { of: { conversation, at } }) };
  };
  // Privacy: which devices of a group have the account's key is a list of who is there. Lost, the key is given again.
  const handed = new Map<string, unknown>();
  return {
    creds,
    async save(value = creds) { await ask({ ask: "commit", write: [{ name: CREDS, value: packed(value) }], remove: [] }); },
    keys: {
      async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
        if (type === HANDED) return Object.fromEntries(ids.flatMap((id) => (handed.has(id) ? [[id, handed.get(id)]] : []))) as Record<string, SignalDataTypeMap[T]>;
        const found = await read(ids.map((id) => `${type}/${id}`)), values: Record<string, SignalDataTypeMap[T]> = {};
        for (const id of ids) {
          const value = found.get(`${type}/${id}`);
          if (value) values[id] = (type === "app-state-sync-key" ? proto.Message.AppStateSyncKeyData.fromObject(unpacked(value) as object) : unpacked(value)) as SignalDataTypeMap[T];
        }
        return values;
      },
      async set(data) {
        const { [OPENED]: entries, [HANDED]: given, ...parts } = data as SignalDataSet & { [OPENED]?: { all: Opened[] } };
        for (const [id, value] of Object.entries(given ?? {})) { if (value) handed.set(id, value); else handed.delete(id); }
        const all = Object.entries(parts).flatMap(([type, bucket]) => Object.entries(bucket ?? {}).map(([id, value]) => ({ name: `${type}/${id}`, value: value as unknown, ...(type === SECRETS ? secretOf(id, secretAt(value)) : {}) })));
        await ask({
          ask: "commit", write: all.filter(({ value }) => value != null).map(({ value, ...one }) => ({ ...one, value: packed(value) })), remove: all.filter(({ value }) => value == null).map(({ name }) => name),
          ...(entries ? { opened: entries.all } : {}),
        });
      },
      async *listIds(type) {
        const answer = await ask({ ask: "names", kind: type });
        for (const name of "names" in answer ? answer.names : []) yield name.slice(type.length + 1);
      },
    },
  };
}

/** The library's own way to open messages, with the journal in it. `describe` says what is kept of a message, or null when
 * nothing is: it is not from a conversation, or cannot be read, which the library then finds out too.
 * The entry goes inside the transaction that opens the message, and not in one around it: the library lets go of the
 * session's lock when the inner one ends, and another step would then read the session as it was before. */
export function withJournal(make: SocketConfig["makeSignalRepository"], describe: (ciphertext: Uint8Array, opened: Uint8Array, from: string, auth: Parameters<SocketConfig["makeSignalRepository"]>[0]) => Promise<Described | null>, over: (why: LineOver) => void): SocketConfig["makeSignalRepository"] {
  const opening = new AsyncLocalStorage<{ ciphertext: Uint8Array; from: string; seen: boolean; group?: true }>();
  return (auth, logger, find): SignalRepositoryWithLIDStore => {
    const keys = auth.keys as SignalKeyStoreWithTransaction & { transactWith<T>(scope: unknown, work: () => Promise<T>): Promise<T> };
    // Told of an error, the library lets go of the message, and nobody sends it again.
    const askWho: typeof find = find && (async (phones) => {
      const late = new Promise<undefined>((done) => { setTimeout(() => done(undefined), FIND_MS).unref(); });
      try { return await Promise.race([find(phones), late]); } catch { return undefined; }
    });
    const inner = make({ ...auth, keys: {
      ...keys,
      transactWith: <T>(scope: unknown, work: () => Promise<T>) => keys.transactWith(scope, async () => {
        const result = await work(), now = opening.getStore();
        // Of a group the library gives the text itself, and of a person inside an object.
        const opened = now?.group ? result : (result as { plaintext?: unknown } | undefined)?.plaintext;
        if (now && !now.seen && opened instanceof Uint8Array) {
          now.seen = true;
          const found = await describe(now.ciphertext, opened, now.from, auth);
          // The library keeps it too, only later: killed in between, what that key seals would not open.
          if (found?.senderKey) await inner.processSenderKeyDistributionMessage(found.senderKey).catch(() => {});
          if (found) await keys.set({ ...found.parts, ...(found.opened.length ? { [OPENED]: { all: found.opened } } : {}) } as SignalDataSet);
        }
        return result;
      }),
    } as typeof auth.keys }, logger, askWho);
    return {
      ...inner,
      async decryptGroupMessage(asked) {
        const now = { ciphertext: asked.msg, from: asked.authorJid, seen: false, group: true as const }, opened = await opening.run(now, () => inner.decryptGroupMessage(asked)).catch((error: unknown) => {
          // As the library says of a person: told so, it confirms what comes again instead of asking for it once more.
          throw (error as { code?: unknown } | null)?.code === "DUPLICATE_MESSAGE" ? new Error(MISSING_KEYS_ERROR_TEXT) : error;
        });
        if (!now.seen) { over("unkept"); return new Promise<never>(() => {}); }
        return opened;
      },
      async decryptMessage(asked) {
        if (asked.sessionScope) return inner.decryptMessage(asked);
        const now = { ciphertext: asked.ciphertext, from: asked.jid, seen: false }, opened = await opening.run(now, () => inner.decryptMessage(asked));
        // The library opened it some other way than the one above, so nothing was kept: it must not go on.
        if (!now.seen) { over("unkept"); return new Promise<never>(() => {}); }
        return opened;
      },
    };
  };
}
