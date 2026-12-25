// The page_links tool's side of the public links (ADR 0026): the person of the turn sees and takes down their links,
// changes an address or a date, and whoever manages the server switches links on and off, all by asking their bot.
//
// Security invariants: no answer ever carries a link's address (the conversation may have other readers). What widens (a
// later date, the switch on) happens only on a card that the asker answers from their own browser session, once, with their
// permission read again. A turn with nobody there only sees and cuts.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { PublicLinkView } from "../../shared/published-page.ts";
import type { json as sendJson } from "../harness/http.ts";
import type { PublicLinkRefusal, PublicLinks } from "../pages/public-links.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { PASS } from "../routes/table.ts";
import type { Store } from "../store.ts";

export interface PageLinkTurn {
  botId: string;
  threadId: string;
  actor?: string;
  /** Nobody is there to answer this turn (ADR 0021). */
  unattended: boolean;
  /** What both the person and the bot's owner hold (internal-turn-gate.ts). */
  holds(permission: Permission): boolean;
}

export interface PageLinkToolDeps {
  links: Pick<PublicLinks, "list" | "status" | "revoke" | "rotate" | "setExpiry" | "validity" | "enabled">;
  /** Writes the organization's switch, audited as this person's. */
  switchLinks(on: boolean, personId: string): void;
  permissionsOf(person: string): ReadonlySet<string> | null;
  /** A person at their own browser, or null. */
  personOf(auth: RequestAuth): { key: string; id: string } | null;
  botName(botId: string): string | undefined;
  language(threadId: string): string | undefined;
  store: Pick<Store, "appendMessage" | "messagesFor" | "patchMessage">;
  now?(): number;
}

const DAY_MS = 24 * 60 * 60_000;
const body = z.object({
  action: z.enum(["list", "remove", "new_address", "set_validity", "switch_on", "switch_off"]),
  page_id: z.string().max(63).optional(),
  days: z.number().int().min(0).optional(),
}).strict();

type Asked = { person: string; threadId: string } & ({ action: "switch_on" } | { action: "set_validity"; pageId: string; days: number | null });
type Answer = { status: number; text: string };

const NOT_THEIRS: Answer = { status: 404, text: "There is no public link of yours for that page_id. page_links list shows the ones there are." };
const NEEDS_PERSON: Answer = { status: 403, text: "Nobody is in this turn to ask for this. Only list, remove and switch_off work without a person." };
const NEEDS_PUBLISH: Answer = { status: 403, text: "That takes the permission to publish pages, which the person of this turn doesn't have." };
const NEEDS_MANAGE: Answer = { status: 403, text: "Only someone who manages the server can switch public links on or off." };
const ASKED = "A card is waiting for the person in the chat; only they can answer it. Nothing changed yet.";
const REFUSALS: Record<PublicLinkRefusal, Answer> = {
  "not-found": NOT_THEIRS,
  "not-allowed": NEEDS_PUBLISH,
  off: { status: 409, text: "Public links are switched off on this server." },
  days: { status: 400, text: "That number of days is not offered on this server; page_links list shows the choices." },
  limit: { status: 413, text: "The page is over the size a public link holds." },
  "nothing-pending": { status: 409, text: "There is nothing waiting for that page." },
};

export function createPageLinkTool(deps: PageLinkToolDeps) {
  const now = deps.now ?? Date.now;
  // ponytail: kept in memory, so a restart expires the open cards; the person asks again.
  const open = new Map<string, Asked>();

  const describe = (link: PublicLinkView) => {
    const until = link.state === "pending" ? "waiting for the person to confirm"
      : link.expiresAt == null ? `${link.state}, no end date` : `${link.state}, until ${new Date(link.expiresAt).toISOString().slice(0, 10)}`;
    return `- ${link.pageId}: “${link.title}” (${deps.botName(link.botId) ?? "a deleted bot"}) — ${until}${link.visits !== undefined ? `, ${link.visits} visits` : ""}`;
  };

  function list(turn: PageLinkTurn, person: string): Answer {
    const all = turn.holds("server.manage");
    const links = deps.links.list().filter((link) => all || link.person === person);
    const rules = deps.links.validity();
    return { status: 200, text: [
      `Public links are ${deps.links.enabled() ? "on" : "off"} on this server. Days offered: ${rules.days.join(", ")}${rules.maxDays === null ? ", or no end date (days 0)" : ""}.`,
      ...(links.length ? links.map(describe) : ["There are no public links."]),
      "A link's address is copied from the page's card or from Published apps, never from here.",
    ].join("\n") };
  }

  function card(turn: PageLinkTurn, asked: Asked, title: ServerLineKey, subtitle: ServerLineKey, params: Record<string, string | number> = {}): Answer {
    const language = deps.language(turn.threadId), requestId = randomUUID();
    open.set(requestId, asked);
    deps.store.appendMessage(turn.threadId, {
      role: "bot", kind: "options",
      card: { requestId, tool: "page_links", title: serverLine(language, title), subtitle: serverLine(language, subtitle, params),
        options: ["Confirm", "Cancel"], fixedOptions: true, publicLinkRequest: { action: asked.action } },
    });
    return { status: 200, text: ASKED };
  }

  function run(turn: PageLinkTurn, person: string, call: z.infer<typeof body>): Answer {
    if (call.action === "list") return list(turn, person);
    if (call.action === "switch_off" || call.action === "switch_on") {
      if (call.action === "switch_on" && turn.unattended) return NEEDS_PERSON;
      if (!turn.holds("server.manage")) return NEEDS_MANAGE;
      const on = call.action === "switch_on";
      if (deps.links.enabled() === on) return { status: 200, text: `Public links are already ${on ? "on" : "off"}.` };
      if (on) return card(turn, { action: "switch_on", person, threadId: turn.threadId }, "server.publicLink.card.on.title", "server.publicLink.card.on.body");
      deps.switchLinks(false, person);
      return { status: 200, text: "Public links are now off: every link stopped opening." };
    }
    const link = call.page_id ? deps.links.status(call.page_id) : null;
    const own = Boolean(link) && link!.person === person;
    if (call.action === "remove") {
      if (!link || (!own && !turn.holds("server.manage"))) return NOT_THEIRS;
      deps.links.revoke(link.pageId, person);
      return { status: 200, text: `The public link of “${link.title}” is down. The page itself is still there.` };
    }
    if (turn.unattended) return NEEDS_PERSON;
    if (!link || !own || !link.path) return NOT_THEIRS;
    if (!turn.holds("publish.create")) return NEEDS_PUBLISH;
    if (call.action === "new_address") {
      const done = deps.links.rotate(link.pageId, person);
      return done.ok ? { status: 200, text: "The link has a new address; the old one stopped opening. The person copies the new one from the page's card." } : REFUSALS[done.reason];
    }
    if (call.days === undefined) return { status: 400, text: "set_validity takes days: how long from now, or 0 for no end date." };
    const days = call.days === 0 ? null : call.days;
    const rules = deps.links.validity();
    const offered = days === null ? rules.maxDays === null : rules.days.includes(days) && (rules.maxDays === null || days <= rules.maxDays);
    if (!offered) return REFUSALS.days;
    const widens = link.expiresAt !== null && (days === null || now() + days * DAY_MS > link.expiresAt!);
    if (widens && !deps.links.enabled()) return REFUSALS.off;
    if (widens) {
      return card(turn, { action: "set_validity", person, threadId: turn.threadId, pageId: link.pageId, days }, "server.publicLink.card.extend.title",
        days === null ? "server.publicLink.card.extend.noDate" : "server.publicLink.card.extend.body", { page: link.title, ...(days === null ? {} : { days }) });
    }
    const done = deps.links.setExpiry(link.pageId, person, days);
    return done.ok ? { status: 200, text: days === null ? "The link stays with no end date." : `The link now ends ${days} days from now.` } : REFUSALS[done.reason];
  }

  return {
    async internal(ctx: { method: string; path: string; res: Parameters<typeof sendJson>[0]; json: typeof sendJson; turn: PageLinkTurn; readBody: () => Promise<unknown> }): Promise<typeof PASS | void> {
      if (ctx.method !== "POST" || ctx.path !== "/api/internal/page-links") return PASS;
      const parsed = body.safeParse(await ctx.readBody() ?? {});
      const person = ctx.turn.actor;
      const answer: Answer = !person ? { status: 403, text: "Nobody is behind this turn, so there is no one's link to change." }
        : !parsed.success ? { status: 400, text: "page_links takes action (list, remove, new_address, set_validity, switch_on, switch_off), page_id and days." }
          : run(ctx.turn, person, parsed.data);
      ctx.json(ctx.res, answer.status, answer.status === 200 ? { ok: true, text: answer.text } : { error: answer.text });
    },

    /** Null when no card of this tool has this id. */
    answer({ threadId, requestId, behavior, auth }: { threadId: string; requestId: string; behavior: string; auth: RequestAuth }): { status: number; body: Record<string, unknown> } | null {
      const message = deps.store.messagesFor(threadId).find((one) => one.card?.requestId === requestId);
      if (!message?.card?.publicLinkRequest) return null;
      if (behavior !== "allow" && behavior !== "deny") return { status: 400, body: { error: "Answer with Confirm or Cancel." } };
      const settled = (outcome: "allowed-once" | "rejected", alreadySettled = false) => ({ status: 200, body: { ok: true, outcome, alreadySettled } });
      const { card: held } = message;
      if (held.answered || held.expired) return settled(held.answered === "allow" ? "allowed-once" : "rejected", true);
      const close = (patch: { answered: "allow" | "deny" } | { expired: true; options: string[] }) => {
        open.delete(requestId);
        deps.store.patchMessage(threadId, message.id, { card: { ...held, ...patch } });
      };
      const asked = open.get(requestId);
      if (!asked || asked.threadId !== threadId) {
        close({ expired: true, options: [] });
        return settled("rejected");
      }
      const who = deps.personOf(auth);
      if (who?.key !== asked.person) return { status: 403, body: { error: "Only the person who asked for this can answer this card, from their own browser." } };
      if (behavior === "deny") {
        close({ answered: "deny" });
        return settled("rejected");
      }
      const holds = (permission: Permission) => deps.permissionsOf(asked.person)?.has(permission) === true;
      let done = false;
      if (asked.action === "switch_on") {
        if (holds("server.manage")) { deps.switchLinks(true, who.id); done = true; }
      } else {
        done = deps.links.setExpiry(asked.pageId, asked.person, asked.days).ok;
      }
      close(done ? { answered: "allow" } : { expired: true, options: [] });
      return settled(done ? "allowed-once" : "rejected");
    },
  };
}
export type PageLinkTool = ReturnType<typeof createPageLinkTool>;
