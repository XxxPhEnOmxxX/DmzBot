// How each person reaches their bots, as items of their node (2026-12-27-90, S-Q16): the web, which everyone has, and the
// messenger channels. Security invariants: a person's channels are told to them alone, but for the ones linked on a channel
// of the company, which who manages it reads in its contacts already; someone's own channel is told to nobody else; and no
// phone, name or id of a messenger comes in here.
import type { PersonState } from "../../shared/identity/types.ts";
import { nodeId, STUDIO_ROOT, studioItemId, type StudioAction, type StudioItem } from "../../shared/studio.ts";
import type { MessengerPeople, MyMessengers } from "../identity/messenger-people.ts";
import type { Messengers } from "../identity/messengers.ts";
import { may } from "../request-auth.ts";
import { PERSON_STATE, type PeopleDeps } from "./people.ts";
import { action, type StudioViewer } from "./structure.ts";

export const PERSON_CHANNEL = "person-channel";
/** The key and the name of the web's item, which the screen puts in words. */
const WEB = "web";

export interface PersonChannelsDeps extends PeopleDeps {
  messengers: Pick<Messengers, "channels" | "mayManage">;
  accounts: Pick<MessengerPeople, "of" | "linkedOn">;
}

export interface PersonChannels {
  items: StudioItem[];
  /** What may be done with the channels of the people, on the node that says it. */
  actions: Map<string, StudioAction[]>;
}

const webState = (state: PersonState): string => PERSON_STATE[state] ?? "active";

function ownState({ id, linked, again, asked }: MyMessengers["channels"][number], codes: MyMessengers["codes"]): string {
  if (linked) return again ? "again" : "linked";
  if (codes.some((code) => code.channel === id && code.from !== null)) return "waiting";
  return asked ? "asked" : "open";
}

export function readPersonChannels({ person, auth }: Pick<StudioViewer, "person" | "auth">, { messengers, accounts, everyone }: PersonChannelsDeps, present: ReadonlySet<string>): PersonChannels {
  const out: PersonChannels = { items: [], actions: new Map() }, own = nodeId("person", person);
  const people = everyone().map((one) => ({ ...one, node: nodeId("person", one.key) })).filter(({ node }) => present.has(node));
  const nodeOf = new Map(people.map(({ id, node }) => [id, node])), me = people.find(({ node }) => node === own)?.id;
  if (me === undefined) return out;

  const told = new Set<string>();
  const add = (holder: string, key: string, name: string, state: string, can: StudioAction[]) => {
    const id = studioItemId(holder, PERSON_CHANNEL, key);
    if (told.has(id)) return;
    told.add(id);
    out.items.push({ id, holder, family: PERSON_CHANNEL, name, state, meaning: "assigned", origin: { kind: "own" }, can });
  };

  const everyWeb = may(auth, "people.manage");
  for (const { node, state } of people) if (everyWeb || node === own) add(node, WEB, WEB, webState(state), []);

  // Their own first: of a channel they also manage, they are told as its person.
  const mine = accounts.of(me);
  for (const channel of mine.channels) {
    const state = ownState(channel, mine.codes);
    // For the screen, as below: no operation has this name.
    add(own, channel.id, channel.name, state, channel.linked ? [action("unlink_from_channel", messengers.mayManage(me, channel.id), "connectors.manage")] : []);
  }

  const managed = messengers.channels().filter((channel) => channel.owner === null && messengers.mayManage(me, channel.id));
  for (const { id, name } of managed) {
    for (const who of accounts.linkedOn(id)) {
      const node = nodeOf.get(who);
      if (node !== undefined) add(node, id, name, "linked", [action("unlink_from_channel", true, "connectors.manage")]);
    }
  }
  // Once, on the company: it is the same for every person, and on each it would weigh on the reading.
  out.actions.set(STUDIO_ROOT, [action("invite_to_channel", may(auth, "connectors.manage"), "connectors.manage")]);
  return out;
}
