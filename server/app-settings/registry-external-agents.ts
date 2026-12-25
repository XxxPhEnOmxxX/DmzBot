// The agents from outside changed by asking (2026-12-14-28, F6): the list, who is responsible and revoking, by the same
// functions as the screen's routes, with the server's permission. Registering takes a key, which never passes through the
// conversation, so it is done on the screen.
import { z } from "zod";

import { scopedPerson } from "../admin-activity.ts";
import type { SettingEntry, WritableSpec } from "./registry.ts";

export interface ExternalAgentSettingsDeps {
  list(): ReadonlyArray<{ id: string; name: string; botId: string; botName: string; responsible: { key: string; name: string } | null; stopped?: boolean; origin: string }>;
  /** Who may be responsible for this bot's agents. */
  people(botId: string): ReadonlyArray<{ key: string; name: string }>;
  assign(actor: string, id: string, person: string): void;
  revoke(actor: string, id: string): void;
}

const agent = z.string().regex(/^[\w-]{1,160}$/);
type Change = { agent: string; responsible: string };
const unknown = (id: string) => `There is no agent from outside with the id ${id}. Use get on agents.external for the ids.`;

export function externalAgentEntries(deps: ExternalAgentSettingsDeps, writable: (spec: WritableSpec) => SettingEntry): SettingEntry[] {
  const actor = () => scopedPerson() ?? "system";
  const find = (id: string) => deps.list().find((one) => one.id === id);
  const said = () => deps.list().map((one) => `${one.name} (${one.id}) on ${one.botName}, responsible: ${one.responsible?.name ?? "none"}${one.stopped ? ", stopped" : ""}${one.origin === "file" ? ", from the operator's file" : ""}`).join("; ") || "none registered";
  /** By the person's key, or by their name when only one person of the bot has it. */
  const person = (botId: string, named: string) => {
    const people = deps.people(botId);
    const found = people.filter((one) => one.key === named || one.name.toLowerCase() === named.trim().toLowerCase());
    return found.length === 1 ? found[0]! : { refusal: `${named} can't be responsible for it: name one active person with access to that bot (${people.map((one) => one.name).join(", ") || "there is none"}).` };
  };

  return [
    writable({
      id: "agents.external", label: "Agents from outside", where: "external-agents",
      help: "Programs this server did not start that hand work to a bot's team with a key, and who is responsible for each. A new one is added on the screen, which takes its key. Not for connecting installations.",
      synonyms: ["external agent", "external runtime", "outside agent", "gateway", "bridge", "responsible"],
      value: z.object({ agent, responsible: z.string().min(1).max(200) }).strict(), allowed: '{"agent": id, "responsible": person\'s name}',
      current: (value: Change) => {
        const before = find(value.agent)?.responsible;
        return before ? { agent: value.agent, responsible: before.key } : undefined;
      },
      read: said,
      undoTag: (before) => find((before as Change).agent)?.responsible?.key ?? "",
      describe: (value: Change) => {
        const one = find(value.agent);
        if (!one) return { refusal: unknown(value.agent) };
        const next = person(one.botId, value.responsible);
        return "refusal" in next ? next : { change: `${next.name} is now responsible for ${one.name}` };
      },
      write: async (value: Change) => {
        const one = find(value.agent);
        if (!one) return unknown(value.agent);
        const next = person(one.botId, value.responsible);
        if ("refusal" in next) return next.refusal;
        deps.assign(actor(), one.id, next.key);
        return null;
      },
      widens: () => true,
    }),
    writable({
      id: "agents.external.revoke", label: "Revoke an agent from outside", where: "external-agents",
      help: "Removes an agent registered on the screen: it stops at once and its key stops being accepted. It can't be undone. The operator's file is changed by the operator.",
      synonyms: ["revoke agent", "remove external agent", "disconnect gateway"],
      value: z.object({ agent }).strict(), allowed: '{"agent": id}',
      current: () => undefined,
      read: said,
      describe: (value: { agent: string }) => {
        const one = find(value.agent);
        if (!one) return { refusal: unknown(value.agent) };
        return one.origin === "file" ? { refusal: "This agent is registered in the operator's file; remove it there." } : { change: `Revoke the agent from outside ${one.name}` };
      },
      write: async (value: { agent: string }) => {
        if (!find(value.agent)) return unknown(value.agent);
        deps.revoke(actor(), value.agent);
        return null;
      },
    }),
  ];
}
