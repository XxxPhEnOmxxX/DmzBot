// Copies of a file whose content could not be understood, kept beside it so the bytes are not lost.
import { createHash } from "node:crypto";
import { chmodSync, constants, copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname } from "node:path";

/** Copies of unreadable content kept beside the file; a further one is not copied. */
const ASIDE_COPIES = 5;

/** Copies the unreadable file beside itself, named by its content so the same content is copied once. Returns the copy's
 * path, or null when there is nothing to copy or the copy cannot be made. The file itself stays where it is. */
export function keepUnreadableAside(file: string): string | null {
  try {
    const aside = `${file}.unreadable-${createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12)}`;
    if (existsSync(aside)) return aside;
    if (readdirSync(dirname(file)).filter((name) => name.startsWith(`${basename(file)}.unreadable-`)).length >= ASIDE_COPIES) return null;
    copyFileSync(file, aside, constants.COPYFILE_EXCL);
    chmodSync(aside, 0o600);
    return aside;
  } catch {
    return null;
  }
}

export interface KeptFile<T> {
  state: "ok" | "missing" | "unreadable";
  /** What the file says; undefined unless the state is "ok". */
  value?: T;
}

/** Reads a JSON file whose loss changes what may run, so one that is there and cannot be understood is never taken for
 * one that was never written: it is logged and copied aside. `parse` returns undefined for a shape it does not know;
 * `consequence` says in the log what that means meanwhile. The line never quotes the file. */
export function readKeptFile<T>(file: string, parse: (data: unknown) => T | undefined, consequence: string): KeptFile<T> {
  let reason = "not the expected shape";
  try {
    const value = parse(JSON.parse(readFileSync(file, "utf8")));
    if (value !== undefined) return { state: "ok", value };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { state: "missing" };
    reason = error instanceof SyntaxError ? "invalid JSON" : (code ?? "unable to read");
  }
  console.error(`${file} cannot be read (${reason}), so ${consequence}; a copy is at ${keepUnreadableAside(file) ?? "no path (the copy failed)"}`);
  return { state: "unreadable" };
}

/** Called before writing over a file that read as unreadable. Security invariant: its bytes are copied first, or it is
 * not written at all. */
export function assertKeptAside(file: string): void {
  if (!existsSync(file) || keepUnreadableAside(file) !== null) return;
  throw Object.assign(new Error(`${basename(file)} could not be read or copied, so it was not changed. Repair it on the server first.`), { status: 503 });
}
