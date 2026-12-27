// What the Studio's reading (server/studio/view.ts) takes from this server: the functions its other screens ask.
import { createResourceRelease, type ResourceReleaseDeps } from "../resource-release.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import type { Org } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import { onConfigSaved } from "../config.ts";
import { memoryOverview } from "../memory-store.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { shownSkills, type BotSkillsRouteDeps } from "../routes/bot-skills.ts";
import type { RouteHandler } from "../routes/pass.ts";
import { createStudioRoutes } from "../routes/studio.ts";
import type { Store } from "../store.ts";
import type { StudioDeps } from "../studio/view.ts";
import type { AutomationsDeps } from "../studio/automations.ts";
import type { TeamComputers } from "../team-computers.ts";
import { unitLine } from "../unit-grants.ts";
import type { createAgentLinkViewHost } from "./agent-link-view.ts";
import type { EventChannelHost } from "./event-channel-host.ts";
import { studioChanged } from "../studio/live.ts";

/** Of the settings, what the reading shows: the servers, the switch of the skills library and the company's name. */
const OF_CONFIG = ["mcpServers", "features", "computerName"] as const;

export interface StudioHostDeps extends Pick<StudioDeps, "company" | "org" | "holds">, Pick<BotSkillsRouteDeps, "cfg" | "listBotSkills"> {
  store: Pick<Store, "bot" | "bots">;
  identity: { org: Pick<Org, "read">; people: Pick<PeopleDirectory, "byKey"> };
  visible(auth: RequestAuth): VisibleSet;
  resources: ResourceReleaseDeps & { grants: Pick<ResourceGrants, "list" | "granted">; appReleased(botId: string, slug: string): boolean };
  computers: Pick<TeamComputers, "forBot">;
  links: Pick<ReturnType<typeof createAgentLinkViewHost>, "views" | "ends" | "personalOwner">;
  channels: Pick<EventChannelHost, "channels" | "views">;
  automations: Pick<AutomationsDeps, "routines" | "webhooks" | "appTriggers">;
}

export function createStudioHost({ store, identity, visible, resources, computers, links, channels, automations, cfg, listBotSkills, company, org, holds }: StudioHostDeps): RouteHandler {
  const release = createResourceRelease(resources);
  onConfigSaved((before, after) => {
    if (OF_CONFIG.some((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))) studioChanged();
  });
  const person = (auth: RequestAuth) => (auth.kind === "session" ? personKey(auth.session) : null);
  const studio: StudioDeps = {
    company, org, holds,
    person: (key) => identity.people.byKey(key),
    bots: () => store.bots,
    apps: release.companyApps,
    items: {
      servers: release.servers, grants: resources.grants, appReleased: resources.appReleased,
      lineOf: (botId) => unitLine(identity.org.read().units, store.bot(botId)?.unitId),
      units: () => [...identity.org.read().units].flatMap(([id, unit]) => (unit.archived ? [] : [{ id, name: unit.name }])),
      skills: (bot, auth) => shownSkills({ cfg, listBotSkills, person }, bot, auth, bot.threadId),
      memory: memoryOverview,
      computer: (bot) => computers.forBot(bot),
    },
    automations: ({ auth }) => ({
      ...automations,
      channels: () => channels.channels.list().filter((channel) => channels.views.sees(auth, channel)).map((channel) => channels.views.view(auth, channel)),
      hasBot: (id) => Boolean(store.bot(id)),
    }),
    links: async (auth) => ({ links: (await links.views(auth))?.links ?? [], ends: links.ends, personalOwner: links.personalOwner }),
  };
  return createStudioRoutes({ studio, viewer: (auth) => ({ person: personKey(auth.session), auth, visible: visible(auth) }) });
}
