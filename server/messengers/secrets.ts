import type { MessengerDb } from "./db.ts";
import type { DriverContext, RefusedBecause, SetupField } from "./driver.ts";

export class FieldError extends Error {
  readonly code: "missing" | "unknown";
  readonly field: string;
  constructor(code: "missing" | "unknown", field: string) {
    super(code === "missing" ? `The field ${field} is needed to connect this channel.` : `This channel has no field ${field}.`);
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
  return Object.fromEntries(setup.filter((field) => !field.secret).flatMap(({ name, optional }) => {
    const value = (typed[name] ?? kept[name] ?? "").trim();
    if (!value && !optional) throw new FieldError("missing", name);
    return value ? [[name, value]] : [];
  }));
}

/** What a connection keeps between one opening and the next: credentials, session, the point it read up to, its address, and whether
 * the service turned it away. */
export function createVault({ db, transaction, seal, open }: MessengerDb, now: () => number = Date.now) {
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
    for (const table of ["secrets", "cursors", "refusals", "addresses"]) db.prepare(`DELETE FROM ${table} WHERE channel = ?`).run(channel);
  };

  return {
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
    /** A new credential may be of another account, where the old session and point mean nothing. */
    replace(channel: string, values: Readonly<Record<string, string>>): void {
      transaction(() => {
        wipe(channel);
        for (const [name, value] of Object.entries(values)) write(channel, name, value);
      });
    },
    /** The service ended the session: only what someone typed is worth keeping. */
    endSession(channel: string, typed: readonly string[]): void {
      transaction(() => {
        for (const { name } of db.prepare("SELECT name FROM secrets WHERE channel = ?").all(channel)) {
          if (!typed.includes(String(name))) db.prepare("DELETE FROM secrets WHERE channel = ? AND name = ?").run(channel, String(name));
        }
        for (const table of ["cursors", "addresses"]) db.prepare(`DELETE FROM ${table} WHERE channel = ?`).run(channel);
      });
    },
    forget: (channel: string): void => transaction(() => wipe(channel)),
    /** A channel removed while the server was going down leaves nothing here. */
    keepOnly(channels: readonly string[]): void {
      transaction(() => {
        for (const { channel } of db.prepare("SELECT channel FROM secrets UNION SELECT channel FROM cursors UNION SELECT channel FROM refusals UNION SELECT channel FROM addresses").all()) {
          if (!channels.includes(String(channel))) wipe(String(channel));
        }
      });
    },
    refusalOf: (channel: string): RefusedBecause | null => (db.prepare("SELECT why FROM refusals WHERE channel = ?").get(channel)?.why as RefusedBecause | undefined) ?? null,
    refuse(channel: string, why: RefusedBecause): void {
      db.prepare("INSERT INTO refusals (channel, why, at) VALUES (?, ?, ?) ON CONFLICT (channel) DO UPDATE SET why = excluded.why, at = excluded.at").run(channel, why, now());
    },
    accept(channel: string): void { db.prepare("DELETE FROM refusals WHERE channel = ?").run(channel); },
  };
}
export type Vault = ReturnType<typeof createVault>;
