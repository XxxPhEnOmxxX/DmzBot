// What "set up a team" may open on an existing bot: the rule of the bot's page (bot-floor.ts heldToFloor), asked about who
// asked for the turn when the plan is submitted, and about who answers its card.
import { isDeepStrictEqual } from "node:util";

import type { TeamSetupRequest } from "../../shared/team-setup.ts";
import { settingsAs } from "../app-settings/owner-scope.ts";
import { widensConnections } from "../manager-limits.ts";
import { personKey } from "../person-key.ts";
import type { Changes } from "../studio/changes.ts";
import { serverListChange } from "../studio/resource-operations.ts";
import { createThreadReaders, type ThreadReadersDeps } from "../studio/thread-readers.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import { heldToFloor, type BotFloorDeps } from "./bot-floor.ts";

export interface TeamSetupReachDeps extends BotFloorDeps {
  bot(botId: string): BotRecord | null | undefined;
  /** The person whose words began the turn; null with nobody there. */
  requester(botId: string, threadId: string): string | null;
  /** The Studio's History; without it a setup leaves no line. */
  history?: { changes: Pick<Changes, "recordChange">; version(): number; personId(person: string): string | undefined };
  /** Who reads a conversation, and whether each of them may read a bot's setup; without it nothing is named. */
  conversation?: ThreadReadersDeps & { edits(person: string, botId: string): boolean };
}

export type ServerLists = readonly { botId: string; before: string[] | null; after: string[] | null }[];

/** The field that goes further than who asks may take it; null when the plan stays within them. */
export function createTeamSetupReach(deps: TeamSetupReachDeps) {
  const floor = { people: deps.people, profileOff: deps.profileOff };
  const closed = (request: TeamSetupRequest, held: (bot: BotRecord, patch: Partial<BotRecord>) => ReturnType<typeof heldToFloor>): string | null => {
    for (const operation of request.operations) {
      const bot = operation.action === "update" ? deps.bot(operation.botId) : undefined;
      if (!bot) continue;
      const out = held(bot, operation.fields as Partial<BotRecord>);
      if ("connections" in out) return out.connections;
      if ("past" in out) return out.past;
    }
    return null;
  };
  const by = (auth: RequestAuth) => (bot: BotRecord, patch: Partial<BotRecord>) => heldToFloor(floor, auth, bot, patch);
  const readersOf = deps.conversation && createThreadReaders(deps.conversation);
  return {
    /** Security: what the bot is told it may repeat to the conversation, so a server is named there only when everyone who
     * reads it may read the list of every bot concerned. */
    told: (threadId: string, botIds: readonly string[]): boolean =>
      readersOf?.(threadId)?.every((person) => botIds.every((botId) => deps.conversation!.edits(person, botId))) === true,
    /** Security: a turn with no person opens nothing. */
    asked(request: TeamSetupRequest): string | null {
      const person = deps.requester(request.botId, request.threadId);
      return closed(request, (bot, patch) => {
        if (person) return settingsAs.run({ person, ownOnly: true }, () => by({ kind: "turn" })(bot, patch));
        const field = widensConnections(bot, patch);
        return field ? { connections: field } : { patch };
      });
    },
    answered: (auth: RequestAuth, request: TeamSetupRequest): string | null => closed(request, by(auth)),
    /** A line for each list that changed, of who answered the card or else of who asked; with no person, none. */
    recorded(request: TeamSetupRequest, auth: RequestAuth | undefined, lists: ServerLists): void {
      const person = !auth ? deps.requester(request.botId, request.threadId) : auth.kind === "session" ? personKey(auth.session) : null;
      const author = person ? deps.history?.personId(person) : undefined;
      if (!author) return;
      for (const { botId, before, after } of lists) {
        if (isDeepStrictEqual(before, after)) continue;
        deps.history!.changes.recordChange({ by: author, via: "bot", botId: request.botId, orgVersion: deps.history!.version(), ...serverListChange(botId, before, after) });
      }
    },
  };
}
