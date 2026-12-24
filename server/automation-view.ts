// The one rule of who sees what of a routine, webhook or app event (ADR 0027). Every reading path asks it, through
// VisibleSet.automationLevel (bot-visibility.ts), which gathers the facts.

/** "summary": that it exists, when it runs, whose it is and how it goes; none of its content. */
export type AutomationView = "full" | "summary" | "none";

export interface AutomationFacts {
  authorless: boolean;
  mine: boolean;
  /** Manages its bot: bots.manage, or responsible for its group (host/bot-manages.ts). */
  manages: boolean;
  /** For a room's goal or webhook: whether this person reads the room. Absent for one of no room. A deleted room is read
   * by nobody. */
  groupRoom?: "reads" | "unread";
  /** On another person's own DmzBot. */
  anothersOwnBot: boolean;
  /** Born in another person's private conversation, or in a room this person doesn't read. */
  originHidden: boolean;
}

export function automationView(facts: AutomationFacts): AutomationView {
  if (facts.mine) return "full";
  if (facts.groupRoom) return facts.groupRoom === "reads" ? "full" : "none";
  if (facts.anothersOwnBot || facts.originHidden) return "none";
  if (facts.authorless) return "full";
  return facts.manages ? "summary" : "none";
}
