// The card of a change to a bot, as each person may read it (2026-12-27-87): whoever edits every bot it touches reads it
// whole; anybody else reads its title, its reason and which fields changed. Cut on the way out, never in what is stored,
// so it holds for old conversations too. Pure.
import { CONFIG_ONLY_FIELDS, type BotAccessLevel } from "../packages/phone-protocol/src/bot-access.ts";
import type { ProfileRequestCardData } from "../packages/phone-protocol/src/profile-request.ts";
import type { TeamSetupOperation, TeamSetupRequest } from "../packages/phone-protocol/src/team-setup.ts";
import type { OptionCardData } from "../shared/wire.ts";

export type LevelOf = (botId: string) => BotAccessLevel;
type SetupCard = Pick<OptionCardData, "subtitle"> & { profileRequest?: ProfileRequestCardData; teamSetupRequest?: TeamSetupRequest };

const WITHHELD: ReadonlySet<string> = new Set(CONFIG_ONLY_FIELDS);
const NAMES: Record<string, string> = { soul: "standing instructions", cwd: "working folder", mcpServers: "MCP servers", modelSelection: "model", speakReplies: "spoken replies", browserProfile: "browser profile" };
const named = (fields: object) => Object.keys(fields).map((field) => NAMES[field] ?? field).join(", ");
const secret = (fields: object) => Object.keys(fields).some((field) => WITHHELD.has(field));
/** Each field stays named, so a screen can say what changed; what it held does not. */
const emptied = <T extends object>(fields: T): T =>
  Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, WITHHELD.has(field) ? (Array.isArray(value) ? [] : "") : value])) as T;

/** A bot being made is not anyone's yet: whoever edits the one that asked for it reads what it is given. */
const reads = (level: LevelOf, request: TeamSetupRequest, { action, botId }: Pick<TeamSetupOperation, "action" | "botId">) =>
  level(botId) === "edit" || (action === "create" && level(request.botId) === "edit");

/** Whether the card holds something of a bot's setup that this person may not read. */
export function cardWithholds(card: Partial<SetupCard> | undefined, level: LevelOf): boolean {
  const profile = card?.profileRequest, team = card?.teamSetupRequest;
  if (profile) return (secret(profile.changes) || secret(profile.before)) && level(profile.targetBotId) !== "edit";
  if (!team) return false;
  return (team.group?.capabilityProfile !== undefined && level(team.botId) !== "edit") || team.operations.some((operation) => secret(operation.fields) && !reads(level, team, operation));
}

/** The card as this person may read it; the same object when that is whole. */
export function cardFor<T extends Partial<SetupCard>>(card: T, level: LevelOf): T {
  if (!cardWithholds(card, level)) return card;
  const profile = card.profileRequest, team = card.teamSetupRequest;
  // Undo goes with the texts: nobody reverses what they cannot read. A revision is a digest of them.
  if (profile) {
    const { undo: _undo, ...request } = profile;
    return { ...card, subtitle: `Why: ${profile.reason}\nChanges ${profile.targetName}: ${named(profile.changes)}.`,
      profileRequest: { ...request, changes: emptied(profile.changes), before: emptied(profile.before), expectedRevision: "" } };
  }
  const { undo: _undo, group, ...request } = team!;
  const names = new Map(team!.result?.bots.map(({ id, name }) => [id, name]));
  const lines = team!.operations.map(({ action, botId, fields }) => `${action === "create" ? "Create" : "Update"} @${fields.name ?? names.get(botId) ?? botId}: ${named(fields)}.`);
  const { capabilityProfile: _profile, ...shownGroup } = group ?? {};
  return { ...card, subtitle: [`Why: ${team!.reason}`, ...lines].join("\n"), teamSetupRequest: { ...request, requesterRevision: "",
    ...(group ? { group: shownGroup as TeamSetupRequest["group"] } : {}),
    operations: team!.operations.map(({ expectedRevision: _revision, ...operation }) => ({ ...operation, fields: emptied(operation.fields) })) } };
}

/** The tools whose call, and whose answer, carry what a card shows. Who may read it has the card beside the step. */
export const TELLS = /(?:^|__|[.:/])(?:propose_profile|propose_team_setup|create_bot|group_setup)$/u;

/** What is sent, with each card in it as this person may read it, and without the input or answer of any such call that
 * stands beside its tool's name. The same object when nothing changes. A live event that ends a step names no tool:
 * harness/public-reply.ts cuts that one. */
export function setupCardsFor<T>(value: T, level: LevelOf): T {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const items = value.map((item) => setupCardsFor(item as unknown, level));
    return items.some((item, at) => item !== value[at]) ? items as T : value;
  }
  const record = value as Record<string, unknown>;
  let out: Record<string, unknown> | null = null;
  const put = (key: string, next: unknown) => { if (next !== record[key]) (out ??= { ...record })[key] = next; };
  for (const [key, child] of Object.entries(record)) {
    if (!child || typeof child !== "object") continue;
    if (key !== "card") { put(key, setupCardsFor(child, level)); continue; }
    const card = child as Partial<SetupCard>, shown = cardFor(card, level);
    put(key, shown);
    // A row of the inbox repeats its card's words beside it.
    if (shown !== card && typeof record.text === "string") put("text", shown.subtitle);
  }
  if ((record.input !== undefined || record.output !== undefined) && [record.name, record.title, record.toolName].some((name) => typeof name === "string" && TELLS.test(name))) {
    const { input: _input, output: _output, ...rest } = out ?? record;
    return rest as T;
  }
  return (out ?? record) as T;
}

/** The decisions whose words are such a card's. */
const RECORDED: ReadonlySet<string> = new Set(["update_profile", "set_up_team", "create_bot"]);

/** A decision's words for this person: the card's as they may read it, or its reason alone when the card is gone. */
export function decisionWords(row: { tool?: string; summary?: string }, card: () => Partial<SetupCard> | undefined, level: LevelOf): string | undefined {
  if (!row.summary || !row.tool || !RECORDED.has(row.tool)) return row.summary;
  const found = card();
  if (found) return cardWithholds(found, level) ? cardFor(found, level).subtitle : row.summary;
  return row.summary.split("\n").filter((line) => /^(?:Whose profile|Why): /u.test(line)).join("\n");
}
