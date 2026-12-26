// Server mode's side of personal connections (2026-12-17-21): this installation as the "team" the connections host works
// for, and its answers about people and bots, read from identity.db and the bots at each call.
import { atLeast, type BotAccessLevel } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { appResource } from "../../shared/resource-grants.ts";
import { accessOf, type AccessBot, type Viewer } from "../bot-visibility.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import { personKey } from "../person-key.ts";
import { isTestBuild } from "../bot-box/test-box-hook.ts";
import { testPersonalConnections } from "../personal-connections-test-hook.ts";
import { installationId, personalConnectionsAvailable, personalConnectionsChecking } from "../personal-connections.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { PersonAppsAccess } from "../team-connections.ts";
import type { ServerConnectionRules, TeamConnectionsHost } from "./team-connections-host.ts";

type Bot = AccessBot & { id: string; name: string; hidden?: boolean; cwd?: string; unitId?: string };

export interface ServerConnectionsDeps {
  dataDir: string;
  people: Pick<PeopleDirectory, "byKey" | "isActive" | "permissionsOf">;
  bots(): readonly Bot[];
  /** What this viewer may do with a bot, as their own session would (host/visibility-host.ts). */
  level(viewer: Viewer, botId: string): BotAccessLevel;
  grants: Pick<ResourceGrants, "granted">;
}

/** Local mode (null): no team, as before. */
export function serverConnections(deps: ServerConnectionsDeps | null): { team: { id: string; name: string } | null; server?: ServerConnectionRules } {
  if (!deps) return { team: null };
  const test = testPersonalConnections(process.env, { test: isTestBuild() });
  if (test === "company") return { team: null };
  const bot = (id: string) => deps.bots().find((one) => one.id === id);
  const manages = (person: string, permission: "connectors.manage" | "bots.manage") => deps.people.permissionsOf(person)?.has(permission) === true;
  const canChat = (person: string, botId: string): boolean => {
    const known = deps.people.byKey(person);
    if (known?.state !== "active") return false;
    return atLeast(deps.level({ kind: "member", email: known.email, person, ...(manages(person, "bots.manage") ? { manages: true as const } : {}) }, botId), "chat");
  };
  /** Someone else reads what a turn saves in the bot's own folder: its owner, or whoever else may use the bot. */
  const othersRead = (one: Bot, person: string): boolean => {
    if (botOwner(one) !== person) return true;
    const access = accessOf(one);
    return access.everyone !== "none" || Object.keys(access.people).some((entry) => entry !== person);
  };
  return {
    team: { id: installationId(deps.dataDir), name: "this server" },
    server: {
      available: () => test === "fake-box" || personalConnectionsAvailable(),
      checking: () => test !== "fake-box" && personalConnectionsChecking(),
      manages: (person) => manages(person, "connectors.manage"),
      active: (person) => deps.people.isActive(person),
      granted: (botId, app) => deps.grants.granted(botId, appResource(app)),
      mayConnect: (person) => deps.people.permissionsOf(person)?.has("connections.own") === true,
      canChat,
      botOwner: (botId) => { const one = bot(botId); return one ? botOwner(one) : null; },
      bots: (person) => deps.bots().filter((one) => !one.hidden && canChat(person, one.id))
        .map((one) => ({ id: one.id, name: one.name, sharedFolder: Boolean(one.cwd) && othersRead(one, person) })),
    },
  };
}

/** Whether a bot is the person's own and no one else may use it: not another person, everyone, a group or a room. It
 * reads the bot's real access, never its name or whether it has a folder. A bot that is shared later is no longer hers. */
export const botUsedOnlyBy = (deps: { bots(): readonly Bot[]; inRoom(botId: string): boolean }) => (person: string, botId: string): boolean => {
  const one = deps.bots().find((candidate) => candidate.id === botId);
  if (!one || botOwner(one) !== person || deps.inRoom(botId)) return false;
  if (!one.defaultBot && one.unitId) return false;
  const access = accessOf(one);
  return access.everyone === "none" && Object.keys(access.people).every((entry) => entry === person);
};

/** Whose own connections a bot's page calls apps with: the viewer's, never the bot's creator's, and only where the viewer
 * let them serve that bot. Null when the caller is no person. */
export const pageViewer = (host: Pick<TeamConnectionsHost, "serves">) => (auth: RequestAuth, botId: string): string | null => {
  const person = auth.kind === "session" ? personKey(auth.session) : null;
  return person && host.serves(person, botId) ? person : null;
};

/** The calendar read to say whether a person is busy (host/representative.ts). Security: in server mode never a person's
 * own, since it is someone else's question that asks. */
export const representativeCalendar = (host: Pick<TeamConnectionsHost, "rules" | "personApps"> & { people: { appsAccess(person: string): PersonAppsAccess | null } }) =>
  (person: string): PersonAppsAccess | null => (!host.rules && host.personApps().includes("googlecalendar") ? host.people.appsAccess(person) : null);
