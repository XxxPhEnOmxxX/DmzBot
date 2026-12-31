// The links between agents as lines of the Studio's reading (2026-12-27-85). What of them the reader may see is
// agent-links/view.ts's to say; a line goes out only between two nodes the reader has.
import type { LinkView, LinkWebAction } from "../../shared/agent-link-view.ts";
import type { AgentLink, LinkEnd } from "../../shared/agent-link.ts";
import { nodeId, type StudioLink } from "../../shared/studio.ts";
import { personKeyOf } from "../person-key.ts";
import { action } from "./structure.ts";

/** The Studio's operation for each thing the web offers on a link (link-operations.ts). A yes to a request has none. */
const OPERATIONS: Partial<Record<LinkWebAction, string>> = { limit: "change_agent_link", pause: "pause_agent_link", resume: "resume_agent_link", end: "end_agent_link" };

export interface LinksDeps {
  /** The links as this reader is shown them. */
  links: readonly LinkView[];
  ends(linkId: string): Pick<AgentLink, "from" | "to"> | null;
  /** The person whose own agent the bot is. */
  personalOwner(botId: string): string | null;
}

export function readLinks({ links, ends, personalOwner }: LinksDeps, nodes: ReadonlySet<string>): StudioLink[] {
  const nodeOf = (end: LinkEnd): string => {
    // Security invariant: a person's own agent is named as the person, as on every list of links.
    const owner = end.kind === "person" ? end.id : end.kind === "bot" ? personalOwner(end.id) : null;
    if (owner !== null) return nodeId("person", personKeyOf(owner));
    return nodeId(end.kind === "group" ? "unit" : end.kind, end.id);
  };
  return links.flatMap((view) => {
    const link = ends(view.id);
    if (!link) return [];
    const from = nodeOf(link.from), to = nodeOf(link.to);
    return nodes.has(from) && nodes.has(to) ? [{ id: nodeId("link", view.id), from, to, kind: "agent", state: view.standing.status, ...(view.administration ? { administration: true as const } : {}),
      can: (view.actions ?? []).flatMap((one) => (OPERATIONS[one] ? [action(OPERATIONS[one], true, "")] : [])) }] : [];
  });
}
