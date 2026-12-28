// What who manages a bot closed on it, kept beside the limit itself (`managerLimits`), so that its owner may close more and
// come back to it. Security invariant: whoever does not manage the bot never goes past it (2026-12-28-04).
import { grantScopedApps } from "../shared/connector-scopes.ts";
import { neverWiderThan, type ProfileOff } from "./never-wider.ts";
import type { BotRecord } from "./store.ts";
import type { OwnersLimit } from "./stored-limits.ts";

type Limits = Partial<BotRecord>;
/** Each limit but a profile and its exceptions, which are one limit in two fields. */
const ALONE = ["composio", "connectorTools", "connectorScopes", "mcpServers", "toolsOff", "browser", "helperModel", "memoryEnabled", "memoryUpkeep", "memoryLearnAboutMe", "voiceNotes"] as const satisfies readonly OwnersLimit[];
type Alone = (typeof ALONE)[number];

/** The same limit in the same words: lists in one order, and of an app only what it gives now. */
function said(field: Alone, value: unknown): string {
  let read = value;
  if (field === "connectorScopes" && value) {
    const { apps, accounts = {} } = value as NonNullable<BotRecord["connectorScopes"]>;
    read = Object.entries(apps).filter(([app]) => accounts[app]?.length !== 0).map(([app, level]) => [app, level, accounts[app] ? [...accounts[app]].sort() : null]).map((one) => JSON.stringify(one));
  }
  const ordered = (one: unknown): unknown => Array.isArray(one) ? one.map(ordered).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
    : one && typeof one === "object" ? Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inner]) => ({ [key]: ordered(inner) })) : one;
  return JSON.stringify(ordered(read)) ?? "";
}

function within(field: Alone, bot: Limits, limit: Limits): boolean {
  const held = neverWiderThan({ [field]: bot[field] }, { [field]: limit[field] });
  return !Object.hasOwn(held, field) || said(field, held[field]) === said(field, bot[field]);
}
const closes = (field: Alone, limit: Limits): boolean => Object.hasOwn(neverWiderThan({}, { [field]: limit[field] }), field);
const kept = (field: Alone, value: unknown): unknown => {
  if (field !== "connectorScopes" || !value) return structuredClone(value);
  // What an app had when it was switched off is the bot's to remember.
  const { off: _off, ...scopes } = value as NonNullable<BotRecord["connectorScopes"]>;
  return structuredClone(scopes);
};

const offBy = (bot: Limits, profileOff: ProfileOff) => profileOff(bot).filter((one) => !bot.toolsOn?.includes(one));
const profileWithin = (bot: Limits, limit: Limits, profileOff: ProfileOff) => { const off = offBy(bot, profileOff); return offBy(limit, profileOff).every((one) => off.includes(one)); };
const profileOf = ({ capabilityProfile, toolsOn }: Limits): Limits => (capabilityProfile ? { capabilityProfile, toolsOn: [...(toolsOn ?? [])] } : {});
const orNone = (floor: Limits): BotRecord["managerLimits"] => (Object.keys(floor).length ? floor as BotRecord["managerLimits"] : undefined);

/** The floor `limits` puts under a bot that starts with them. */
export function floorOf(limits: Limits): BotRecord["managerLimits"] {
  return orNone({ ...Object.fromEntries(ALONE.filter((field) => closes(field, limits)).map((field) => [field, kept(field, limits[field])])), ...profileOf(limits) });
}

/** The floor once who manages the bot took it from `before` to `after`: what they close is put there, and what they open past
 * it moves it back. `puts` is false for an owner who manages too: what they close on their own bot stays theirs to open. */
export function floorAfter(before: BotRecord, after: BotRecord, profileOff: ProfileOff, puts: boolean): BotRecord["managerLimits"] {
  const floor: Limits = { ...before.managerLimits };
  for (const field of ALONE) {
    if (said(field, before[field]) === said(field, after[field])) continue;
    if (!within(field, before, after)) {
      if (puts) Object.assign(floor, { [field]: kept(field, after[field]) });
      else if (floor[field] !== undefined && !within(field, after, floor)) Object.assign(floor, { [field]: kept(field, after[field]) });
    } else if (floor[field] !== undefined && !within(field, after, floor)) {
      if (closes(field, after)) Object.assign(floor, { [field]: kept(field, after[field]) }); else delete floor[field];
    }
  }
  const closed = !profileWithin(before, after, profileOff), past = !profileWithin(after, floor, profileOff);
  const moved = floor.capabilityProfile !== undefined && (past || floor.capabilityProfile !== after.capabilityProfile);
  if ((closed && puts) || moved) {
    delete floor.capabilityProfile;
    delete floor.toolsOn;
    Object.assign(floor, profileOf(after));
  }
  return orNone(floor);
}

/** The bot with the change, as it is saved: an app switched on by its level is given its tools whole. */
function changed(bot: BotRecord, patch: Limits): BotRecord {
  const after: BotRecord = { ...bot, ...patch };
  if (patch.connectorScopes) grantScopedApps(after);
  return after;
}
/** What the person changed, when it is an app's level that gave back its tools. */
const askedBy = (patch: Limits, field: Alone): string => (Object.hasOwn(patch, field) || field !== "connectorTools" ? field : "connectorScopes");

/** What a bot reaches through the company's connections. */
export const CONNECTION_LIMITS = ["composio", "connectorTools", "connectorScopes", "mcpServers"] as const satisfies readonly Alone[];
/** The field of `patch` that turns on or widens an app or an MCP server of the bot; null when none does. */
export function widensConnections(bot: BotRecord, patch: Limits): string | null {
  const after = changed(bot, patch), field = CONNECTION_LIMITS.find((one) => !within(one, after, bot));
  return field ? askedBy(patch, field) : null;
}

/** The field of `patch` that takes the bot past its floor, for who does not manage it; null when none does. What the bot
 * already has past it (an app given to it since) is not theirs to lose by saving something else. */
export function pastFloor(bot: BotRecord, patch: Limits, profileOff: ProfileOff): string | null {
  const floor = bot.managerLimits;
  if (!floor) return null;
  const after = changed(bot, patch);
  const past = ALONE.find((field) => floor[field] !== undefined && !within(field, after, floor) && !within(field, after, bot));
  if (past) return askedBy(patch, past);
  return floor.capabilityProfile && !profileWithin(after, floor, profileOff) && !profileWithin(after, bot, profileOff) ? "toolsOn" : null;
}

/** `floor` for a file, whose reader has no profiles of this installation: what the profile turns off is said by itself. */
export function floorWithoutProfile(floor: NonNullable<BotRecord["managerLimits"]>, effective: (bot: BotRecord) => BotRecord): Limits {
  const { toolsOn: _toolsOn, capabilityProfile: _profile, ...said } = effective(floor as BotRecord);
  return structuredClone(said);
}
