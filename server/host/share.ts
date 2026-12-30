// Templates' wiring: the share host, its HTTP routes and the share tool's internal route, from index.ts's records.
import type { Restoring } from "../team-backup-connections.ts";
import { userInfo } from "node:os";

import { botAvatarUrlFromStoredPath } from "../../shared/bot-avatar.ts";
import type { TemplateCard } from "../../shared/share-card.ts";
import type { WireBot, WireGroup } from "../../shared/wire.ts";
import { readAttachment } from "../attachments.ts";
import { teamCreator } from "../new-bot-sharing.ts";
import type { PackageImportDeps } from "../package-import.ts";
import type { PagesAccess } from "../pages/access.ts";
import type { RoutineCarry } from "../bot-visibility.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { Routine } from "../routines.ts";
import { createShareRoutes, createShareToolRoute, type ShareRouteDeps } from "../routes/share.ts";
import { createShareHost, type ShareHostDeps } from "../share.ts";
import { createCommunityPublisher } from "../share-publish.ts";
import type { BotRecord, GroupRecord } from "../store.ts";
import { createShareGithubAccess, type ShareGithubAccessDeps } from "./share-github-access.ts";

export interface ShareWiringDeps extends Pick<ShareHostDeps, "dataDir" | "groups" | "group" | "botFolder" | "collectTeamSkills" | "skillFiles"> {
  bots(): readonly BotRecord[];
  /** A bot with what its capability profile turns off too. */
  effective(bot: BotRecord): BotRecord;
  routines(): readonly Routine[];
  access(): PagesAccess | null;
  selfHosted: boolean;
  localFolders: boolean;
  visibleBot?(auth: RequestAuth): (botId: string) => boolean;
  visibleRoutine?(auth: RequestAuth): (routine: Routine) => RoutineCarry;
  /** The page's rule for routines (`visibleRoutine`), for the person who asked a turn. */
  routinesShownTo(person: string): (routine: Routine) => RoutineCarry;
  patchMessage(threadId: string, messageId: string, patch: { text: string; template: TemplateCard }): void;
  importDeps(): Promise<PackageImportDeps>;
  /** Whoever adds a package, to connect what they agreed to. */
  restoring(auth: RequestAuth): Pick<Restoring, "who" | "profileOff" | "held" | "floor">;
  publicBot(bot: BotRecord): WireBot;
  publicGroup(group: GroupRecord): WireGroup;
  broadcast(payload: Record<string, unknown>): void;
  /** A request's person in server mode. */
  /** Where an imported team template lands for who may change the structure. */
  templateGroup?: ShareRouteDeps["templateGroup"];
  personOf(auth: RequestAuth): string | null;
  who(auth: RequestAuth): string | undefined;
  github: ShareGithubAccessDeps;
}

/** A bot's own picture as a data: URL; none for a mascot. */
function botPicture(bot: BotRecord): string | undefined {
  if (!bot.avatarUrl || bot.avatarCrop === "mascot") return undefined;
  const name = bot.avatarUrl.split("/").pop() ?? "";
  if (botAvatarUrlFromStoredPath(name) !== bot.avatarUrl) return undefined;
  const stored = readAttachment(name);
  return stored ? `data:${stored.mime};base64,${stored.bytes.toString("base64")}` : undefined;
}

/** This computer's user name; none where the system has no entry for the process's user. */
function systemUserName(): string | undefined {
  try {
    return userInfo().username;
  } catch {
    return undefined;
  }
}

export function createShareWiring(deps: ShareWiringDeps) {
  const profileName = () => deps.github.cfg().profile?.name?.trim() || undefined;
  const host = createShareHost({
    effective: deps.effective,
    dataDir: deps.dataDir, bots: deps.bots, groups: deps.groups, routines: deps.routines, group: deps.group, botFolder: deps.botFolder,
    collectTeamSkills: deps.collectTeamSkills, skillFiles: deps.skillFiles, picture: botPicture,
    publisher: createCommunityPublisher({ access: deps.access, selfHosted: deps.selfHosted }),
    personNames: () => [systemUserName(), profileName()], suggestedCredit: profileName,
    patch: (threadId, messageId, text, template) => deps.patchMessage(threadId, messageId, { text, template }),
  });
  const view = { publicBot: deps.publicBot, publicGroup: deps.publicGroup, broadcast: deps.broadcast };
  const github = createShareGithubAccess(deps.github);
  const carried = (auth: RequestAuth, as: "whole" | "left-out") => { const carry = deps.visibleRoutine?.(auth); return carry ? deps.routines().filter((routine) => carry(routine) === as) : as === "whole" ? deps.routines() : []; };
  const askedFor = (person: string | undefined, as: "whole" | "left-out") => (person ? deps.routines().filter((routine) => deps.routinesShownTo(person)(routine) === as) : []);
  const routes = createShareRoutes({
    host, localFolders: deps.localFolders, ...view, github, personOf: deps.personOf, who: deps.who, templateGroup: deps.templateGroup,
    bots: (auth) => { const shown = deps.visibleBot?.(auth); return shown ? deps.bots().filter((bot) => shown(bot.id)) : deps.bots(); },
    routines: (auth) => carried(auth, "whole"), leftOut: (auth) => carried(auth, "left-out"),
    importDeps: async (auth) => ({ ...await deps.importDeps(), ...(auth ? { ...teamCreator(auth), connect: deps.restoring(auth) } : {}) }),
  });
  const tool = createShareToolRoute({ host, localFolders: deps.localFolders, ...view, github, bots: deps.bots, importDeps: () => deps.importDeps(),
    // Security: the tool takes what the page would for whoever asked the turn; with nobody behind it, no routine.
    routines: (person) => askedFor(person, "whole"), leftOut: (person) => askedFor(person, "left-out") });
  return { host, routes, tool };
}
