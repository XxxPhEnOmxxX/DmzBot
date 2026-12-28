// What each connection of a bot reads and what it does, for who marks it in a group (2026-12-27-96, section 5): the list
// that is on the screen when a connection is marked is the list of what it may read there.
import type { ToolClasses } from "../../shared/action-class.ts";
import type { McpProbeTool } from "../mcp-probe.ts";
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
