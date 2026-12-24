// The agents' internet access changed by asking (2026-12-14-28): the server's policy, a bot's own list and the
// destinations reached, over the same saving function and routes as the screen. host.ts keeps who may ask (permissions.ts
// NETWORK_SETTINGS) and refuses a change that widens in a conversation that read outside content.
import { z } from "zod";

import { readDestinationList } from "../agent-network/destination-list.ts";
import { scopedPerson } from "../admin-activity.ts";
import type { BotRecord } from "../store.ts";
import type { AgentNetworkSettings } from "../host/agent-network.ts";
import { settingsAs } from "./owner-scope.ts";
import type { SettingEntry, WritableSpec } from "./registry.ts";

export interface NetworkSettingsDeps extends AgentNetworkSettings {
  bots(): readonly BotRecord[];
  /** PATCH /api/bots/:id `networkAllow`; a refusal comes back as its text. */
  saveBotList(botId: string, list: string[]): Promise<string | null>;
}

const REACHED_SHOWN = 30;
const names = z.array(z.string().trim().min(1).max(300)).min(1).max(100);
const change = { add: names.optional(), remove: names.optional() };
const some = (value: { add?: unknown; remove?: unknown }) => Boolean(value.add || value.remove);
const lists = (value: unknown) => JSON.stringify(value);

type Change = { add?: string[]; remove?: string[] };
/** `list` is what Undo writes back: the list as it was. */
type DestinationsChange = Change | { list: string[] };
type BotChange = { botId: string } & DestinationsChange;

/** The list after a change, checked as the screen's routes check it; the text of the first entry that is no destination. */
function after(before: readonly string[], value: DestinationsChange): { list: string[] } | { refusal: string } {
  if ("list" in value) return { list: [...value.list] };
  const added = readDestinationList(value.add ?? []);
  if (!added || "invalid" in added) return { refusal: `${added && "invalid" in added ? added.invalid : "That"} is not a public internet destination. Use a name like api.example.com, *.example.com or a public address.` };
  const removed = new Set((value.remove ?? []).map((one) => one.trim().toLowerCase()));
  const list = [...new Set([...before.filter((one) => !removed.has(one)), ...added.list])];
  const checked = readDestinationList(list);
  return checked && "list" in checked ? { list } : { refusal: "The list would be longer than 1000 destinations." };
}

const said = (value: Change) => [value.add && `allow ${value.add.join(", ")}`, value.remove && `stop allowing ${value.remove.join(", ")}`].filter(Boolean).join("; ");

export function networkEntries(network: NetworkSettingsDeps, writable: (spec: WritableSpec) => SettingEntry): SettingEntry[] {
  const actor = () => scopedPerson() ?? "system";
  const save = (patch: Partial<ReturnType<AgentNetworkSettings["policy"]>>) => network.savePolicy(actor(), { ...network.policy(), ...patch });
  /** Only bots the person asking sees. */
  const seen = () => {
    const person = settingsAs.getStore()?.person;
    return person ? network.bots().filter((bot) => network.sees(person, bot.id)) : [];
  };
  const find = (botId: string) => seen().find((bot) => bot.id === botId);
  const unknown = (botId: string) => `No bot of yours has the id ${botId}. Use list_bots for the ids.`;
  const restricted = () => seen().filter((bot) => bot.networkAllow?.length).map((bot) => `${bot.name} (${bot.id}): ${bot.networkAllow!.join(", ")}`).join("; ");

  const reached: SettingEntry = {
    id: "agents.network.reached", label: "Destinations the agents reached", where: "agent-network", tier: "owner-only",
    help: "The destinations the agents reached while the access was Free, newest first, kept 90 days.",
    synonyms: ["internet", "reached", "destinations", "which sites", "network log"],
    read: () => "read with get",
    readLater: async () => {
      const page = await network.reached({ limit: REACHED_SHOWN });
      if (!page.destinations.length) return "none yet";
      const bot = (id: string) => network.bots().find((one) => one.id === id)?.name ?? id;
      const rows = page.destinations.map((row) => `${row.host}:${row.port} by ${bot(row.bot)}, ${row.count} times, last ${row.lastAt}`);
      return `${rows.join("; ")}${page.next ? `; and more, in the screen` : ""}`;
    },
  };

  return [
    writable({
      id: "agents.network.mode", label: "Agents' internet access", where: "agent-network",
      help: "Free: agents reach any public address, and each one is listed. Allowlist: only the allowed destinations. Internal networks never open.",
      synonyms: ["internet access", "internet", "free internet", "allowlist", "block internet", "network"],
      value: z.enum(["free", "allowlist"]), allowed: '"free" or "allowlist"', current: () => network.policy().mode, read: () => network.policy().mode,
      write: async (mode: "free" | "allowlist") => { save({ mode }); return null; },
      describe: (mode: "free" | "allowlist") => ({ change: mode === "free" ? "Let the agents reach any public address" : "Let the agents reach only the allowed destinations" }),
      widens: (mode: "free" | "allowlist") => mode === "free" && network.policy().mode !== "free",
    }),
    writable({
      id: "agents.network.destinations", label: "Allowed internet destinations", where: "agent-network",
      help: "The destinations every agent may reach while the access is Allowlist: a name, *.domain or a public address, with an optional port.",
      synonyms: ["internet", "destinations", "domains", "allow site", "allow domain", "allowlist", "block site"],
      value: z.object(change).strict().refine(some, "name add or remove"), allowed: '{"add"?: [destinations], "remove"?: [destinations]}',
      current: () => ({ list: [...network.policy().destinations] }), read: () => network.policy().destinations.join(", "),
      undoTag: () => lists(network.policy().destinations),
      describe: (value: Change) => {
        const next = after(network.policy().destinations, value);
        return "refusal" in next ? next : { change: `Agents' internet: ${said(value)}` };
      },
      write: async (value: DestinationsChange) => {
        const next = after(network.policy().destinations, value);
        if ("refusal" in next) return next.refusal;
        save({ destinations: next.list });
        return null;
      },
      widens: (value: Change) => Boolean(value.add),
    }),
    writable({
      id: "bots.network", label: "A bot's internet destinations", where: "agent-network",
      help: "One bot's own list, which only narrows the server's access: with it the bot reaches what both allow; emptied, the server's applies.",
      synonyms: ["internet", "bot destinations", "bot network", "restrict bot", "domains"],
      value: z.object({ botId: z.string().regex(/^[\w-]{1,120}$/), ...change }).strict().refine(some, "name add or remove"), allowed: '{"botId", "add"?: [destinations], "remove"?: [destinations]}',
      current: (value: BotChange) => ({ botId: value.botId, list: [...(find(value.botId)?.networkAllow ?? [])] }), read: restricted,
      undoTag: (before) => lists(find((before as BotChange).botId)?.networkAllow ?? []),
      describe: (value: BotChange) => {
        const bot = find(value.botId);
        if (!bot) return { refusal: unknown(value.botId) };
        const next = after(bot.networkAllow ?? [], value);
        return "refusal" in next ? next : { change: `${bot.name}'s internet: ${said(value as Change)}${next.list.length ? "" : " (no list left: the server's access applies)"}` };
      },
      write: async (value: BotChange) => {
        const bot = find(value.botId);
        if (!bot) return unknown(value.botId);
        const next = after(bot.networkAllow ?? [], value);
        return "refusal" in next ? next.refusal : network.saveBotList(bot.id, next.list);
      },
      widens: (value: BotChange) => {
        const before = find(value.botId)?.networkAllow ?? [];
        const next = after(before, value);
        return before.length > 0 && !("refusal" in next) && (next.list.length === 0 || next.list.some((one) => !before.includes(one)));
      },
    }),
    reached,
  ];
}
