// What a test connects to the bot it makes. A bot has only what someone connected, so a test that needs a tool names it:
// `withOnly`, or `withEverything` where the test is about a bot that has it all, and then the test says why.
// Both go in `store.createBot` and in the body of POST /api/bots.
import { CONNECTION_IDS, type ConnectionId } from "../../shared/connections.ts";

export const EVERYTHING: readonly ConnectionId[] = CONNECTION_IDS;

export const withOnly = <T extends object>(profile: T, ...connections: ConnectionId[]): T & { connections: ConnectionId[] } => ({ ...profile, connections });
export const withEverything = <T extends object>(profile: T): T & { connections: ConnectionId[] } => withOnly(profile, ...EVERYTHING);
