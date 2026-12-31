// The cards of the tools `studio`, `group_setup` and `mcp_server` (release) that wait for a yes (2026-12-27-91), kept by their ids so that the map finds them without
// reading every conversation, also after a restart. The card stays the only truth: what is kept says where to look, and who
// may read it and what it would do are asked there, on every reading. A file that can't be read loses only the map's view.
import { readFileSync } from "node:fs";

import { z } from "zod";

import type { StudioAsk } from "../../shared/studio-asks.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { StoreChange } from "../store.ts";

const keptSchema = z.array(z.object({ threadId: z.string(), requestId: z.string() }));
type Kept = z.infer<typeof keptSchema>[number];

export interface AskListDeps {
  file: string;
  onChange(listener: (change: StoreChange) => void): void;
  /** `closed`: there is nothing to answer any more. Null: not this person's. */
  pending(ask: Kept & { person: string }): Promise<StudioAsk | "closed" | null>;
  /** The refusal the card's own answer would give a yes, or null: what would be refused is not offered. */
  refusal(auth: RequestAuth, threadId: string, requestId: string): string | null;
}

export function createAskList({ file, onChange, pending, refusal }: AskListDeps) {
  const read = (): Kept[] => {
    try {
      return keptSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    } catch {
      return [];
    }
  };
  let kept = read();
  const keep = (next: Kept[]): void => {
    kept = next;
    try {
      writeFileAtomic(file, JSON.stringify(kept), { mode: 0o600 });
    } catch (error) {
      console.error(`studio: the requests that wait were not saved (${error instanceof Error ? error.message : "unknown"})`);
    }
  };
  onChange((change) => {
    if (change.type !== "message") return;
    const card = change.message.card, mcp = card?.mcpRequest;
    // Of mcp_server, only what gives access: its other cards change the servers themselves, and show nothing on the map.
    const requestId = card?.studioRequest?.requestId ?? card?.orgRequest?.requestId ?? (mcp?.action === "release" || mcp?.action === "release_address" ? mcp.requestId : undefined);
    if (!card || !requestId || card.answered || card.dismissed || card.expired || kept.some((one) => one.requestId === requestId)) return;
    keep([...kept, { threadId: change.threadId, requestId }]);
  });
  return {
    async of(person: string, auth: RequestAuth): Promise<StudioAsk[]> {
      const found = await Promise.all(kept.map(async (one) => ({ one, ask: await pending({ ...one, person }) })));
      const over = new Set(found.flatMap(({ one, ask }) => (ask === "closed" ? [one.requestId] : [])));
      if (over.size) keep(kept.filter(({ requestId }) => !over.has(requestId)));
      // Of every kind of card at once: the map offers no yes that the conversation would refuse.
      return found.flatMap(({ ask }) => (ask && ask !== "closed" && !refusal(auth, ask.threadId, ask.requestId) ? [ask] : []));
    },
  };
}

let groups: AskListDeps["pending"] | null = null;

/** The groups cards are read by their own host, made apart from the tool's: it says here who answers for them. */
export function serveGroupAsks(by: AskListDeps["pending"]): void { groups = by; }
/** Until it does, a groups card waits unseen. */
export const groupAsk: AskListDeps["pending"] = async (ask) => groups?.(ask) ?? null;

let releases: AskListDeps["pending"] | null = null;
/** The same for the release cards of mcp_server, read by the chat's MCP host. */
export function serveReleaseAsks(by: AskListDeps["pending"]): void { releases = by; }
export const releaseAsk: AskListDeps["pending"] = async (ask) => releases?.(ask) ?? null;

/** Where the route asks for them: the tool's host, which is made after the Studio's, hands them in. */
export function createStudioAsks() {
  let served: ((person: string, auth: RequestAuth) => Promise<StudioAsk[]>) | null = null;
  return {
    serve(by: (person: string, auth: RequestAuth) => Promise<StudioAsk[]>): void { served = by; },
    of: async (person: string, auth: RequestAuth): Promise<StudioAsk[]> => served?.(person, auth) ?? [],
  };
}
export type StudioAsks = ReturnType<typeof createStudioAsks>;
