// Where the answers of a line of work go out (ADR 0034, I5): by where its last message came in. The web shows everything
// and is what a line has until a message says otherwise. Every other way is registered by what brings its messages in.
import { clean } from "../records-block.ts";
import type { WorkLines } from "./lines.ts";

/** What one way out can carry besides text. */
export interface ReplyRoute { channel: string; supports: { table: boolean; card: boolean; attachment: boolean } }

export const WEB_ROUTE: ReplyRoute = { channel: "web", supports: { table: true, card: true, attachment: true } };

export function createReplyRoutes({ registry }: { registry(): Pick<WorkLines, "arrivedBy" | "setArrivedBy"> | null }) {
  const routes = new Map([[WEB_ROUTE.channel, WEB_ROUTE]]);
  return {
    registerRoute(route: ReplyRoute): void { routes.set(route.channel, route); },
    /** A message of this line went into its conversation. Not when it is only queued: the turn that runs answers another. */
    arrivedBy(line: string, channel: string): void {
      const lines = registry();
      if (lines && (lines.arrivedBy(line) ?? WEB_ROUTE.channel) !== channel) lines.setArrivedBy(line, channel);
    },
    /** The web when nothing is known, or what brought it is no longer registered. */
    replyRoute: (line: string): ReplyRoute => routes.get(registry()?.arrivedBy(line) ?? WEB_ROUTE.channel) ?? WEB_ROUTE,
  };
}

export type ReplyRoutes = ReturnType<typeof createReplyRoutes>;

/** For the prompt of a turn that answers there; empty when everything fits. */
export function routeNote({ channel, supports }: ReplyRoute): string {
  const missing = [...(supports.table ? [] : ["tables"]), ...(supports.card ? [] : ["cards"]), ...(supports.attachment ? [] : ["attachments"])];
  if (!missing.length) return "";
  return `\n\nYour reply here goes out by ${clean(channel, 40)}, which cannot show ${missing.join(" or ")}. Say it in short text instead.`;
}
