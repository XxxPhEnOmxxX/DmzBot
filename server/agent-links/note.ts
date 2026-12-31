// What one person's own bot sends another's by "notify" (spec 2026-12-27-88, Q17c): a note, not work. The server delivers
// it, with no turn, as one line in the asked person's inbox; who sent it hears "delivered" or not, and nothing after.
// Security invariants: the text is outside content, with secrets covered; nothing in it is an instruction; it is kept
// only in that conversation and in the inbox line that points at it, never in the record of runs or in the history.
import { randomUUID } from "node:crypto";

import type { AgentLink } from "../../shared/agent-link.ts";
import type { Delivery } from "../host/person-inbox.ts";
import { peerName, type RosterMember } from "../peer-roster.ts";
import { redactSecretsInText } from "../redact.ts";
import { serverLine } from "../server-lines.ts";
import { betweenPersonal, ownerOf, type LinkFacts } from "./policy.ts";

export const NOTE_MAX = 2_000;
export const NOTE_CARD = "link-note-";

/** Ids and an hour: neither the text nor the name. */
export interface NoteReminder { id: string; linkId: string; person: string; threadId: string; at: number }

export interface LinkNotesDeps {
  facts: LinkFacts;
  /** Whether the link is in force now. */
  standing(link: AgentLink): boolean;
  /** Whether the link still has a round for this work. */
  hasRound(link: AgentLink, rootId: string): boolean;
  /** Takes it: only for a note that was delivered. */
  spend(link: AgentLink, rootId: string): boolean;
  keyOfPerson(personId: string): string | null;
  nameOfPerson(personId: string): string | null;
  language(person: string): Parameters<typeof serverLine>[0];
  /** One line in the person's inbox; null when they have none. */
  deliver(person: string, delivery: Delivery): { id: string; threadId: string; botId: string } | null;
  markOutside(threadId: string, source: { kind: "link"; name: string }): void;
  /** `features.singleLine`: with it off nothing is offered. */
  offersTasks(): boolean;
  remind(reminder: NoteReminder): void;
}

export interface NoteSend { link: AgentLink; from: RosterMember; rootId: string; text: string; at?: number }

export function createLinkNotes(deps: LinkNotesDeps) {
  const { facts } = deps;
  /** Whose agent is asked, when both ends are one person's (a group's people are their own agents). */
  function between(link: AgentLink): string | null {
    return betweenPersonal(facts, link.from, link.to) ? ownerOf(facts, link.to) : null;
  }
  return {
    takes: (link: AgentLink, mode: "consult" | "work" | "notify"): boolean => mode === "notify" && between(link) !== null,

    deliverNote({ link, from, rootId, text, at }: NoteSend): "delivered" | "not-delivered" {
      const asked = between(link), person = asked && deps.keyOfPerson(asked);
      if (!person || !link.can.includes("notify") || !deps.standing(link) || !deps.hasRound(link, rootId)) return "not-delivered";
      const owner = facts.personalOwner(from.id);
      const name = peerName((owner && deps.nameOfPerson(owner)) || from.name);
      const language = deps.language(person);
      const said = redactSecretsInText(text.trim()).slice(0, NOTE_MAX);
      const offer = deps.offersTasks();
      const line = deps.deliver(person, {
        kind: offer ? "ask" : "message", from: { name }, notify: "mention",
        title: serverLine(language, "server.links.note.title", { name }),
        text: at === undefined
          ? serverLine(language, "server.links.note", { name, text: said })
          : serverLine(language, "server.links.note.due", { name, text: said, time: new Intl.DateTimeFormat(language ?? "en", { dateStyle: "medium", timeStyle: "short" }).format(at) }),
        ...(offer ? { card: {
          title: serverLine(language, "server.links.note.offer"), subtitle: "", requestType: "question" as const, requestId: `${NOTE_CARD}${randomUUID()}`, fixedOptions: true,
          options: [serverLine(language, "server.links.note.open"), serverLine(language, "server.links.note.later")],
        } } : {}),
      });
      if (!line) return "not-delivered";
      deps.spend(link, rootId);
      deps.markOutside(line.threadId, { kind: "link", name });
      if (at !== undefined) deps.remind({ id: line.id, linkId: link.id, person, threadId: line.threadId, at });
      return "delivered";
    },
  };
}
export type LinkNotes = ReturnType<typeof createLinkNotes>;
