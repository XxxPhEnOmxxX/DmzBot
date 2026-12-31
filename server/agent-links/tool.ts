// What the agent_link tool does (ADR 0023, item 2): the only way a link between people's agents is made or undone.
// Security invariant: who asks is the server's own reading of the turn, never an argument. Nothing is written without
// that person behind it, in a conversation of theirs alone, outside a room and outside a link's conversation; and nothing
// is given (invite, accept, resume, wider terms) once that conversation read outside content, which is assumed when the
// server cannot tell. Cutting (refuse, pause, undo, narrower terms) stays possible there: it is the only off switch.
import { z } from "zod";

import { LINK_ABILITIES, linkReader, MAX_RELEASED_FILES, type AgentLink, type LinkAbility, type LinkEnd, type LinkPolicy, type Released } from "../../shared/agent-link.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import { appsReleased, classesReleased, LINK_CLASSES, needsAddresses, LINK_USES, memoryReleased, sourcesOf, usesReleased, type LinkApp, type LinkUse, type LinkWrites } from "./apps.ts";
import type { PointedFile } from "./files.ts";
import { MAX_RECIPIENTS, recipientsOf, type RecipientRefusal } from "./recipients.ts";
import { peerName } from "../peer-roster.ts";
import { agentLinks, type LinkRefusal, type LinkResult } from "./links.ts";
import { allowedBetween, betweenPersonal, groupPair, controls, grants, linkStatus, lostGrant, onlyNarrows, ownerOf, type LinkFacts } from "./policy.ts";
import { LINK_ROUNDS } from "./turn.ts";

/** A line in the conversation of who acted, by what they did. */
export type LinkSaid = "invite" | "accept" | "approve" | "refuse" | "limit" | "pause" | "resume" | "end";
/** News for the other side. */
export type LinkNews = "invited" | "accepted" | "added" | "awaitingAdmin" | "refused" | "changed" | "paused" | "resumed" | "ended"
  // Of a link of the administration: to who reads it, to the side that asks, and to who is asked to remove it.
  | "administered" | "administeredOwn" | "administeredGroup" | "administeredGroups" | "administeredFromGroup" | "removalAsked";
/** A name in the news, or which of the two people the recipient may not be told. */
export type LinkName = string | { unseen: "administration" | "person" };

export interface LinkTurn { botId: string; threadId: string; generation: string }
export interface Person { id: string; name: string; email: string }

export interface LinkToolDeps {
  store: AgentLinkStore;
  facts: LinkFacts;
  now?(): number;
  newId?(): string;
  /** The person id whose request this turn serves. */
  requester(turn: LinkTurn): string | null;
  personBehind(turn: LinkTurn): boolean;
  /** The person id this conversation is private to. */
  privateTo(threadId: string): string | null;
  inRoom(threadId: string): boolean;
  answersLink(threadId: string): boolean;
  /** Whether outside content was read in this conversation (server/turn-taint.ts). Absent: assumed read. */
  readOutside?(threadId: string): boolean;
  /** Everyone active. */
  people(): readonly Person[];
  bot(botId: string): { id: string; name: string } | null;
  /** The living groups. Their names are no secret: everyone sees the structure (ADR 0014, item 6.2). */
  groups(): readonly { id: string; name: string }[];
  sees(personId: string, botId: string): boolean;
  say(threadId: string, said: LinkSaid, params: { from: string; to: string; can: readonly LinkAbility[] }): void;
  /** `from` or `to` left out is the recipient's own bot. */
  tell(personId: string, news: LinkNews, params: { name: LinkName; can?: readonly LinkAbility[]; from?: LinkName; to?: LinkName }): void;
  /** Whether this person finds that other one on the map (identity/person-sight.ts). */
  seesPerson(viewerId: string, personId: string): boolean;
  /** True the first time a key is asked for. */
  claim(key: string): boolean;
  /** The line that says in words what the other side can now read. */
  sayReads(threadId: string, params: { from: string; apps: LinkApp[]; memory?: true; writes?: LinkWrites; files?: string[]; shared?: true }): void;
  saySettings(threadId: string, settings: { rounds: number; policy: LinkPolicy }): void;
  /** A file of this conversation's folders, checked; null when it may not be released. */
  pointFile?(turn: LinkTurn, path: string): PointedFile | null;
}

const argsSchema = z.object({
  action: z.enum(["list", "invite", "accept", "refuse", "limit", "pause", "resume", "end", "ask_removal", "settings"]),
  with: z.string().trim().min(1).max(254).optional(),
  from_group: z.string().trim().min(1).max(100).optional(),
  all_bots: z.boolean().optional(),
  link: z.string().trim().min(1).max(100).optional(),
  can: z.array(z.enum(LINK_ABILITIES)).min(1).optional(),
  days: z.number().int().min(1).max(3650).optional(),
  rounds: z.number().int().min(1).max(100).optional(),
  policy: z.enum(["owners", "admin", "nobody"]).optional(),
  // Apps, memory and classes by name; an item with "@" is an address a write may go to.
  use: z.array(z.string().max(254)).max(50).optional(),
});

export type LinkAnswer = { ok: boolean; text: string };

const NOT_A_BOT = "A link's id is not a bot: to ask through one, call the bot that list_bots shows \"by link\".";
const NOT_HERE = "Links are changed only when the person asks, in their own private conversation. Nothing changed.";
const OUTSIDE = "This conversation has read content from outside, so nothing can be given from it. Nothing changed. Tell the person to ask again in a new conversation.";
// The same words whether the other side does not exist or may not be linked, so it says nothing of who is here.
const CANT_LINK = "That can't be linked from here. Nothing was sent. Links only reach people, bots and groups of this install: another server or install can't be linked at all, so don't ask for its address or invite.";
const NOT_ADMINISTERED = "That link was not made by the administration: use end to undo it. Nothing changed.";
const ALREADY_ASKED = "Its removal was already asked and is still open. Nothing changed.";
const NOBODY_TO_ASK = "There is no other administrator to ask. Nothing changed.";
const NO_LINK = "There is no such link here. Use list to see the links. Nothing changed.";
const REFUSALS: Record<LinkRefusal, string> = {
  "no-person": NOT_HERE, invalid: "Those terms aren't valid. Nothing changed.", unknown: NO_LINK, "not-yours": NO_LINK,
  "group-asks-only": "A group's people can only be who asks, never who is asked. Nothing changed.",
  "not-held": "That app can't be released: the person has to connect it, under Apps, first. Nothing changed.", inactive: CANT_LINK, policy: CANT_LINK,
  exists: "There is already a link in that direction. Use list to see it.", "not-pending": "That link is not waiting for this answer. Nothing changed.",
  "not-paused": "That link was not paused by this side. Nothing changed.", ended: "That link was already undone.",
  administration: "That link is the administration's: only an administrator changes or ends it, and it releases nothing of anyone's. To have it taken down, ask an administrator. Nothing changed.",
  "no-reader": "Nobody active is responsible for that group, so there is nobody to read what would pass. Name a responsible first. Nothing changed.",
  "personal-only": "Between two people's own agents there is only notify and ask: no work is handed over and nothing of theirs is released. To have something done, send them a note with coordinate_bots and reply none. Nothing changed.",
};
const ON_THE_MAP = "This link belongs to the administration. To widen, take over or resume it, use Links, on the map, which shows what changes before you confirm.";
const NEEDS_FROM_GROUP = "A group is asked only by another group's bots: give from_group too. Nothing changed.";
const ALL_BOTS_ONLY = "all_bots is only for a link from one group to another. Nothing changed.";
const NOT_ADMIN = "Only who administers this installation reads or changes these settings. Nothing changed.";
const OWN_ONLY = "Apps and memory are released only on a link to the person's own agent, by that person. Nothing changed.";
const FILES_ONLY = "Only files are released on a link to a shared bot: apps, memory and writing go only on a link to the person's own agent. Nothing changed.";
const ASK_THAT_BOT = "A shared bot's files are pointed by who manages it, in a private conversation with that bot. Nothing changed.";
const WRITE_NEEDS_APP = "write and delete are of Gmail or Google Calendar; send-pay is of Gmail, or of the invitations to calendar events with write. Give the app in use too. Nothing changed.";
const WRITE_NEEDS_TO = "Gmail writes and calendar invitations (send-pay) go only to addresses the person lists: ask which, and give each address in use too. Events with no invitation take no address. Nothing changed.";
const BAD_USE = `use takes ${[...LINK_USES, ...LINK_CLASSES].join(", ")} or an email address. Nothing changed.`;
const BAD_TO: Record<RecipientRefusal | "many", string> = {
  format: "Each address is one email address, like name@example.com. Nothing changed.",
  script: "An address with characters outside ASCII, or an xn-- domain, is never written to through a link, because one letter can pass for another. Tell the person. Nothing changed.",
  many: `A link lists at most ${MAX_RECIPIENTS} addresses. Nothing changed.`,
};

const FILE = "file:";
const BAD_FILE = `A file is released only from your own agent's conversation: a plain file of its folders or one attached there, at most ${MAX_RELEASED_FILES}. Nothing changed.`;

/** What the link would release after this call, or why it may not. Names and files replace what is released, addresses
 * the ones listed; a list of addresses alone keeps what is released. */
function releasedBy(current: Released, use: readonly string[], point: (path: string) => PointedFile | null): { released: Released } | { refused: string } {
  const paths = use.filter((one) => one.startsWith(FILE)), rest = use.filter((one) => !one.startsWith(FILE));
  const to = rest.filter((one) => one.includes("@")), names = rest.filter((one) => !one.includes("@"));
  const known: readonly string[] = [...LINK_USES, ...LINK_CLASSES];
  if (!names.every((one) => known.includes(one))) return { refused: BAD_USE };
  const keep = to.length > 0 && names.length === 0 && paths.length === 0;
  const pointed = paths.map((one) => point(one.slice(FILE.length)));
  if (pointed.length > MAX_RELEASED_FILES || pointed.includes(null)) return { refused: BAD_FILE };
  const files = keep ? current.files ?? [] : pointed as PointedFile[];
  const sources = keep ? current.sources ?? [] : sourcesOf(names as LinkUse[]);
  const classes = keep ? current.classes ?? [] : LINK_CLASSES.filter((one) => names.includes(one));
  if (classes.length && classesReleased({ sources, classes }).length !== classes.length) return { refused: WRITE_NEEDS_APP };
  const needed = needsAddresses({ sources, classes });
  const listed = recipientsOf(to.length ? to : needed ? current.recipients ?? [] : []);
  if ("refused" in listed) return { refused: BAD_TO[listed.refused] };
  if (needed !== Boolean(listed.addresses.length)) return { refused: WRITE_NEEDS_TO };
  return { released: { ...(sources.length ? { sources } : {}), ...(classes.length ? { classes } : {}), ...(needed ? { recipients: listed.addresses } : {}), ...(files.length ? { files } : {}) } };
}

const DAY = 86_400_000;

export function createLinkTool(deps: LinkToolDeps) {
  const clock = () => deps.now?.() ?? Date.now();
  const ops = agentLinks({ store: deps.store, facts: deps.facts, now: deps.now, newId: deps.newId, via: "bot" });
  const personName = (id: string) => peerName(deps.people().find((person) => person.id === id)?.name ?? "Someone");
  const endName = (end: LinkEnd) => (end.kind === "person" ? personName(end.id)
    : peerName((end.kind === "group" ? deps.groups().find((one) => one.id === end.id) : deps.bot(end.id))?.name ?? end.id));
  /** As `endName`, saying which of a group's bots. */
  const listedName = (end: LinkEnd) => (end.kind === "group" && end.scope !== "people"
    ? `${endName(end)} (${end.scope === "bots-all" ? "all bots" : "coordinator"})` : endName(end));
  /** Whether the person is one of the people of the group that asks through this link. */
  const asksThrough = (person: string, link: AgentLink) => link.from.kind === "group" && link.from.scope === "people" && deps.facts.groupsOf(person).includes(link.from.id);

  /** The person this turn speaks for: theirs is the request and the conversation. */
  const speaker = (turn: LinkTurn): string | null => {
    const person = deps.requester(turn);
    return person !== null && deps.personBehind(turn) && deps.privateTo(turn.threadId) === person
      && !deps.inRoom(turn.threadId) && !deps.answersLink(turn.threadId) ? person : null;
  };
  const clean = (threadId: string): boolean => deps.readOutside?.(threadId) === false;

  /** Who can say yes or no for the answering end. */
  const granters = (link: Pick<AgentLink, "from" | "to">) => deps.people().filter((person) => grants(deps.facts, person.id, link.to)).map((person) => person.id);
  /** The end `person` acts for. Who grants a group's link may lead that group too: they act as who answers. */
  const actsFor = (link: AgentLink, person: string): LinkEnd => {
    if (link.from.kind === "group") return grants(deps.facts, person, link.to) ? link.to : link.from;
    return controls(deps.facts, person, link.from) ? link.from : link.to;
  };
  const peopleOf = (end: LinkEnd): string[] => {
    const owner = ownerOf(deps.facts, end);
    return owner ? [owner] : deps.people().filter((one) => controls(deps.facts, one.id, end)).map((one) => one.id);
  };
  /** The people on the side of the link `person` is not on. */
  const others = (link: AgentLink, person: string): string[] =>
    peopleOf(actsFor(link, person) === link.from ? link.to : link.from).filter((id) => id !== person);
  /** What the other side calls this one. */
  const nameFor = (link: AgentLink, person: string) => {
    const mine = actsFor(link, person);
    return ownerOf(deps.facts, mine) === person ? personName(person) : endName(mine);
  };

  const shown = (link: AgentLink) => ({ from: endName(link.from), to: endName(link.to), can: link.can });
  const standing = (link: AgentLink, me: string): string => {
    const at = linkStatus(link, deps.facts, deps.store.policy(), clock());
    if (at.status === "pending") return at.reason === "awaiting-admin" ? "waiting for the admin" : grants(deps.facts, me, link.to) ? "waiting for your yes" : "waiting for their yes";
    if (at.status !== "paused") return at.status;
    return at.reason === "grantor" && grants(deps.facts, me, link.to) ? "paused (grantor; accept takes it over)" : `paused (${at.reason})`;
  };
  const line = (link: AgentLink, me: string): string => {
    const mine = (end: LinkEnd) => (ownerOf(deps.facts, end) === me ? "you" : listedName(end));
    return `${link.id}: ${mine(link.from)} asks ${mine(link.to)} | can: ${link.can.join(", ")} | ${standing(link, me)}`
      + (link.expiresAt === null ? "" : ` | until ${new Date(link.expiresAt).toISOString().slice(0, 10)}`)
      + (link.maxRounds === null ? "" : ` | rounds ${link.maxRounds}`)
      + (usesReleased(link.released).length ? ` | reads: ${usesReleased(link.released).join(", ")}` : "")
      + (classesReleased(link.released).length ? ` | writes: ${classesReleased(link.released).join(", ")}` : "")
      + (link.origin === "administration" ? " | made by the administration" : "")
      // The addresses are the owner's: who asks is not told them.
      + (link.grantedBy === me && link.released.recipients ? ` | to: ${link.released.recipients.join(", ")}` : "")
      // So are the files' names; their paths are told to nobody.
      + (link.grantedBy === me && link.released.files ? ` | files: ${link.released.files.map((file) => file.name).join(", ")}` : "");
  };

  /** One of the administration is who administers' to see by its terms and to narrow, on either side or not. */
  const administers = (me: string, link: AgentLink): boolean => link.origin === "administration" && deps.facts.isAdmin(me);

  function list(turn: LinkTurn): LinkAnswer {
    // A turn with no person (a routine) may read its own person's links, in their own conversation and nowhere else.
    const owner = deps.facts.personalOwner(turn.botId);
    const me = speaker(turn) ?? (deps.requester(turn) === null && owner !== null && deps.privateTo(turn.threadId) === owner && !deps.answersLink(turn.threadId) ? owner : null);
    if (me === null) return { ok: false, text: NOT_HERE };
    const mine = deps.store.list().filter((link) => link.state !== "ended" && (asksThrough(me, link) || controls(deps.facts, me, link.from) || controls(deps.facts, me, link.to) || grants(deps.facts, me, link.to)
      || administers(me, link) || (deps.facts.isAdmin(me) && linkStatus(link, deps.facts, deps.store.policy(), clock()).status === "pending")));
    return { ok: true, text: mine.length ? [...mine.map((link) => line(link, me)), NOT_A_BOT].join("\n") : "No links." };
  }

  function invite(me: string, turn: LinkTurn, args: z.infer<typeof argsSchema>): LinkAnswer {
    if (!args.with) return { ok: false, text: "invite needs with: a person's name or email, or a bot_id." };
    if (!clean(turn.threadId)) return { ok: false, text: OUTSIDE };
    const wanted = args.with.toLowerCase();
    const found = deps.people().filter((person) => person.email.toLowerCase() === wanted || person.name.toLowerCase() === wanted);
    if (found.length > 1) return { ok: false, text: "More than one person has that name. Ask the person for the email address." };
    const bot = found.length ? null : deps.bot(args.with);
    const owner = bot && deps.facts.personalOwner(bot.id);
    const named = (name: string) => deps.groups().filter((one) => one.id === name || one.name.toLowerCase() === name.toLowerCase());
    const several = (groups: readonly { id: string }[]) => ({ ok: false, text: `More than one group has that name. Use the id of the one meant: ${groups.map((one) => one.id).join(", ")}.` });
    const asked = found.length || bot ? [] : named(args.with);
    if (asked.length && !args.from_group) return { ok: false, text: NEEDS_FROM_GROUP };
    if (asked.length > 1) return several(asked);
    if (args.all_bots && !asked.length) return { ok: false, text: ALL_BOTS_ONLY };
    const to: LinkEnd | null = found.length ? { kind: "person", id: found[0]!.id }
      : owner ? { kind: "person", id: owner } : bot && deps.sees(me, bot.id) ? { kind: "bot", id: bot.id }
      : asked.length ? groupPair("", asked[0]!.id, args.all_bots).to : null;
    if (!to) return { ok: false, text: CANT_LINK };
    let from: LinkEnd = deps.facts.personalOwner(turn.botId) === me ? { kind: "person", id: me } : { kind: "bot", id: turn.botId };
    if (args.from_group) {
      const groups = named(args.from_group);
      if (groups.length > 1) return several(groups);
      if (!groups.length) return { ok: false, text: CANT_LINK };
      from = to.kind === "group" ? groupPair(groups[0]!.id, to.id, args.all_bots).from : { kind: "group", id: groups[0]!.id, scope: "people" };
    }
    const result = ops.request(me, {
      from, to, can: args.can ?? [betweenPersonal(deps.facts, from, to) ? "notify" as const : "ask" as const], maxRounds: args.rounds ?? null,
      expiresAt: args.days === undefined ? null : clock() + args.days * DAY,
    });
    if (!result.ok) return { ok: false, text: result.reason === "not-yours" ? CANT_LINK : REFUSALS[result.reason] };
    const link = result.link, active = link.state === "active";
    deps.say(turn.threadId, active ? "accept" : "invite", shown(link));
    const news = link.grantedBy === null ? granters(link) : others(link, me);
    for (const person of news.filter((one) => one !== me)) deps.tell(person, link.grantedBy === null ? "invited" : "accepted", { name: nameFor(link, me), can: link.can });
    return { ok: true, text: `${line(link, me)}\n${active ? "It holds now." : "Sent. It holds once they say yes to their own agent."}` };
  }

  const linkRounds = () => deps.store.rounds() ?? LINK_ROUNDS;

  /** The terms a call names, as the operations take them. */
  const termsAsked = (args: z.infer<typeof argsSchema>) => ({
    ...(args.can ? { can: args.can } : {}),
    ...(args.rounds !== undefined ? { maxRounds: args.rounds } : {}),
    ...(args.days !== undefined ? { expiresAt: clock() + args.days * DAY } : {}),
  });

  function act(me: string, turn: LinkTurn, args: z.infer<typeof argsSchema>): LinkAnswer {
    const link = args.link ? deps.store.get(args.link) : null;
    const involved = link && (controls(deps.facts, me, link.from) || controls(deps.facts, me, link.to) || grants(deps.facts, me, link.to)
      || (deps.facts.isAdmin(me) && linkStatus(link, deps.facts, deps.store.policy(), clock()).status === "pending")
      || (administers(me, link) && (args.action === "pause" || args.action === "end" || args.action === "limit")));
    // Security: what gives or gives back on one of the administration is done on the map, which first says what changes.
    if (link && link.state !== "ended" && administers(me, link) && (args.action === "accept" || args.action === "resume"
      || (args.action === "limit" && !onlyNarrows(link, { ...link, ...termsAsked(args) }, linkRounds())))) return { ok: false, text: ON_THE_MAP };
    if (!link || !involved) return { ok: false, text: NO_LINK };
    // A person's own apps go only to their own agent: a bot others use would read them into its answers. A shared bot's
    // link releases files of that bot, by who manages it, talking with it (Q863).
    const releasing = Boolean(args.use?.length), shared = link.to.kind === "bot";
    if (releasing && !allowedBetween(deps.facts, link.from, link.to).releases) return { ok: false, text: REFUSALS["personal-only"] };
    if (releasing && !((shared || (link.to.kind === "person" && link.to.id === me)) && grants(deps.facts, me, link.to))) return { ok: false, text: OWN_ONLY };
    if (releasing && shared && !args.use!.every((one) => one.startsWith(FILE))) return { ok: false, text: FILES_ONLY };
    if (releasing && shared && turn.botId !== link.to.id) return { ok: false, text: ASK_THAT_BOT };
    // Taking over a link starts from nothing released: the former grantor's does not pass on.
    const takeover = args.action === "accept" && lostGrant(link, deps.facts) && grants(deps.facts, me, link.to);
    const released = takeover ? {} : link.released;
    let release: { mode?: "granted"; released?: Released } = {};
    if (args.use !== undefined) {
      // Only what the agent that answers the link holds: the person's own, or the shared bot itself.
      const answers = shared ? turn.botId === link.to.id : deps.facts.personalOwner(turn.botId) === me;
      const next = releasedBy(released, args.use, (path) => (answers ? deps.pointFile?.(turn, path) ?? null : null));
      if ("refused" in next) return { ok: false, text: next.refused };
      if (releasing || (!takeover && link.mode === "granted")) release = { mode: "granted", released: next.released };
    }
    const over = { ...release, ...termsAsked(args) };
    let said: LinkSaid, news: LinkNews, result: LinkResult;
    if (args.action === "accept") {
      if (!clean(turn.threadId)) return { ok: false, text: OUTSIDE };
      const approving = !takeover && (link.grantedBy !== null || !grants(deps.facts, me, link.to));
      said = approving ? "approve" : "accept";
      news = "accepted";
      result = approving ? ops.approve(me, link.id) : ops.accept(me, link.id, over);
    } else if (args.action === "refuse") {
      if (link.grantedBy !== null) return { ok: false, text: "That link was already accepted: use end to undo it." };
      said = "refuse";
      news = "refused";
      result = ops.end(me, link.id);
    } else if (args.action === "limit") {
      if (!Object.keys(over).length) return { ok: false, text: "limit needs can, days, rounds or use." };
      if (!onlyNarrows(link, { ...link, ...over }, linkRounds()) && !clean(turn.threadId)) return { ok: false, text: OUTSIDE };
      said = "limit";
      news = "changed";
      result = ops.change(me, link.id, over);
    } else if (args.action === "resume") {
      if (!clean(turn.threadId)) return { ok: false, text: OUTSIDE };
      said = "resume";
      news = "resumed";
      result = ops.resume(me, link.id);
    } else {
      said = args.action === "pause" ? "pause" : "end";
      news = args.action === "pause" ? "paused" : "ended";
      result = args.action === "pause" ? ops.pause(me, link.id) : ops.end(me, link.id);
    }
    if (!result.ok) return { ok: false, text: REFUSALS[result.reason] };
    const after = result.link, waitsAdmin = said === "accept" && after.state === "pending";
    deps.say(turn.threadId, said, shown(after));
    if (releasing && (said === "accept" || said === "limit") && (usesReleased(after.released).length || after.released.files)) {
      const classes = classesReleased(after.released);
      deps.sayReads(turn.threadId, {
        from: endName(after.from), apps: appsReleased(after.released), ...(memoryReleased(after.released) ? { memory: true as const } : {}),
        ...(classes.length ? { writes: { classes, recipients: after.released.recipients ?? [] } } : {}),
        ...(after.released.files ? { files: after.released.files.map((file) => file.name) } : {}),
        ...(shared ? { shared: true as const } : {}),
      });
    }
    // Of one of the administration the news is of both sides, in who administers' name.
    if (after.origin === "administration") announceAdministered(me, after, news as Parameters<typeof announce>[2]);
    // Undoing tells the other side and nothing of why.
    const name = nameFor(after, me);
    for (const person of after.origin === "administration" ? [] : others(after, me)) deps.tell(person, waitsAdmin ? "awaitingAdmin" : news, news === "ended" || news === "refused" || news === "paused" ? { name } : { name, can: after.can });
    if (waitsAdmin) {
      for (const person of deps.people()) if (deps.facts.isAdmin(person.id) && person.id !== me) deps.tell(person.id, "awaitingAdmin", { name, can: after.can });
    }
    return { ok: true, text: after.state === "ended" ? "Undone." : line(after, me) };
  }

  /** The installation's two settings (Q779 and the usual rounds), for who administers it. Changing either is giving or
   * taking what everyone's links may do, so it waits for a conversation that read nothing from outside. */
  function settings(me: string, turn: LinkTurn, args: z.infer<typeof argsSchema>): LinkAnswer {
    if (!deps.facts.isAdmin(me)) return { ok: false, text: NOT_ADMIN };
    const current = () => ({ rounds: deps.store.rounds() ?? LINK_ROUNDS, policy: deps.store.policy() });
    const said = () => `Rounds per request: ${current().rounds}. Links between people's agents: ${current().policy}.`;
    if (args.rounds === undefined && args.policy === undefined) return { ok: true, text: said() };
    if (!clean(turn.threadId)) return { ok: false, text: OUTSIDE };
    if (args.rounds !== undefined) ops.setRounds(me, args.rounds);
    if (args.policy !== undefined) ops.setPolicy(me, args.policy);
    deps.saySettings(turn.threadId, current());
    return { ok: true, text: said() };
  }

  /** Security: an administrator, and who asks for a removal, are named only to who finds them on the map. The two ends
   * are named by `endName`, as `list` names them to these same people: a notice never hides what that list shows. */
  const personTo = (viewer: string, id: string, unseen: "administration" | "person"): LinkName => (deps.seesPerson(viewer, id) ? personName(id) : { unseen });

  /** Both sides of a link of the administration hear of what is done on it: who administers is on neither. */
  function announceAdministered(me: string, link: AgentLink, news: Parameters<typeof announce>[2]): void {
    const reader = linkReader(link);
    const by = (viewer: string) => personTo(viewer, me, "administration");
    const asking = peopleOf(link.from).filter((id) => id !== reader && id !== me);
    if (news !== "added" && news !== "accepted" && news !== "invited") {
      for (const person of [...(reader && reader !== me ? [reader] : []), ...asking]) {
        deps.tell(person, news, news === "changed" || news === "resumed" ? { name: by(person), can: link.can } : { name: by(person) });
      }
      return;
    }
    const groups = link.to.kind === "group", made = (viewer: string) => ({ name: by(viewer), can: link.can });
    const from = endName(link.from), to = endName(link.to);
    if (reader && reader !== me) deps.tell(reader, groups ? "administeredGroup" : "administered", groups ? { ...made(reader), from, to } : { ...made(reader), from });
    for (const person of asking) {
      if (link.from.kind !== "group") deps.tell(person, "administeredOwn", link.from.kind === "bot" ? { ...made(person), from, to } : { ...made(person), to });
      else deps.tell(person, groups ? "administeredGroups" : "administeredFromGroup", { ...made(person), from, to });
    }
  }

  /** A side asks, through its own bot or a bot of the link, that one of the administration be removed (U4). It changes
   * nothing: one administrator is told, once while the link stays as it is. */
  function askRemoval(me: string, turn: LinkTurn, args: z.infer<typeof argsSchema>): LinkAnswer {
    const link = args.link ? deps.store.get(args.link) : null;
    const side = link && (linkReader(link) === me || controls(deps.facts, me, link.from) || controls(deps.facts, me, link.to));
    const through = link && (deps.facts.personalOwner(turn.botId) === me || [link.from, link.to].some((end) => end.kind === "bot" && end.id === turn.botId));
    if (!link || link.state === "ended" || !side || !through) return { ok: false, text: NO_LINK };
    if (link.origin !== "administration") return { ok: false, text: NOT_ADMINISTERED };
    const admins = deps.people().map((person) => person.id).filter((id) => id !== me && deps.facts.isAdmin(id));
    const asked = link.madeBy !== null && admins.includes(link.madeBy) ? link.madeBy : admins[0];
    if (asked === undefined) return { ok: false, text: NOBODY_TO_ASK };
    if (!deps.claim(`link-removal:${link.id}:${link.updatedAt}`)) return { ok: false, text: ALREADY_ASKED };
    deps.tell(asked, "removalAsked", { name: personTo(asked, me, "person"), from: endName(link.from), to: endName(link.to) });
    return { ok: true, text: "Asked an administrator to remove it. Nothing changed: they decide." };
  }

  /** Tells the other side of a change made outside a conversation (the web's): nothing of why. A yes that still waits
   * for the admin is told as that. */
  function announce(me: string, link: AgentLink, news: "invited" | "accepted" | "added" | "changed" | "paused" | "resumed" | "ended"): void {
    if (link.origin === "administration") return announceAdministered(me, link, news);
    const name = nameFor(link, me);
    const said = news === "accepted" && link.state === "pending" ? "awaitingAdmin" : news;
    const people = said === "invited" ? granters(link).filter((person) => person !== me) : others(link, me);
    for (const person of people) deps.tell(person, said, said === "paused" || said === "ended" ? { name } : { name, can: link.can });
  }

  /** Ends the links of a deleted bot and tells the other side of each; `name` is what the bot was called. */
  function botGone(botId: string, name: string): boolean {
    const ended = ops.botGone(botId);
    for (const link of ended) {
      const theirs = link.from.kind === "bot" && link.from.id === botId ? link.to : link.from;
      for (const person of peopleOf(theirs)) deps.tell(person, "ended", { name: peerName(name) });
    }
    return ended.length > 0;
  }

  return {
    announce,
    botGone,
    run(turn: LinkTurn, input: unknown): LinkAnswer {
      const parsed = argsSchema.safeParse(input);
      if (!parsed.success) return { ok: false, text: "agent_link needs action: list, invite, accept, refuse, limit, pause, resume, end, ask_removal or settings." };
      const args = parsed.data;
      if (args.action === "list") return list(turn);
      const me = speaker(turn);
      if (me === null) return { ok: false, text: NOT_HERE };
      if (args.action === "settings") return settings(me, turn, args);
      if (args.action === "ask_removal") return askRemoval(me, turn, args);
      return args.action === "invite" ? invite(me, turn, args) : act(me, turn, args);
    },
  };
}
