// What a package asks to have connected, and whether a yes is to that list (2026-12-27-89, T12).
import type { PackageDocument } from "../shared/package-format.ts";

export type Needs = Readonly<Record<string, readonly string[]>>;
export const NEEDS_CHANGED_MESSAGE = "This template changed since you read it. Open it again.";

/** What each bot of the file asks for: ids of our list, never text of the file's (package-format.ts). */
export const needsOf = (document: PackageDocument) => document.package.agents.flatMap((agent) => agent.needs?.length ? [{ agent: agent.key, name: agent.name, needs: agent.needs }] : []);

/** Security: a yes connects only what was read, the whole list of it. */
export function sameNeeds(agreed: Needs, shown: ReturnType<typeof needsOf>): boolean {
  const whole = (needs: Needs) => JSON.stringify(Object.keys(needs).sort().map((key) => [key, [...needs[key]!].sort()]));
  return whole(agreed) === whole(Object.fromEntries(shown.map((one) => [one.agent, one.needs])));
}
