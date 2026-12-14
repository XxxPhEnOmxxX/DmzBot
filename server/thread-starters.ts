// Who each thread is for (server-private, 0600, never on the wire): decides whose session may answer its cards on a shared workspace.
import { readFileSync } from "node:fs";

import { writeFileAtomic } from "./atomic.ts";

const KEY = /^p_[\w-]{22}$/;
const THREAD = /^[\w-]{1,128}$/;

export class ThreadStarters {
  private readonly starters = new Map<string, string>();
  private readonly file: string;
  private pending: NodeJS.Immediate | null = null;

  constructor(file: string) {
    this.file = file;
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return;
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    for (const [threadId, person] of Object.entries(raw)) {
      if (THREAD.test(threadId) && typeof person === "string" && KEY.test(person)) this.starters.set(threadId, person);
    }
  }

  get(threadId: string): string | undefined {
    return this.starters.get(threadId);
  }

  threadsOf(person: string, limit: number): string[] {
    const threads: string[] = [];
    for (const [threadId, starter] of [...this.starters].reverse()) {
      if (starter !== person) continue;
      threads.push(threadId);
      if (threads.length >= limit) break;
    }
    return threads;
  }

  people(): Set<string> {
    return new Set(this.starters.values());
  }

  reassign(move: (person: string) => boolean, to: string): string[] {
    if (!KEY.test(to)) return [];
    const moved: string[] = [];
    for (const [threadId, person] of this.starters) {
      if (person === to || !move(person)) continue;
      this.starters.set(threadId, to);
      moved.push(threadId);
    }
    if (moved.length) this.write();
    return moved;
  }

  /** A conversation whose person left the team, handed to the one it was shared with. */
  handTo(threadId: string, person: string): void {
    if (!KEY.test(person) || !this.starters.has(threadId)) return;
    this.starters.set(threadId, person);
    this.write();
  }

  /** Record once; a thread keeps the person it was first opened for. */
  set(threadId: string, person: string | undefined): void {
    if (!person || !KEY.test(person) || !THREAD.test(threadId) || this.starters.has(threadId)) return;
    this.starters.set(threadId, person);
    this.save();
  }

  /** A deleted conversation's person goes with it. The file is saved once at the end of the tick, so a delete of many
   * conversations writes it once; a lost save leaves only the entry of an id that is never reused. */
  forget(threadId: string): void {
    if (!this.starters.delete(threadId) || this.pending) return;
    this.pending = setImmediate(() => this.save());
  }

  private write(): void {
    if (this.pending) clearImmediate(this.pending);
    this.pending = null;
    writeFileAtomic(this.file, JSON.stringify(Object.fromEntries(this.starters)) + "\n", { mode: 0o600 });
  }

  private save(): void {
    try {
      this.write();
    } catch (error) {
      console.warn(`thread starters: could not save ${this.file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
