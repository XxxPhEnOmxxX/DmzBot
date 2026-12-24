import type { CatalogEntry } from "../../shared/event-channel.ts";
import { channelCatalog } from "./catalog.ts";

const HOW = `A channel is a flow: nodes joined by links. It goes from a source to wake or state.
Build: change with edits, then test with example bodies in events, then turn_on. Without channel_id, change makes a channel; with it, send the revision from read.
Edits: {"add":{"id":"in","type":"source",...options}} | {"set":"in","options":{...}} (whole options; null removes one) | {"remove":"in"} | {"link":["rules.done","close"]} (from a node, or its port, to a node; linking again moves it) | {"unlink":[from,to]} | {"channel":{"name","perDay","log"}} | {"slot":"team","to":{"bots":["<id>"]} or {"team":"<department name>"} or null}. Any node may take a "name", up to 60 letters.
No example? Make a source with one field and a wake, then turn_on mode collect: a person agrees and copies the address into the system. sample shows the fields that came, never values; once on, those of ignored events.
turn_on mode: watch decides and logs but wakes nobody; on wakes. delete mode: channel removes it all; history only what it kept and its conversations.
First ask the person how long to wait for more events and how long idle closes a subject. Suggest: people's messages, 4 s and 24 h; status changes or polling, no wait and 168 h.
A person confirms turning on, and deleting a connected channel. Once it has been on or watching, also a new destination, personal or third-party text in the notice, less protection, more a bot may return, questions withdrawn sooner. The rest applies at once.
Details of a type: guide, its name as topic.`;

/** A duration is written as milliseconds: how a page asks for it is not the bot's concern. */
const typeOf = (control: string): string => (control === "duration" ? "number" : control);
const formOf = ({ form }: CatalogEntry): string => form.map(({ name, control, choices, list, optional }) => `${name}${optional ? "?" : ""}: ${choices ? choices.join("|") : list ? `${control === "named-entries" ? "by name, " : ""}one of ${list}` : typeOf(control)}`).join(", ");

const TRY_INSIDE = '\nTo try one, put {"inside":"<its name in internal>","fields":{}} in events, after an event of the subject from outside.';

/** From the catalog alone, so a new type is told of without a change here. No topic, or an unknown one: a line for each. */
export function channelGuide(topic?: string): string {
  const lists = Object.entries(channelCatalog().lists);
  const found = lists.flatMap(([list, entries]) => entries.filter(({ name }) => name === topic).map((entry) => `${list} ${entry.name}: ${entry.guide.line} ${entry.guide.detail}${entry.form.length ? `\nOptions: ${formOf(entry)}` : ""}${list === "signals" ? TRY_INSIDE : ""}`));
  if (found.length) return found.join("\n\n");
  return `${HOW}\n${lists.map(([list, entries]) => `${list}: ${entries.map(({ name, guide }) => `${name} (${guide.line})`).join(" ")}`).join("\n")}`;
}
