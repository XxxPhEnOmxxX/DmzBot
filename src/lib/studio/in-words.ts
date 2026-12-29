// What the server names by a code, in the words of this screen (2026-12-27-90): said once, where the reading arrives, so the
// map, the list and the search all call it the same.
import type { StudioView } from "../../../shared/studio";
import { t } from "@/lib/i18n";

/** The family of a person's channels, whose item for the web has this for a key and a name. */
export const PERSON_CHANNEL = "person-channel";
const WEB = "web";

export function inWords(view: StudioView): StudioView {
  const web = (id: string, family: string) => family === PERSON_CHANNEL && id.endsWith(`/${PERSON_CHANNEL}/${WEB}`);
  const people = view.nodes.some(({ kind }) => kind === "people"), channels = view.items.some(({ id, family }) => web(id, family));
  if (!people && !channels) return view;
  return { ...view,
    ...(people && { nodes: view.nodes.map((node) => (node.kind === "people" ? { ...node, name: t("studio.otherPeople") } : node)) }),
    ...(channels && { items: view.items.map((item) => (web(item.id, item.family) ? { ...item, name: t("studio.channel.web") } : item)) }),
  };
}
