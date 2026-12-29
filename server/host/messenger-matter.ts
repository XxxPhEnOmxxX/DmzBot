// Someone outside who got a matter a bot opened, where the link takes nobody else it does not know (spec 2026-12-27-97,
// section 4): their turn is held to that matter. Security invariant: in doubt, it is held.
import type { MessengerLink } from "../identity/messengers.ts";
import type { Matters } from "../messengers/matters.ts";
import type { Message } from "../store.ts";
import type { ServerLineKey } from "../server-lines.ts";
import { defuse } from "../records-block.ts";

/** How many answers leave for a conversation held to a matter, in a day. */
const DAY = 86_400_000, PER_DAY = 20, REPORT_BYTES = 1_200, QUOTE_BYTES = 400;

export interface MatterReport { person: string; thread: string; bot: string; contact: string; title: string; text: string; quote?: string }
export type MatterAsk = { action: "report"; text: string; quote?: string; matter?: string } | { action: "off_matter" };

export interface MessengerMatterDeps {
  matters: Pick<Matters, "openOf" | "spoke" | "offOnce">;
  /** The conversation this turn answers; null when it answers none. */
  conversationOf(threadId: string): string | null;
  lines(threadId: string): readonly Pick<Message, "role" | "tool">[];
  /** Writes a line there that only the company reads. */
  mark(threadId: string, name: string): void;
  repliesSince(conversation: string, botId: string, since: number): number;
  /** False: who asked can no longer be told. */
  tell(report: MatterReport): boolean;
  /** `person`: by key; null for the server's own language. */
  say(person: string | null, key: ServerLineKey, vars?: Record<string, string>): string;
  contactName(conversation: string): string;
  /** The channel and the bot a conversation of someone outside is of; null while that cannot be read. */
  of(threadId: string): { channel: string; bot: string } | null;
  linkFor(channel: string, bot: string): Pick<MessengerLink, "id"> | null;
  /** Whether the link answers someone unknown now (messenger-mandate.ts). */
  takes(link: string): boolean;
}

const cut = (text: string, bytes: number) => Buffer.from(text).subarray(0, bytes).toString("utf8").replace(/\uFFFD+$/, "");
const plain = (title: string) => title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

export function createMessengerMatter({ matters, of, linkFor, takes, conversationOf, lines, mark, repliesSince, tell, say, contactName }: MessengerMatterDeps) {
  const off = (key: ServerLineKey) => `notice: ${say(null, key)}`;
  const only = (threadId: string): boolean => {
    const at = of(threadId), link = at && linkFor(at.channel, at.bot);
    return !link || !takes(link.id);
  };
  const openWhere = (conversation: string, bot: string, link: string) => (takes(link) ? [] : matters.openOf(conversation, bot));

  return {
    /** Whether the turns of this conversation are held to a matter (messenger-group-fence.ts). */
    only,

    /** The messenger tool there: what they answered goes to who asked, or the message is about something else. */
    act(threadId: string, botId: string, ask: MatterAsk): { ok: boolean; text: string } {
      const conversation = only(threadId) ? conversationOf(threadId) : null, open = conversation === null ? [] : matters.openOf(conversation, botId);
      if (conversation === null || !open.length) return { ok: false, text: "Not done: nothing is open with this person any more." };
      if (ask.action === "off_matter") {
        mark(threadId, off(matters.offOnce(open[0]!.id) ? "server.messengers.matterOff" : "server.messengers.matterOffQuiet"));
        return { ok: true, text: "Done: what you write now is not sent. End your turn." };
      }
      const named = ask.matter === undefined ? (open.length === 1 ? open[0] : undefined) : open.find(({ title }) => plain(title) === plain(ask.matter!));
      if (!named) return { ok: false, text: `Not done: say which matter (matter): ${open.map(({ title }) => JSON.stringify(title)).join(", ")}.` };
      const text = cut(ask.text.trim(), REPORT_BYTES), quote = cut(ask.quote?.trim() ?? "", QUOTE_BYTES);
      if (!text) return { ok: false, text: "Not done: write what they answered (text)." };
      if (!named.person || !named.thread || !tell({ person: named.person, thread: named.thread, bot: botId, contact: contactName(conversation), title: named.title, text, ...(quote ? { quote } : {}) })) return { ok: false, text: "Not done: who asked can no longer be told." };
      matters.spoke(named.id);
      return { ok: true, text: "Done: who asked was told. Answer this person as usual." };
    },

    /** What leaves in place of what the model wrote: undefined, its words; null, nothing. */
    instead(threadId: string, botId: string): string | null | undefined {
      if (!only(threadId)) return undefined;
      const all = lines(threadId), turn = all.slice(all.findLastIndex(({ role }) => role === "user") + 1).map(({ tool }) => tool?.name);
      if (turn.includes(off("server.messengers.matterOffQuiet"))) return null;
      const conversation = conversationOf(threadId);
      if (conversation !== null && repliesSince(conversation, botId, Date.now() - DAY) >= PER_DAY) return null;
      return turn.includes(off("server.messengers.matterOff")) ? say(null, "server.messengers.nobodyAnswers") : undefined;
    },

    /** Who had the latest of them written, by key: the turn is theirs to answer for. Null: it is not held to a matter. */
    by: (conversation: string, bot: string, link: string): string | null => openWhere(conversation, bot, link)[0]?.person ?? null,

    /** What the bot reads before their words. */
    note(conversation: string, bot: string, link: string): string {
      const open = openWhere(conversation, bot, link);
      if (!open.length) return "";
      const listed = open.map(({ title, text }) => `- ${JSON.stringify(defuse(title))}: you wrote ${JSON.stringify(defuse(text ?? ""))}`);
      return [
        "You wrote to this person first, because someone here asked you to. You answer them about that and about nothing else:",
        ...listed,
        "When they answer it, tell who asked, with the messenger tool (report). If they ask about anything else, call messenger with off_matter. If they ask what only that person knows, say you will check, and report it.",
      ].join("\n");
    },
  };
}
export type MessengerMatter = ReturnType<typeof createMessengerMatter>;
