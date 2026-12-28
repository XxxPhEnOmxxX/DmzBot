// The server's side of who reads and who changes a demand (demands/view.ts, demands/commands.ts), and its routes.
import type { VisibleSet } from "../bot-visibility.ts";
import { atLeast } from "../../shared/bot-access.ts";
import { defaultBotPerson } from "../../shared/default-bot.ts";
import { createDemandCommands } from "../demands/commands.ts";
import { createDemandView, type DemandBot } from "../demands/view.ts";
import type { createManages } from "../identity/manages.ts";
import type { Org } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import type { RouteHandler } from "../routes/table.ts";
import { createDemandsRoutes } from "../routes/demands.ts";
import type { BotRecord, Store } from "../store.ts";
import type { LineAccess } from "../work-lines/access.ts";
import type { DemandsHost } from "./demands-host.ts";
import type { LinePlaces } from "./line-places.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface DemandBoardHostDeps {
  on(): boolean;
  demands: Pick<DemandsHost, "life" | "asks" | "authorize" | "onChange">;
  lines: Pick<WorkLinesHost, "registry">;
  places: Pick<LinePlaces, "ofThread">;
  access: LineAccess;
  store: Pick<Store, "bot"> & { readonly bots: readonly BotRecord[] };
  people: Pick<PeopleDirectory, "byKey" | "permissionsOf">;
  org: Pick<Org, "read">;
  manages: Pick<ReturnType<typeof createManages>, "managesUnit" | "managesBot">;
  /** What this person sees now, by their own access alone. */
  visibleFor(person: { key: string; email: string }): VisibleSet;
  personName(key: string): string | null | undefined;
  stopThread(bot: string, thread: string, person?: string): Promise<void>;
  inherit(from: string, to: string): void;
  announce(): void;
}

/** Changes made together are told once. */
const WAIT_MS = 50;

export function createDemandBoardHost(deps: DemandBoardHostDeps): RouteHandler {
  const { on, demands, lines, places, access, store, people, org, manages } = deps;
  const life = demands.life();
  // Off, the demands were never opened, and nothing of this is there.
  if (!life) return createDemandsRoutes({ on: () => false, person: () => null, view: { open: () => null, boardOf: () => null }, runDemand: () => ({ ok: false, refused: "missing" }), may: () => [], get: () => undefined });
  let timer: ReturnType<typeof setTimeout> | undefined;
  demands.onChange(() => { timer ??= setTimeout(() => { timer = undefined; deps.announce(); }, WAIT_MS); timer.unref?.(); });

  const botOf = (bot: BotRecord | null | undefined): DemandBot | null =>
    (!bot || bot.hidden ? null : { name: bot.name, unit: bot.unitId ?? null, personal: bot.defaultBot ? defaultBotPerson(bot) : null });
  const active = (key: string) => { const person = people.byKey(key); return person?.state === "active" ? person : null; };
  const own = (key: string): VisibleSet | null => { const person = active(key); return person && deps.visibleFor({ key, email: person.email }); };
  const uses = (key: string, bot: string): boolean => { const visible = own(key); return visible !== null && visible.bot(bot) && atLeast(visible.level(bot), "chat"); };
  const living = (id: string) => { const unit = org.read().units.get(id); return unit && !unit.archived ? unit : null; };

  const view = createDemandView({
    demands: life.demands, access, bot: (id) => botOf(store.bot(id)), bots: () => store.bots.flatMap((bot) => { const one = botOf(bot); return one ? [{ id: bot.id, ...one }] : []; }),
    sees(key, id) {
      const bot = botOf(store.bot(id));
      return bot !== null && (own(key)?.bot(id) === true || (active(key) !== null && manages.managesBot(key, { unitId: bot.unit, personal: bot.personal !== null })));
    },
    group(key, id) {
      const person = active(key);
      if (!person || !living(id)) return null;
      if (manages.managesUnit(key, id) || people.permissionsOf(key)?.has("org.manage")) return "manages";
      return org.read().people.get(id)?.has(person.id) ? "member" : null;
    },
    below(id) {
      const found = new Set([id]);
      for (const at of found) for (const unit of org.read().units.values()) if (unit.parentId === at && !unit.archived) found.add(unit.id);
      return [...found];
    },
    personName: (key) => deps.personName(key) ?? "", asks: demands.asks,
  });
  const commands = createDemandCommands({
    life, access, view, now: Date.now, uses, reaches: uses,
    ofThread(thread, bot) { const id = places.ofThread(thread, bot); return id === null ? null : lines.registry()?.line(id) ?? null; },
    line: (id) => lines.registry()?.line(id) ?? null,
    lineFor(key) { const registry = lines.registry(); if (!registry) throw new Error("the lines of work cannot be read"); return registry.lineFor(key); },
    leads: (bot, unit) => org.read().coordinators.get(unit) === bot && living(unit) !== null && botOf(store.bot(bot)) !== null,
    authorize: demands.authorize, inherit: deps.inherit,
    stop(bot, thread, person) { deps.stopThread(bot, thread, person).catch((error: unknown) => { console.error(`demands: a cancelled one's turn was not stopped (${error instanceof Error ? error.name : "error"})`); }); },
  });
  return createDemandsRoutes({
    on, view, ...commands, get: life.demands.get,
    person: (auth) => { const key = auth.kind === "session" ? personKey(auth.session) : null; return key !== null && active(key) ? key : null; },
  });
}
