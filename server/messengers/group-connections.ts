// What each connection of a bot reads and what it does, for who marks it in a group (2026-12-27-96, section 5): the list
// that is on the screen when a connection is marked is the list of what it may read there.
import type { ToolClasses } from "../../shared/action-class.ts";
import type { ChatAppsMcp } from "../chat-apps-mcp.ts";
import { modelVisible } from "../mcp-app-observer.ts";
import { hintsOf, type McpProbeTool } from "../mcp-probe.ts";
import { toolClassNow } from "../mcp-tool-classes.ts";

/** `tools` null: its list could not be read now. `classes`: what a person decided for its tools. */
export interface BotConnection { connection: string; tools: readonly McpProbeTool[] | null; classes?: ToolClasses }
/** `reads` null: nobody can say what it reads, so it can only be let act. */
export interface ConnectionView { connection: string; reads: string[] | null; acts: string[] }

/** What is not known to read counts as acting. */
export const createConnectionView = (connectionsOf: (bot: string) => Promise<readonly BotConnection[]>) => async (bot: string): Promise<ConnectionView[]> =>
  (await connectionsOf(bot)).map(({ connection, tools, classes }) => {
    if (tools === null) return { connection, reads: null, acts: [] };
    const reads: string[] = [], acts: string[] = [];
    for (const tool of tools) (toolClassNow(connection, tool.name, classes && Object.hasOwn(classes, tool.name) ? classes[tool.name] : undefined, tool) === "read" ? reads : acts).push(tool.name);
    return { connection, reads, acts };
  });

export interface BotConnectionsDeps {
  /** The bot's own connections, and none that a person lends their turns. */
  namesOf(bot: string): readonly string[];
  /** Null when there is no such bot. */
  open(bot: string, name: string, signal: AbortSignal): ReturnType<ChatAppsMcp["openServerAlone"]> | null;
  classesOf(name: string): ToolClasses | undefined;
  waitMs?: number;
}
const WAIT_MS = 20_000;

/** Asked of each server as a call in the group asks it (host/messenger-group-call.ts), so that both judge the same list. */
export const createBotConnections = ({ namesOf, open, classesOf, waitMs = WAIT_MS }: BotConnectionsDeps) => (bot: string): Promise<BotConnection[]> =>
  Promise.all(namesOf(bot).map(async (connection) => {
    const signal = AbortSignal.timeout(waitMs), late = new Promise<never>((_, reject) => { signal.addEventListener("abort", () => reject(new Error("too long")), { once: true }); });
    const alone = open(bot, connection, signal), classes = classesOf(connection);
    async function listed(): Promise<McpProbeTool[] | null> {
      const opened = await alone?.opened;
      if (!opened?.ok) return null;
      return (await opened.server.tools(signal)).flatMap((tool) => (typeof tool.name === "string" && modelVisible(tool) ? [{ name: tool.name, ...hintsOf(tool.annotations) }] : []));
    }
    try { return { connection, tools: await Promise.race([listed(), late]), ...(classes ? { classes } : {}) }; }
    catch { return { connection, tools: null }; }
    finally { alone?.close(); }
  }));
