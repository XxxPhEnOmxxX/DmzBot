// "This conversation read outside content" (ADR 0022): kept by the server, per conversation (a bot's or a room's), for as
// long as what was read is still in its context. A summary, a resume and a restart keep it, a hand-off carries it, and
// only Start fresh clears it.
// Security invariant: no tool argument writes or clears it, and a mark that cannot be read counts as marked.
import { readFileSync } from "node:fs";
import { z } from "zod";

import { RESERVED_MCP_NAMES } from "../shared/mcp-name.ts";
import { ASK_SERVER } from "./drivers/claude-asks.ts";
import { writeFileAtomic } from "./atomic.ts";
import { eventOrigin, type WorkOrigin } from "./peer-provenance.ts";

/** `link`: text that arrived through a link between agents (ADR 0023). `messenger`: what a person forwarded
 * from one (host/messenger-person.ts). `line`: another line of the bot's work, read by who operates it (ADR 0034). `unknown`: the mark could not be read. */
const KINDS = ["connector", "mcp", "email", "browser", "data", "web-search", "attachment", "event", "script", "link", "messenger", "line", "unknown"] as const;
const sourceSchema = z.object({ kind: z.enum(KINDS), name: z.string().optional() });
export type OutsideSource = z.infer<typeof sourceSchema>;

const fileSchema = z.object({
  v: z.literal(1),
  threads: z.record(z.string(), z.array(sourceSchema)),
  /** Set once the file was found unreadable: every conversation counts as marked but those started fresh since. */
  unreadable: z.object({ fresh: z.array(z.string()) }).optional(),
});

/** A short name (an app, a server, a host): never a whole address or any content. */
const NAME_MAX = 64;
/** Past this a conversation is marked enough: more names would only grow the file. */
const SOURCES_MAX = 32;
/** How a file that came with a person's message is written into its text (src/lib/composer-attachments.ts). */
const FILE_TAG = /<attached-(?:file|image)[\t ]+path="/;
const WEB_TOOLS = new Set(["WebSearch", "WebFetch", "web_search"]);
const ownServer = (name: string): boolean => RESERVED_MCP_NAMES.has(name) || name === ASK_SERVER;

/** The outside source a tool the engine started reads from, where the engine says enough to tell. DmzBot's own servers
 * are marked where they run, so they are not guessed at here. */
export function sourceOfToolStart(event: { itemType: string; title?: string; mcpServer?: string }): OutsideSource | null {
  if (event.itemType !== "tool") return null;
  const server = event.mcpServer ?? /^mcp__(.+?)__/.exec(event.title ?? "")?.[1];
  if (server !== undefined) return ownServer(server) ? null : { kind: "mcp", name: server };
  return WEB_TOOLS.has(event.title ?? "") ? { kind: "web-search" } : null;
}

/** The parts of a store change read here (store.ts StoreChange). */
export interface StoreNews {
  type: string;
  threadId?: string;
  message?: { role: string; kind: string; text?: string; attachments?: ReadonlyArray<{ kind: string }>; compaction?: { fresh?: boolean }; threadPost?: { fromThreadId: string } };
}

const same = (a: OutsideSource, b: OutsideSource): boolean => a.kind === b.kind && a.name === b.name;

export function createTurnTaint({ file, onRead, onAcross }: { file: string; /** Each read, repeats included (host/work-events.ts). */ onRead?(threadId: string, source: OutsideSource): void; /** What was read in another line of work came in, or came in again. */ onAcross?(threadId: string): void }) {
  const threads = new Map<string, OutsideSource[]>();
  let fresh: Set<string> | undefined;
  try {
    const saved = fileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    for (const [threadId, sources] of Object.entries(saved.threads)) threads.set(threadId, sources);
    if (saved.unreadable) fresh = new Set(saved.unreadable.fresh);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") fresh = new Set();
  }

  const save = (): void => writeFileAtomic(file, JSON.stringify({ v: 1, threads: Object.fromEntries(threads), ...(fresh ? { unreadable: { fresh: [...fresh] } } : {}) }), { mode: 0o600 });
  const readSources = (threadId: string): readonly OutsideSource[] => {
    const sources = threads.get(threadId) ?? [];
    return fresh && !fresh.has(threadId) ? [...sources, { kind: "unknown" }] : sources;
  };

  /** Adds what the conversation does not have yet, and writes only then: most calls read a source it already has. */
  const add = (threadId: string, sources: readonly OutsideSource[]): void => {
    const kept = threads.get(threadId) ?? [];
    const next = [...kept];
    for (const source of sources) {
      const name = source.name?.split("\n")[0]!.trim().slice(0, NAME_MAX);
      const clean: OutsideSource = name ? { kind: source.kind, name } : { kind: source.kind };
      // What keeps it from the bot's skills is never left out for room.
      if ((next.length < SOURCES_MAX || clean.kind === "line") && !next.some((one) => same(one, clean))) next.push(clean);
    }
    if (next.length === kept.length) return;
    threads.set(threadId, next);
    save();
  };
  const across = (sources: readonly OutsideSource[]): boolean => sources.some(({ kind }) => kind === "line");

  /** A read as it happens: marked, then told. Telling never touches the mark. */
  const read = (threadId: string, source: OutsideSource): void => {
    add(threadId, [source]);
    if (across([source])) onAcross?.(threadId);
    try { onRead?.(threadId, source); } catch (error) { console.error("turn taint: could not tell of a read", error); }
  };

  const freshStart = (threadId: string): void => {
    const had = threads.delete(threadId);
    const cleared = fresh !== undefined && !fresh.has(threadId);
    if (cleared) fresh!.add(threadId);
    if (had || cleared) save();
  };

  /** The text goes where the work goes: `to` now holds whatever `from` read. */
  const inherit = (from: string, to: string): void => {
    if (from === to) return;
    const sources = readSources(from);
    add(to, sources);
    if (across(sources)) onAcross?.(to);
  };
  /** Whether `to` already holds whatever `from` read, so that words of the one mark nothing new in the other. */
  const covers = (to: string, from: string): boolean => {
    const has = readSources(to);
    return from === to || readSources(from).every((source) => has.some((one) => same(one, source)));
  };
  /** The conversation was deleted. */
  const forget = (threadId: string): void => {
    guarded.delete(threadId); pending.delete(threadId);
    if (threads.delete(threadId)) save();
  };

  // Servers whose calls the door judges before they run (F4c2): marked there, so a mark made as the call starts would
  // hold the very call that first reads. Their end marks too, should the door not have run.
  const guarded = new Map<string, ReadonlySet<string>>();
  const pending = new Map<string, Map<string, OutsideSource>>();

  return {
    inherit,
    covers,
    markRead: read,
    /** A turn mounts MCP servers of the person's own. Behind the door (`behindDoor`) each call, resource and request of
     * the server marks there. With no door, an engine that doesn't say which server a call ran on can't mark at the
     * call, so mounting marks. */
    mcpMounted(threadId: string, servers: readonly string[], engineNamesCalls: boolean | undefined, behindDoor?: boolean): void {
      if (behindDoor) guarded.set(threadId, new Set(servers)); else guarded.delete(threadId);
      if (engineNamesCalls || behindDoor) return;
      for (const name of servers) add(threadId, [{ kind: "mcp", name }]);
    },
    /** An outside event's run is itself outside content: a webhook, an app event, a channel, an outside agent.
     * `born` is what the conversation's run had read before the turn (host/outside-lineage.ts). */
    turnStarted(threadId: string, origin: WorkOrigin | undefined, born?: OutsideSource | null): void {
      const source = born ?? (eventOrigin(origin) ? { kind: "event" as const } : null);
      if (source) read(threadId, source);
    },
    /** What the conversation store records: files that came in, a note posted from another conversation, Start fresh and
     * a conversation deleted. Subscribed to the store, so every door that writes there is covered. */
    storeChanged(change: StoreNews): void {
      if (change.type === "thread.deleted") return forget(change.threadId!);
      if (change.type !== "message" || !change.message) return;
      const { threadId, message } = change as { threadId: string; message: NonNullable<StoreNews["message"]> };
      if (message.kind === "compaction" && message.compaction?.fresh) return freshStart(threadId);
      if (message.threadPost) inherit(message.threadPost.fromThreadId, threadId);
      // A voice note is the person speaking.
      if (message.role === "user" && (FILE_TAG.test(message.text ?? "") || message.attachments?.some((file) => file.kind !== "audio"))) add(threadId, [{ kind: "attachment" }]);
    },
    observe(event: { type: string; threadId: string; itemType?: string; itemId?: string; title?: string; mcpServer?: string }): void {
      const waiting = pending.get(event.threadId);
      if (event.type === "turn.completed") {
        pending.delete(event.threadId);
        for (const source of waiting?.values() ?? []) read(event.threadId, source);
        return;
      }
      if (event.type === "item.completed") {
        const source = event.itemId === undefined ? undefined : waiting?.get(event.itemId);
        if (source) { waiting!.delete(event.itemId!); read(event.threadId, source); }
        return;
      }
      if (event.type !== "item.started") return;
      const source = sourceOfToolStart({ itemType: event.itemType ?? "", title: event.title, mcpServer: event.mcpServer });
      if (!source) return;
      if (source.kind === "mcp" && event.itemId !== undefined && guarded.get(event.threadId)?.has(source.name ?? "")) {
        pending.set(event.threadId, (waiting ?? new Map()).set(event.itemId, source));
        return;
      }
      read(event.threadId, source);
    },
    freshStart,
    forget,
    readSources,
    /** Whether what this conversation holds came from another line of work, or may have. */
    readAcross: (threadId: string): boolean => readSources(threadId).some(({ kind }) => kind === "line" || kind === "unknown"),
    /** Writes on a send or change card waiting for a yes which kinds of outside content its conversation read. */
    noteCard<M extends { card?: object }>(threadId: string, message: M): M {
      const card = message.card as ({ requestId?: string; requestType?: string } & Record<string, unknown>) | undefined;
      if (!card?.requestId || card.requestType === "question" || !Object.keys(card).some((key) => /(?:Request|Batch|heldAction)$/.test(key))) return message;
      const kinds = [...new Set(readSources(threadId).map((source) => source.kind))];
      return kinds.length ? { ...message, card: { ...card, outsideSources: kinds } } : message;
    },
    /** The question a gate and a link's acceptance ask: did this conversation read outside content? */
    turnReadOutside: (threadId: string): boolean => readSources(threadId).length > 0,
  };
}

export type TurnTaint = ReturnType<typeof createTurnTaint>;
