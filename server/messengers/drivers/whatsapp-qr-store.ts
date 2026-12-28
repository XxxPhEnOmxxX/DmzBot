// The session of the WhatsApp library, in the thread: kept by the server, one request per step. It is what makes the
// connection stand a fall: a message the library opens goes to the journal in the same write that spends its key, and the
// library, which tells WhatsApp the message is here as soon as it is open, waits for that write.
import { AsyncLocalStorage } from "node:async_hooks";
import { BufferJSON, initAuthCreds, proto, type AuthenticationCreds, type SignalDataSet, type SignalDataTypeMap, type SignalKeyStore, type SignalKeyStoreWithTransaction, type SignalRepositoryWithLIDStore, type SocketConfig } from "baileys";

import type { LineAnswer, LineAsks, LineOver } from "./whatsapp-qr-link.ts";

/** An answer that takes longer is not coming, and what it was about may or may not be on disk. */
export const ANSWER_MS = 10_000;
const CREDS = "creds/main";
/** The type under which an entry of the journal goes along with what a step changed. No type of the library has it. */
const OPENED = "opened";

export interface Opened { conversation: string; value: Buffer }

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

const packed = (value: unknown): Buffer => Buffer.from(JSON.stringify(value, BufferJSON.replacer));
const unpacked = (value: Uint8Array): unknown => JSON.parse(Buffer.from(value).toString(), BufferJSON.reviver);

export async function openSession(ask: Ask): Promise<{ creds: AuthenticationCreds; keys: SignalKeyStore; save(value?: AuthenticationCreds): Promise<void> }> {
  const read = async (names: string[]) => { const answer = await ask({ ask: "read", names }); return new Map("values" in answer ? answer.values : []); };
  const kept = (await read([CREDS])).get(CREDS);
  const creds = kept ? unpacked(kept) as AuthenticationCreds : initAuthCreds();
  return {
    creds,
    async save(value = creds) { await ask({ ask: "commit", write: [{ name: CREDS, value: packed(value) }], remove: [] }); },
    keys: {
      async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
        const found = await read(ids.map((id) => `${type}/${id}`)), values: Record<string, SignalDataTypeMap[T]> = {};
        for (const id of ids) {
          const value = found.get(`${type}/${id}`);
          if (value) values[id] = (type === "app-state-sync-key" ? proto.Message.AppStateSyncKeyData.fromObject(unpacked(value) as object) : unpacked(value)) as SignalDataTypeMap[T];
        }
        return values;
      },
      async set(data) {
        const { [OPENED]: entries, ...parts } = data as SignalDataSet & { [OPENED]?: Record<string, Opened> };
        const all = Object.entries(parts).flatMap(([type, bucket]) => Object.entries(bucket ?? {}).map(([id, value]) => ({ name: `${type}/${id}`, value: value as unknown })));
        await ask({
          ask: "commit", write: all.filter(({ value }) => value != null).map(({ name, value }) => ({ name, value: packed(value) })), remove: all.filter(({ value }) => value == null).map(({ name }) => name),
          ...(entries ? { opened: Object.values(entries)[0]! } : {}),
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
export function withJournal(make: SocketConfig["makeSignalRepository"], describe: (ciphertext: Uint8Array, opened: Uint8Array) => Opened | null, over: (why: LineOver) => void): SocketConfig["makeSignalRepository"] {
  const opening = new AsyncLocalStorage<{ ciphertext: Uint8Array; seen: boolean }>();
  return (auth, logger, find): SignalRepositoryWithLIDStore => {
    const keys = auth.keys as SignalKeyStoreWithTransaction & { transactWith<T>(scope: unknown, work: () => Promise<T>): Promise<T> };
    const inner = make({ ...auth, keys: {
      ...keys,
      transactWith: <T>(scope: unknown, work: () => Promise<T>) => keys.transactWith(scope, async () => {
        const result = await work(), now = opening.getStore(), opened = (result as { plaintext?: unknown } | undefined)?.plaintext;
        if (now && !now.seen && opened instanceof Uint8Array) {
          now.seen = true;
          const entry = describe(now.ciphertext, opened);
          if (entry) await keys.set({ [OPENED]: { one: entry } } as SignalDataSet);
        }
        return result;
      }),
    } as typeof auth.keys }, logger, find);
    return {
      ...inner,
      async decryptMessage(asked) {
        if (asked.sessionScope) return inner.decryptMessage(asked);
        const now = { ciphertext: asked.ciphertext, seen: false }, opened = await opening.run(now, () => inner.decryptMessage(asked));
        // The library opened it some other way than the one above, so nothing was kept: it must not go on.
        if (!now.seen) { over("unkept"); return new Promise<never>(() => {}); }
        return opened;
      },
    };
  };
}
