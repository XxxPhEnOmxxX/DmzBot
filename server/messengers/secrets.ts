import type { MessengerDb } from "./db.ts";
import type { DriverContext, RefusedBecause, SetupField } from "./driver.ts";

export class FieldError extends Error {
  readonly code: "missing" | "unknown" | "invalid";
  readonly field: string;
  constructor(code: "missing" | "unknown" | "invalid", field: string) {
    super(code === "missing" ? `The field ${field} is needed to connect this channel.` : code === "invalid" ? `The field ${field} takes a whole number.` : `This channel has no field ${field}.`);
    this.name = "FieldError";
    this.code = code;
    this.field = field;
  }
}

/** The secret fields among those typed. Null: none was, and all that are needed are `kept`. A credential changes whole,
 * so half of a new one never joins half of the old. Security: an error names the field, never what was typed. */
export function secretFields(setup: readonly SetupField[], typed: Readonly<Record<string, string>>, kept: (name: string) => boolean): Record<string, string> | null {
  const unknown = Object.keys(typed).find((name) => !setup.some((field) => field.name === name));
  if (unknown !== undefined) throw new FieldError("unknown", unknown);
  const secret = setup.filter((field) => field.secret), given = secret.filter(({ name }) => typed[name]?.trim());
  const missing = secret.find((field) => !field.optional && !(given.length ? given.includes(field) : kept(field.name)));
  if (missing) throw new FieldError("missing", missing.name);
  return given.length ? Object.fromEntries(given.map(({ name }) => [name, typed[name]!])) : null;
}

/** The fields that are not secret, over those `kept` before; one left out stays, and one sent blank goes. */
export function settingFields(setup: readonly SetupField[], typed: Readonly<Record<string, string>>, kept: Readonly<Record<string, string>>): Record<string, string> {
  const unknown = Object.keys(typed).find((name) => !setup.some((field) => field.name === name));
  if (unknown !== undefined) throw new FieldError("unknown", unknown);
  const wrong = setup.find(({ name, limit }) => { const value = typed[name]?.trim(); return limit && value && !(/^\d{1,6}$/.test(value) && Number(value) >= limit.least); });
  if (wrong) throw new FieldError("invalid", wrong.name);
  return Object.fromEntries(setup.filter((field) => !field.secret).flatMap(({ name, optional }) => {
    const value = (typed[name] ?? kept[name] ?? "").trim();
    if (!value && !optional) throw new FieldError("missing", name);
    return value ? [[name, value]] : [];
  }));
}

/** What a connection keeps between one opening and the next: credentials, session, in one piece or in many, the point it read up to, its address, and whether
 * the service turned it away. */
export function createVault({ db, transaction, seal, open, refOf }: MessengerDb, now: () => number = Date.now) {
  const bound = (channel: string, name: string) => JSON.stringify([channel, name]);
  const opened = (what: string, value: Buffer | null): Buffer => {
    if (!value) throw new Error(`The ${what} of a channel could not be opened.`);
    return value;
  };
  const read = (channel: string, name: string): Buffer | null => {
    const row = db.prepare("SELECT sealed FROM secrets WHERE channel = ? AND name = ?").get(channel, name) as { sealed: Uint8Array } | undefined;
    return row ? opened(name, open("secret", bound(channel, name), row.sealed)) : null;
  };
  const write = (channel: string, name: string, value: string | Uint8Array): void => {
    db.prepare("INSERT INTO secrets (channel, name, sealed) VALUES (?, ?, ?) ON CONFLICT (channel, name) DO UPDATE SET sealed = excluded.sealed").run(channel, name, seal("secret", bound(channel, name), value));
  };
  const wipe = (channel: string): void => {
    for (const table of ["secrets", "sessions", "cursors", "refusals", "addresses"]) db.prepare(`DELETE FROM ${table} WHERE channel = ?`).run(channel);
  };

  const gone = (channel: string): void => {
    wipe(channel);
    for (const table of ["accounts", "reconfirmed", "group_leaves"]) db.prepare(`DELETE FROM ${table} WHERE channel = ?`).run(channel);
  };

  const partRef = (channel: string, name: string) => refOf(`session/${channel}`, name), kindRef = (channel: string, kind: string) => refOf(`session-kind/${channel}`, kind);
  const kindOf = (name: string): string => {
    const end = name.indexOf("/");
    // Security: the name may tell who someone is, so the error does not repeat it.
    if (end < 1) throw new Error("A part of a session is named by its kind and its id.");
    return name.slice(0, end);
  };
  /** The name goes sealed before the value, after its own length. */
  const packed = (name: string, value: Buffer): Buffer => {
    const text = Buffer.from(name), size = Buffer.alloc(4);
    size.writeUInt32BE(text.length);
    return Buffer.concat([size, text, value]);
  };
  const unpacked = (channel: string, ref: string, sealed: Uint8Array): { name: string; value: Buffer } => {
    const data = opened("session", open("session", bound(channel, ref), sealed)), end = 4 + data.readUInt32BE(0);
    return { name: data.subarray(4, end).toString(), value: data.subarray(end) };
  };
  const sweep = (): void => { db.prepare("DELETE FROM sessions WHERE until <= ?").run(now()); };

  return {
    sessionOf: (channel: string): DriverContext["session"] => ({
      read(names) {
        const find = db.prepare("SELECT sealed FROM sessions WHERE channel = ? AND ref = ? AND (until IS NULL OR until > ?)"), at = now(), found = new Map<string, Buffer>();
        for (const name of names) {
          const ref = partRef(channel, name), row = find.get(channel, ref, at) as { sealed: Uint8Array } | undefined;
          if (row) found.set(name, unpacked(channel, ref, row.sealed).value);
        }
        return found;
      },
      names: (kind) => db.prepare("SELECT ref, sealed FROM sessions WHERE channel = ? AND kind = ? AND (until IS NULL OR until > ?)").all(channel, kindRef(channel, kind), now())
        .map(({ ref, sealed }) => unpacked(channel, String(ref), sealed as Uint8Array).name),
      commit({ write: written = [], remove = [] }) {
        transaction(() => {
          sweep();
          const drop = db.prepare("DELETE FROM sessions WHERE channel = ? AND ref = ?");
          for (const name of remove) drop.run(channel, partRef(channel, name));
          const put = db.prepare(`INSERT INTO sessions (channel, kind, ref, conversation, until, sealed) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (channel, ref) DO UPDATE SET conversation = excluded.conversation, until = excluded.until, sealed = excluded.sealed`);
          for (const { name, value, conversation, until } of written) {
            const ref = partRef(channel, name);
            put.run(channel, kindRef(channel, kindOf(name)), ref, conversation === undefined ? null : refOf(`conversation/${channel}`, conversation), until ?? null, seal("session", bound(channel, ref), packed(name, value)));
          }
        });
      },
    }),
    /** Whether there is a credential or a session of the channel. */
    holds: (channel: string): boolean => db.prepare("SELECT 1 FROM sessions WHERE channel = ?1 UNION ALL SELECT 1 FROM secrets WHERE channel = ?1 LIMIT 1").get(channel) !== undefined,
    /** Deletes the parts of sessions past their time, of every channel. */
    sweep,
    secretsOf: (channel: string): DriverContext["secrets"] => ({
      read: (name) => read(channel, name),
      write: (name, value) => write(channel, name, value),
      clear: () => { db.prepare("DELETE FROM secrets WHERE channel = ?").run(channel); },
    }),
    cursorOf: (channel: string): DriverContext["cursor"] => ({
      read() {
        const row = db.prepare("SELECT sealed FROM cursors WHERE channel = ?").get(channel) as { sealed: Uint8Array } | undefined;
        return row ? opened("point", open("cursor", channel, row.sealed)).toString() : null;
      },
      write(value) {
        db.prepare("INSERT INTO cursors (channel, sealed) VALUES (?, ?) ON CONFLICT (channel) DO UPDATE SET sealed = excluded.sealed").run(channel, seal("cursor", channel, value));
      },
    }),
    addressOf: (channel: string) => ({
      read(): string | null {
        const row = db.prepare("SELECT sealed FROM addresses WHERE channel = ?").get(channel) as { sealed: Uint8Array } | undefined;
        return row ? opened("address", open("address", channel, row.sealed)).toString() : null;
      },
      write(value: string): void {
        db.prepare("INSERT INTO addresses (channel, sealed) VALUES (?, ?) ON CONFLICT (channel) DO UPDATE SET sealed = excluded.sealed").run(channel, seal("address", channel, value));
      },
    }),
    /** A new credential may be of another account, where the old session and point mean nothing. Which account it was stays,
     * for the change to be seen (accounts.ts). */
    replace(channel: string, values: Readonly<Record<string, string>>): void {
      transaction(() => {
        wipe(channel);
        for (const [name, value] of Object.entries(values)) write(channel, name, value);
      });
    },
    /** The service ended the session: only what someone typed is worth keeping. `ended` runs with it, when there was a
     * session in parts: when it throws, nothing is deleted. */
    endSession(channel: string, typed: readonly string[], ended: () => void = () => {}): void {
      transaction(() => {
        if (db.prepare("SELECT 1 FROM sessions WHERE channel = ? LIMIT 1").get(channel)) ended();
        for (const { name } of db.prepare("SELECT name FROM secrets WHERE channel = ?").all(channel)) {
          if (!typed.includes(String(name))) db.prepare("DELETE FROM secrets WHERE channel = ? AND name = ?").run(channel, String(name));
        }
        for (const table of ["sessions", "cursors", "addresses"]) db.prepare(`DELETE FROM ${table} WHERE channel = ?`).run(channel);
      });
    },
    forget: (channel: string): void => transaction(() => gone(channel)),
    /** A channel removed while the server was going down leaves nothing here. */
    keepOnly(channels: readonly string[]): void {
      transaction(() => {
        for (const { channel } of db.prepare("SELECT channel FROM secrets UNION SELECT channel FROM sessions UNION SELECT channel FROM cursors UNION SELECT channel FROM refusals UNION SELECT channel FROM addresses UNION SELECT channel FROM accounts UNION SELECT channel FROM reconfirmed UNION SELECT channel FROM group_leaves").all()) {
          if (!channels.includes(String(channel))) gone(String(channel));
        }
      });
    },
    refusalOf: (channel: string): RefusedBecause | null => (db.prepare("SELECT why FROM refusals WHERE channel = ?").get(channel)?.why as RefusedBecause | undefined) ?? null,
    refuse(channel: string, why: RefusedBecause): void {
      db.prepare("INSERT INTO refusals (channel, why, at) VALUES (?, ?, ?) ON CONFLICT (channel) DO UPDATE SET why = excluded.why, at = excluded.at").run(channel, why, now());
    },
    accept(channel: string): void { db.prepare("DELETE FROM refusals WHERE channel = ?").run(channel); },
    drop(channel: string, name: string): void { db.prepare("DELETE FROM secrets WHERE channel = ? AND name = ?").run(channel, name); },
  };
}
export type Vault = ReturnType<typeof createVault>;
