// What the map's reading and whoever is signed in give a person's open node (2026-12-27-90): their role and groups, their
// channel items, and which parts the reader is shown. The routes behind each part decide again.
import { askPerson } from "@/identity/asked-person";
import { useViewerEmail } from "@/lib/default-bot";
import { useAdvancedMode } from "@/lib/interface-mode";
import { PERSON_CHANNEL } from "@/lib/studio/in-words";
import { useActiveLocale } from "@/lib/use-active-locale";
import { useServerGrants } from "@/lib/use-permission";
import { useStoreDispatch } from "@/state/store-select";
import { nodeId, parseNodeId, type StudioView } from "../../../../shared/studio";
import { LinkMine } from "../channels/LinkMine";
import { personNote } from "../person-words";
import { PersonOpen } from "./PersonOpen";

export function PersonNodeOpen({ node, view }: { node: string; view: StudioView }) {
  useActiveLocale();
  const advanced = useAdvancedMode(), me = useViewerEmail(), people = useServerGrants("people.manage"), dispatch = useStoreDispatch();
  const found = view.nodes.find(({ id }) => id === node), key = parseNodeId(node)?.id;
  if (!found) return null;

  const self = me !== undefined && node === nodeId("person", me);
  // An invitation to a channel is for an account in use.
  const invite = found.state !== "invited" && found.state !== "inactive"
    && view.nodes.some(({ id, can }) => id === view.root && can.some(({ op, allowed }) => op === "invite_to_channel" && allowed));
  const places = view.places.filter((place) => place.node === node)
    .map(({ parent, role }) => [personNote(undefined, role), view.nodes.find(({ id }) => id === parent)?.name].filter(Boolean).join(" · "));
  const note = [...new Set([personNote(found.state, undefined), ...places])].filter(Boolean).join("; ");
  const openPeople = () => {
    askPerson(key!);
    dispatch({ type: "toggleAppSettings", open: true, section: "people" });
  };
  return <PersonOpen note={note} items={view.items.filter((one) => one.holder === node && one.family === PERSON_CHANNEL)} self={self} advanced={advanced}
    invite={invite} people={people} person={key} mine={self ? (onLinked) => <LinkMine embedded pendingOnly onLinked={onLinked} /> : undefined} onOpenPeople={openPeople} />;
}
