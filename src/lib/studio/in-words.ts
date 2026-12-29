// What the server names by a code, in the words of this screen (2026-12-27-90): said once, where the reading arrives, so the
// map, the list and the search all call it the same.
import type { StudioItem, StudioView } from "../../../shared/studio";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

/** The family of a person's channels, whose item for the web has this for a key and a name. */
export const PERSON_CHANNEL = "person-channel";
const WEB = "web";
/** The family of how a bot takes part in a group of a messenger, whose item has the way's code for a name. */
export const GROUP_MODE = "group-mode";
const MODES: ReadonlyMap<string, LocaleKey> = new Map([["called", "studio.groupMode.called"], ["follows", "studio.groupMode.follows"], ["acts", "studio.groupMode.acts"]]);

export function inWords(view: StudioView): StudioView {
  const word = ({ id, family, name }: StudioItem): LocaleKey | undefined =>
    (family === PERSON_CHANNEL && id.endsWith(`/${PERSON_CHANNEL}/${WEB}`) ? "studio.channel.web" : family === GROUP_MODE ? MODES.get(name) : undefined);
  const people = view.nodes.some(({ kind }) => kind === "people"), items = view.items.some((item) => word(item) !== undefined);
  if (!people && !items) return view;
  return { ...view,
    ...(people && { nodes: view.nodes.map((node) => (node.kind === "people" ? { ...node, name: t("studio.otherPeople") } : node)) }),
    ...(items && { items: view.items.map((item) => { const key = word(item); return key ? { ...item, name: t(key) } : item; }) }),
  };
}
