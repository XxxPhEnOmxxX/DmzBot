import type { DemandLink } from "../../shared/demands.ts";
import { demandProblems, type DemandStore } from "./store.ts";

function hasCycle(links: DemandLink[], start: string): boolean {
  const seen = new Set<string>();
  const next = links.filter(link => link.from === start).map(link => link.to);
  for (let id = next.pop(); id !== undefined; id = next.pop()) {
    if (id === start) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const link of links) if (link.from === id) next.push(link.to);
  }
  return false;
}

/** Every rule the registry must hold after any scenario; empty when it does. */
export function checkDemands(store: DemandStore): string[] {
  const problems: string[] = [];
  const demands = store.list({});
  const ids = new Set(demands.map(d => d.id));
  const links = new Map<string, DemandLink>();
  for (const d of demands) {
    const label = `demand ${d.id} (${d.status})`;
    problems.push(...demandProblems(d).map(problem => `${label}: ${problem}`));
    const changes = store.events(d.id).filter(event => event.kind !== "linked");
    if (changes.length !== d.version || changes.some((event, index) => event.version !== index + 1)) {
      problems.push(`${label}: version ${d.version} with ${changes.length} changes in its history`);
    }
    const last = changes.at(-1);
    if (last && (last.status !== d.status || last.owes !== d.owes)) problems.push(`${label}: its history ends ${last.status}, owed by ${last.owes}`);
    for (const link of store.linksOf(d.id)) {
      links.set(`${link.from} ${link.kind} ${link.to}`, link);
      const missing = [link.from, link.to].find(id => !ids.has(id));
      if (missing !== undefined) problems.push(`${label}: linked to ${missing}, which is missing`);
    }
  }
  for (const kind of ["part", "depends"] as const) {
    const ofKind = [...links.values()].filter(link => link.kind === kind);
    if (demands.some(d => hasCycle(ofKind, d.id))) problems.push(`links: ${kind} has a cycle`);
  }
  return problems;
}
