// Tells people that routines, webhooks or app events were paused for want of authority (their Inbox), and records on the
// Audit page what was paused, resumed or taken over (ADR 0012, item 6).
// Security invariant: of another person's private routine nobody else gets the name or the content, and the audit never
// records a name.
import type { AutomationPause } from "../../shared/routines.ts";
import { serverLine } from "../server-lines.ts";
import type { AuditEntry } from "../identity/audit.ts";
import type { AutomationKind } from "./automation-authority.ts";

export interface AutomationEvent {
  type: "paused" | "resumed" | "taken";
  items: ReadonlyArray<{ kind: AutomationKind | "agent-link"; id: string; name: string; botId: string; author?: string; previous?: string; reason?: AutomationPause; /** The only person who hears of it (AutomationItem). */ home?: string }>;
  /** A change of hands that Undo reversed: its author has it back. */
  returned?: true;
  /** Who did it; the server itself when absent. */
  by?: string;
}

export interface AutomationReportDeps {
  people: { managersOfBots(): string[]; isActive(key: string): boolean; byKey(key: string): { id: string; name: string } | null };
  audit(entry: AuditEntry): unknown;
  deliver(to: string, delivery: { kind: "message"; from: { name: string; botId?: string }; text: string; title: string; notify: "incident" }): unknown;
  language(person: string): string | undefined;
  homeOf(kind: AutomationKind, id: string): string | null;
}

export function createAutomationReport(deps: AutomationReportDeps): (event: AutomationEvent) => void {
  const record = (event: AutomationEvent) => {
    for (const item of event.items) {
      const owner = event.type === "taken" ? item.previous : item.author ?? item.previous;
      const target = owner ? deps.people.byKey(owner)?.id : undefined;
      deps.audit({
        actor: (event.by && deps.people.byKey(event.by)?.id) || "system", event: item.kind === "agent-link" && event.type === "paused" ? "agents.link-paused" : `agents.work-${event.type}`, ...(target ? { target } : {}),
        details: { kind: item.kind, item: item.id, ...(item.reason ? { reason: item.reason } : {}) },
      });
    }
  };
  /** Restored from a backup: only its author turns one on, so only they are told, once for all of theirs. */
  const awaiting = (items: AutomationEvent["items"]) => {
    for (const person of new Set(items.flatMap((item) => (item.author && deps.people.isActive(item.author) ? [item.author] : [])))) {
      const language = deps.language(person);
      deps.deliver(person, {
        kind: "message", from: { name: "DmzBot" }, notify: "incident", title: serverLine(language, "server.automations.pausedTitle"),
        text: serverLine(language, "server.automations.awaitingNotice", { name: items.filter((item) => item.author === person).map((item) => item.name).join(", ") }),
      });
    }
  };
  /** One notice per person for everything paused at once. */
  const tell = (all: AutomationEvent["items"]) => {
    awaiting(all.filter((item) => item.reason === "awaiting-author"));
    const items = all.filter((item) => item.reason !== "awaiting-author");
    if (!items.length) return;
    const authors = items.flatMap((item) => (item.author && deps.people.isActive(item.author) ? [item.author] : []));
    for (const person of new Set([...deps.people.managersOfBots(), ...authors])) {
      const language = deps.language(person);
      const named: typeof items[number][] = [], homes = new Set<string>();
      for (const item of items) {
        if (item.home !== undefined && item.home !== person) continue;
        const home = item.home !== undefined || item.kind === "agent-link" ? null : deps.homeOf(item.kind, item.id);
        // The author is not always the person whose private chat it lives in: only that person and the author see it.
        if (home === null || home === person || item.author === person) named.push(item);
        else if (deps.people.managersOfBots().includes(person)) homes.add(home);
      }
      // A link is taken over by conversation, never on a screen, so it has its own line.
      const links = named.filter((item) => item.kind === "agent-link").map((item) => item.name);
      const strangers = named.filter((item) => item.kind === "messenger").map((item) => item.name);
      const lines = [
        ...(strangers.length ? [serverLine(language, "server.automations.strangersPausedNotice", { name: strangers.join(", ") })] : []),
        ...(links.length ? [serverLine(language, "server.automations.linkPausedNotice", { name: links.join(", ") })] : []),
        ...(["no-author", "other"] as const).flatMap((group) => {
          const names = named.filter((item) => item.kind !== "agent-link" && item.kind !== "messenger" && (item.reason === "no-author") === (group === "no-author")).map((item) => item.name);
          return names.length ? [serverLine(language, group === "no-author" ? "server.automations.noAuthorNotice" : "server.automations.pausedNotice", { name: names.join(", ") })] : [];
        }),
        ...[...homes].map((home) => serverLine(language, "server.automations.privatePausedNotice", { person: deps.people.byKey(home)?.name ?? "" })),
      ];
      if (!lines.length) continue;
      deps.deliver(person, {
        kind: "message", from: { name: "DmzBot",
        // A bot its author may no longer use is not pointed at.
        ...(named.length === 1 && named[0]!.botId && !homes.size && named[0]!.reason !== "author-lacks-access" ? { botId: named[0]!.botId } : {}) },
        text: lines.join("\n\n"), title: serverLine(language, "server.automations.pausedTitle"), notify: "incident",
      });
    }
  };
  /** The author of one that changed hands hears it, once: a change of author is reported once. */
  const handedOn = (items: AutomationEvent["items"], by: string | undefined) => {
    for (const item of items) {
      if (!item.previous || item.previous === by || !deps.people.isActive(item.previous)) continue;
      const language = deps.language(item.previous);
      deps.deliver(item.previous, {
        kind: "message", from: { name: "DmzBot" }, notify: "incident",
        title: serverLine(language, "server.automations.takenTitle"),
        text: serverLine(language, "server.automations.takenNotice", { person: (by && deps.people.byKey(by)?.name) || "", name: item.name }),
      });
    }
  };
  const givenBack = (items: AutomationEvent["items"]) => {
    for (const item of items) {
      if (!item.author || !deps.people.isActive(item.author)) continue;
      const language = deps.language(item.author);
      deps.deliver(item.author, {
        kind: "message", from: { name: "DmzBot" }, notify: "incident",
        title: serverLine(language, "server.automations.takenTitle"), text: serverLine(language, "server.automations.returnedNotice", { name: item.name }),
      });
    }
  };
  return (event) => {
    try {
      record(event);
      if (event.type === "paused") tell(event.items);
      if (event.type === "taken") (event.returned ? givenBack : handedOn)(event.items, event.by);
    } catch (error) {
      console.error("automations: could not report", error);
    }
  };
}
