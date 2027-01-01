// Someone outside who got a matter a bot opened, where the link takes nobody else it does not know (spec 2026-12-27-97,
// section 4): their turn is held to that matter. Security invariant: in doubt, it is held.
import type { MessengerLink } from "../identity/messengers.ts";
import type { Matters, OpenMatter } from "../messengers/matters.ts";
import { readAnswer } from "../messengers/answer-words.ts";
import type { Received, ReceivedMessage } from "../messengers/intake.ts";
import type { Message } from "../store.ts";
import { messengerKeyOf } from "../messenger-lines.ts";
import type { ServerLineKey } from "../server-lines.ts";
import { defuse } from "../records-block.ts";
import { saysLiterally } from "../demands/quoted.ts";

/** How many answers leave for a conversation held to a matter, in a day. */
const DAY = 86_400_000, PER_DAY = 20, HELD = 10, REPORT_BYTES = 1_200, QUOTE_BYTES = 400;

export interface MatterReport { person: string; thread: string; bot: string; contact: string; title: string; text: string; quote?: string }
/** `done`: what they answered concludes it, and `quote` is the evidence; `owes`: the bot promised them something there. */
export type MatterAsk = { action: "report"; text: string; quote?: string; matter?: string; done?: boolean; owes?: boolean } | { action: "off_matter" };

export interface MessengerMatterDeps {
  matters: Pick<Matters, "openOf" | "scope" | "spoke" | "close" | "promise" | "offOnce" | "of" | "pick" | "held" | "hold" | "unhold" | "bind" | "ofLine" | "ofQuoted">;
  /** Asks them there, with numbered choices, which matter their words are of. `answering`: the key of the message. */
  ask(question: { conversation: string; bot: string; answering: string; choices: string[] }): void;
  /** The conversation this turn answers; null when it answers none. */
  conversationOf(threadId: string): string | null;
  lines(threadId: string): readonly Pick<Message, "id" | "role" | "tool" | "sendId" | "requestMessageId">[];
  /** What they wrote in the message being answered, and nothing of what the server put around it. */
  words(threadId: string): string;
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

export function createMessengerMatter({ matters, of, linkFor, takes, conversationOf, lines, words, mark, repliesSince, tell, ask, say, contactName }: MessengerMatterDeps) {
  const off = (key: ServerLineKey) => `notice: ${say(null, key)}`;
  const only = (threadId: string): boolean => {
    const at = of(threadId), link = at && linkFor(at.channel, at.bot);
    return !link || !takes(link.id);
  };
  const openWhere = (conversation: string, bot: string, link: string) => (takes(link) ? [] : matters.scope(conversation, bot));

  /** Titles as they are offered, told apart when two are the same. */
  const choicesOf = (open: readonly OpenMatter[]) => open.map(({ title }, at) => {
    const before = open.slice(0, at).filter((one) => plain(one.title) === plain(title)).length;
    return before ? `${title} (${before + 1})` : title;
  });
  function question(conversation: string, bot: string, messages: ReceivedMessage[]): void {
    const open = matters.openOf(conversation, bot), choices = choicesOf(open);
    matters.hold(conversation, bot, { ids: open.map(({ id }) => id), choices, messages: messages.slice(-HELD), at: Date.now() });
    ask({ conversation, bot, answering: messages.at(-1)!.key, choices });
  }

  /** The turn goes on: what of it is of one matter is kept as that. */
  function opening(item: Received): Received {
    const open = matters.scope(item.conversation, item.bot);
    if (open.length === 1) matters.bind(open[0]!.id, item.messages.map(({ key }) => key));
    return item;
  }
  /** What a turn may act on. Security invariant: of the message it answers, whatever was chosen since. */
  function answered(threadId: string, conversation: string, bot: string): OpenMatter[] {
    const key = lines(threadId).findLast(({ role }) => role === "user")?.sendId;
    if (key === undefined) return matters.scope(conversation, bot);
    const of = matters.ofLine(bot, messengerKeyOf(key) ?? "");
    return matters.openOf(conversation, bot).filter(({ id }) => id === of);
  }

  /** What leaves in place of what the model wrote: undefined, its words; null, nothing. */
  function instead(threadId: string, botId: string): string | null | undefined {
    if (!only(threadId)) return undefined;
    const all = lines(threadId), turn = all.slice(all.findLastIndex(({ role }) => role === "user") + 1).map(({ tool }) => tool?.name);
    if (turn.includes(off("server.messengers.matterOffQuiet"))) return null;
    const conversation = conversationOf(threadId);
    if (conversation !== null && repliesSince(conversation, botId, Date.now() - DAY) >= PER_DAY) return null;
    return turn.includes(off("server.messengers.matterOff")) ? say(null, "server.messengers.nobodyAnswers") : undefined;
  }

  return {
    instead,

    /** Security: whether what they quote may be shown in the turn this opens: only what is of its own matter. */
    quotable({ conversation, bot, link, messages }: Received, quoted: string): boolean {
      if (takes(link)) return true;
      const matter = matters.ofLine(bot, messages[0]!.key);
      return matter !== null && matters.ofQuoted(conversation, bot, quoted) === matter;
    },

    /** The bot's answer to the turn there is on its way out: a quote of it is of the matter of that turn. Words that leave
     * in its place are not what the line says, so the line stays of none. */
    sent(threadId: string, botId: string, line: string): void {
      if (!only(threadId) || instead(threadId, botId) !== undefined) return;
      // Security: of the turn that wrote it, never of whatever they said last.
      const all = lines(threadId), request = all.find(({ id }) => id === line)?.requestMessageId;
      const key = request === undefined ? null : messengerKeyOf(all.find(({ id, role }) => id === request && role === "user")?.sendId);
      const matter = key === null ? null : matters.ofLine(botId, key);
      if (matter !== null) matters.bind(matter, [line]);
    },

    /** Security: of what came at once, what quotes another matter is apart, so that it has a turn of its own. */
    parts(item: Received): Received[] {
      const { conversation, bot, link, messages, changes } = item;
      if ("person" in item.who || takes(link)) return [item];
      const runs: { matter: string | null; messages: ReceivedMessage[] }[] = [];
      for (const message of messages) {
        const named = message.replyTo === undefined ? null : matters.of(conversation, bot, message.replyTo);
        const matter = named === "ask" ? null : named, last = runs.at(-1);
        if (last && (matter === null || last.matter === null || matter === last.matter)) { last.messages.push(message); last.matter ??= matter; }
        else runs.push({ matter, messages: [message] });
      }
      return runs.length < 2 ? [item] : runs.map((run, at) => ({ ...item, messages: run.messages, changes: at ? [] : changes }));
    },

    /** What of this opens a turn: itself, with what waited for them to say which matter; null while they have not. */
    choose(item: Received): Received | null {
      const { conversation, bot, link, messages } = item;
      if ("person" in item.who || takes(link) || !messages.length) return item;
      const held = matters.held(conversation, bot), withHeld = () => (held ? { ...item, messages: [...held.messages, ...messages] } : item);
      const quoted = messages.find(({ replyTo }) => replyTo !== undefined)?.replyTo;
      const named = quoted === undefined ? null : matters.of(conversation, bot, quoted);
      if (named !== null && named !== "ask") { matters.pick(named); return opening(withHeld()); }
      if (held && messages.length === 1) {
        const answer = readAnswer({ is: "question", asks: "", options: held.choices }, messages[0]!);
        const id = answer?.behavior === "answer" ? held.ids[held.choices.indexOf(answer.message)] : undefined;
        if (id !== undefined && matters.openOf(conversation, bot).some((one) => one.id === id)) { matters.pick(id); return opening({ ...item, messages: held.messages }); }
      }
      if (matters.scope(conversation, bot).length < 2) return opening(withHeld());
      const waiting = held ? [...held.messages, ...messages] : messages;
      if (held && Date.now() - held.at < DAY) matters.hold(conversation, bot, { ...held, messages: waiting.slice(-HELD) });
      else question(conversation, bot, waiting);
      return null;
    },

    /** It has its turn: nothing waits any more. */
    delivered(item: Received): void { if (!("person" in item.who)) matters.unhold(item.conversation, item.bot); },

    /** Whether the turns of this conversation are held to a matter (messenger-group-fence.ts). */
    only,

    /** The messenger tool there: what they answered goes to who asked, or the message is about something else. */
    act(threadId: string, botId: string, wanted: MatterAsk): { ok: boolean; text: string } {
      const conversation = only(threadId) ? conversationOf(threadId) : null, open = conversation === null ? [] : answered(threadId, conversation, botId);
      if (conversation === null || !open.length) return { ok: false, text: "Not done: nothing is open with this person any more." };
      if (wanted.action === "off_matter") {
        mark(threadId, off(matters.offOnce(open[0]!.id) ? "server.messengers.matterOff" : "server.messengers.matterOffQuiet"));
        return { ok: true, text: "Done: what you write now is not sent. End your turn." };
      }
      const named = wanted.matter === undefined ? (open.length === 1 ? open[0] : undefined) : open.find(({ title }) => plain(title) === plain(wanted.matter!));
      if (!named) return { ok: false, text: `Not done: say which matter (matter): ${open.map(({ title }) => JSON.stringify(title)).join(", ")}.` };
      const text = cut(wanted.text.trim(), REPORT_BYTES), quote = cut(wanted.quote?.trim() ?? "", QUOTE_BYTES);
      if (!text) return { ok: false, text: "Not done: write what they answered (text)." };
      if (wanted.done && wanted.owes) return { ok: false, text: "Not done: it is concluded (done) or you still owe them something (owes), not both." };
      if (wanted.done && !saysLiterally(words(threadId), quote)) return { ok: false, text: "Not done: to conclude it, copy into quote, exactly, their own words in the message you are answering." };
      if (!named.person || !named.thread || !tell({ person: named.person, thread: named.thread, bot: botId, contact: contactName(conversation), title: named.title, text, ...(quote ? { quote } : {}) })) return { ok: false, text: "Not done: who asked can no longer be told." };
      matters.spoke(named.id);
      if (wanted.owes !== undefined) matters.promise(named.id, wanted.owes);
      // Security invariant: of the evidence nothing is kept here; who asked has it in the report.
      if (wanted.done) matters.close(named.id, "done");
      return { ok: true, text: `Done: who asked was told${wanted.done ? ", and this matter is closed" : ""}. Answer this person as usual.` };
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
