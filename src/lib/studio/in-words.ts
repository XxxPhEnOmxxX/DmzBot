// What the server names by a code, in the words of this screen (2026-12-27-90): said once, where the reading arrives, so the
// map, the list and the search all call it the same.
import { isConnectionId, type ConnectionId } from "../../../shared/connections";
import type { StudioItem, StudioView } from "../../../shared/studio";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

/** The family of a person's channels, whose item for the web has this for a key and a name. */
export const PERSON_CHANNEL = "person-channel";
const WEB = "web";
/** The family of how a bot takes part in a group of a messenger, whose item has the way's code for a name. */
export const GROUP_MODE = "group-mode";
const MODES: ReadonlyMap<string, LocaleKey> = new Map([["called", "studio.groupMode.called"], ["follows", "studio.groupMode.follows"], ["acts", "studio.groupMode.acts"]]);
/** The family of what is connected to a bot, each by its id: the words are those of the bot's own settings. */
export const CAPABILITY = "capability";
export const CONNECTION_WORDS: Readonly<Record<ConnectionId, LocaleKey>> = {
  data: "botAccess.capabilities.data", pages: "botAccess.capabilities.pages", automations: "botAccess.capabilities.automations", teamwork: "botAccess.capabilities.teamwork",
  "skill-authoring": "botAccess.capabilities.skill-authoring", setup: "botAccess.capabilities.setup", credentials: "botAccess.capabilities.credentials", images: "botAccess.capabilities.images",
  voice: "botAccess.capabilities.voice", email: "botAccess.capabilities.email", research: "botAccess.capabilities.research", files: "botAccess.capabilities.files",
  web: "botAccess.capabilities.web", subagents: "botAccess.capabilities.subagents", browser: "botAccess.browser.title", computer: "routines.computer.label",
  "dmzbot-docs": "server.studio.connection.item.dmzbot-docs", "social-posts": "server.studio.connection.item.social-posts",
};

/** A connection by its name on a screen: the server's is how a sentence says it. */
export const connectionWord = (id: ConnectionId): string => t(CONNECTION_WORDS[id]);

export function inWords(view: StudioView): StudioView {
  const word = ({ id, family, name }: StudioItem): LocaleKey | undefined =>
    (family === PERSON_CHANNEL && id.endsWith(`/${PERSON_CHANNEL}/${WEB}`) ? "studio.channel.web"
      : family === GROUP_MODE ? MODES.get(name) : family === CAPABILITY && isConnectionId(name) ? CONNECTION_WORDS[name] : undefined);
  const people = view.nodes.some(({ kind }) => kind === "people"), items = view.items.some((item) => word(item) !== undefined);
  if (!people && !items) return view;
  return { ...view,
    ...(people && { nodes: view.nodes.map((node) => (node.kind === "people" ? { ...node, name: t("studio.otherPeople") } : node)) }),
    ...(items && { items: view.items.map((item) => { const key = word(item); return key ? { ...item, name: t(key) } : item; }) }),
  };
}
