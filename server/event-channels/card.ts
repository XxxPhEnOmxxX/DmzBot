// What a person reads before a channel's change happens, on a card in the chat or on the page. Phrases are translation
// keys, so both say the same in the person's language. Security: a flow's own words only fill values, never a phrase.
import { APPROVAL_CASES, type ApprovalLine, optionLabelKey } from "../../shared/event-channel.ts";
import type { Channel } from "./channels.ts";
import { type ChannelRevision, DEFAULT_PER_DAY } from "./diff.ts";
import { graphOf, optionAt } from "./registry/graph.ts";
import { DEFAULT_PER_MINUTE } from "./registry/nodes/wake.ts";
import type { ChannelRequest } from "./request-rows.ts";

export interface CardText {
  key: string;
  values?: Record<string, string | number>;
  /** Values that are translation keys themselves. */
  labels?: Record<string, string>;
}

export interface ChannelCard { title: CardText; says: CardText[]; asks: CardText[] }

type Content = Pick<ChannelRevision, "flow" | "slots" | "log">;
type Filling = ChannelRevision["slots"][string];

export interface CardNames {
  /** The bots or the team in a slot. */
  who(filling: Filling | undefined): string;
  /** Whether everyone in the workspace reads what those bots are told. */
  openToAll(filling: Filling | undefined): boolean;
}

const PREFIX = "eventChannel.card";
/** Every phrase there is, for the catalogs to be checked against. */
export const CARD_KEYS: readonly string[] = [
  ...["on", "watch", "collect", "change", "delete.channel", "delete.history"].map((name) => `${PREFIX}.title.${name}`),
  ...["wakes", "wakesBy", "tells", "limits", "readers", "readersAll", "watches", "collects", "address", "asksSystem"].map((name) => `${PREFIX}.${name}`),
  ...APPROVAL_CASES.map((name) => `${PREFIX}.case.${name}`), `${PREFIX}.case.destination.slot`, `${PREFIX}.case.changed`, `${PREFIX}.case.perDay`, `${PREFIX}.case.log`,
];
const text = (name: string, values?: CardText["values"], labels?: CardText["labels"]): CardText => ({ key: `${PREFIX}.${name}`, ...(values ? { values } : {}), ...(labels ? { labels } : {}) });

export function approvalTexts(_lines: readonly ApprovalLine[], _before: Content, _after: Content, _names: CardNames): CardText[] { return [text("case.connect")]; }
export function channelCard(_request: Pick<ChannelRequest, "asks" | "lines">, _channel: Pick<Channel, "flow" | "slots" | "log">, _names: CardNames): ChannelCard { return { title: text("title.change"), says: [], asks: [] }; }
