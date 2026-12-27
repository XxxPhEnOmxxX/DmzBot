// The links that just lost who granted them, each said once (host/automation-authority.ts asks at each of its checks).
import type { AgentLink } from "../../shared/agent-link.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import { linkStatus, lostGrant, type LinkFacts } from "./policy.ts";

export function newlyPaused(store: AgentLinkStore, facts: LinkFacts, now: number): { link: AgentLink; grantor: string }[] {
  const found: { link: AgentLink; grantor: string }[] = [];
  const policy = store.policy();
  for (const link of store.list()) {
    const grantor = link.grantedBy;
    if (link.state === "ended" || grantor === null) continue;
    const told = store.pauseTold(link.id);
    if (!lostGrant(link, facts)) {
      if (told !== null) store.setPauseTold(link.id, null);
      continue;
    }
    const standing = linkStatus(link, facts, policy, now);
    if (told === grantor || standing.status !== "paused" || standing.reason !== "grantor") continue;
    store.setPauseTold(link.id, grantor);
    found.push({ link, grantor });
  }
  return found;
}
