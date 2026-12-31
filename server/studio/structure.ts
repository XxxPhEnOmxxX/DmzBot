// The tree of the Studio's reading (2026-12-27-85): the company, its groups, their people and the bots, as one person sees
// them. Security invariant: it starts from what the person's other screens already give them (org-host.ts `view`,
// VisibleSet) and adds nothing, so what is hidden there leaves no node, no place and no count here.
import { defaultBotPerson, type DefaultBotFields } from "../../shared/default-bot.ts";
import { missingOf } from "../../shared/group-missing.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { nodeId, STUDIO_ROOT, type StudioAction, type StudioNode, type StudioPlace, type StudioView } from "../../shared/studio.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import type { BotHolds } from "../host/bot-holds.ts";
import type { OrgHost } from "../host/org-host.ts";
import { personKeyOf } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { mayMoveBot } from "../routes/bot-unit.ts";

/** Who reads: `person` is their key, and `visible` what they see of bots and conversations. */
export interface StudioViewer { person: string; auth: RequestAuth; visible: VisibleSet }

export type StructureBot = { id: string; name: string; hidden?: boolean } & DefaultBotFields;

export interface StructureDeps {
  /** The name of the company's node, the one its sign-in page shows. */
  company(): string;
  org: Pick<OrgHost, "view">;
  person(key: string): { id: string; name: string } | null;
  bots(): readonly StructureBot[];
  holds: Pick<BotHolds, "heldBots" | "groupPause" | "assemblingOf">;
  /** How many connections the bot asked for and was not given. */
  asks?(botId: string): number;
}

/** `reason`: the permission the person lacks, or a code for what else is missing. */
export const action = (op: string, allowed: boolean, reason: string): StudioAction => (allowed ? { op, allowed } : { op, allowed, reason });

export function readStructure(viewer: StudioViewer, deps: StructureDeps): Pick<StudioView, "root" | "nodes" | "places"> {
  const { auth, visible, person: key } = viewer;
  const me = deps.person(key);
  const { units } = deps.org.view(key);
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const holds = (permission: Permission) => may(auth, permission);
  const structure = holds("org.manage"), everyBot = holds("bots.manage"), releases = holds("connectors.manage");

  /** The reader answers for the group: responsible for it or for one above it. */
  const answers = (unitId: string | undefined): boolean => {
    for (let unit = byId.get(unitId ?? ""); unit; unit = byId.get(unit.parentId ?? "")) {
      if (unit.people?.some((one) => one.id === me?.id && one.role === "responsible")) return true;
    }
    return false;
  };
  const needs = (permission: Permission, ops: readonly string[]) => ops.map((op) => action(op, holds(permission), permission));

  const nodes: StudioNode[] = [{ id: STUDIO_ROOT, kind: "company", name: deps.company(), can: [
    ...needs("org.manage", ["create_group", "arrange"]), ...needs("people.manage", ["new_person"]), action("release_resource", releases, "connectors.manage"), action("receive_bot", everyBot, "bots.manage"),
  ] }];
  const places: StudioPlace[] = [];
  const people = new Map<string, StudioNode>();
  const addPerson = (id: string, name: string, active: boolean): string => {
    const node = nodeId("person", personKeyOf(id));
    if (!people.has(node)) people.set(node, { id: node, kind: "person", name, ...(active ? {} : { state: "inactive" }), can: [] });
    return node;
  };

  for (const unit of units) {
    const id = nodeId("unit", unit.id);
    const inside = deps.bots().filter((bot) => !bot.hidden && !bot.defaultBot && visible.bot(bot.id) && visible.groupOf(bot.id) === unit.id);
    const missing = unit.manages ? missingOf({
      bots: inside.length > 0, unconnected: inside.some((bot) => (deps.asks?.(bot.id) ?? 0) > 0),
      coordinator: unit.coordinatorId !== undefined, resource: unit.work?.resource,
    }, unit.assembling === true) : [];
    nodes.push({
      id, kind: "unit", name: unit.name, ...(unit.assembling ? { state: "assembling" } : unit.manages && deps.holds.groupPause(unit.id).paused ? { state: "paused" } : {}),
      ...(missing.length ? { warnings: missing } : {}),
      can: [
        ...needs("org.manage", ["create_group", "change_group", "archive_group"]),
        ...["add_person", "remove_person", "set_coordinator", "set_group_context", "set_group_defaults", ...(unit.assembling ? ["activate_unit"] : []), ...(unit.work ? ["set_group_work"] : []), "pause"].map((op) => action(op, unit.manages, "manages-group")),
        // For the screen to open the form of a new person: no operation has this name.
        ...needs("people.manage", ["new_person"]),
        action("release_resource", releases, "connectors.manage"),
        // The other end of `move_bot`, for the screen to light where a bot may go: no operation has this name.
        action("receive_bot", everyBot || unit.manages, "manages-group"),
        action("arrange", structure || answers(unit.id), "org.manage"),
      ],
    });
    places.push({ node: id, parent: unit.parentId !== null && byId.has(unit.parentId) ? nodeId("unit", unit.parentId) : STUDIO_ROOT });
    for (const one of unit.people ?? []) places.push({ node: addPerson(one.id, one.name, one.active), parent: id, role: one.role });
  }
  if (me) {
    const node = nodeId("person", personKeyOf(me.id));
    if (!people.has(node)) places.push({ node: addPerson(me.id, me.name, true), parent: STUDIO_ROOT });
  }

  const held = new Set(deps.holds.heldBots());
  /** Security: that its group was never activated is for who manages that group; to anyone else the bot is paused. */
  const stateOf = (botId: string) => (byId.get(deps.holds.assemblingOf(botId) ?? "")?.assembling ? "assembling" : "paused");
  for (const bot of deps.bots()) {
    if (bot.hidden || !visible.bot(bot.id)) continue;
    const id = nodeId("bot", bot.id), owner = nodeId("person", defaultBotPerson(bot)), personal = Boolean(bot.defaultBot);
    const group = visible.groupOf(bot.id), unitId = group !== undefined && byId.has(group) ? group : undefined;
    const manages = everyBot || visible.responsibleFor(bot.id);
    // Where it goes is judged when it is dropped: here, whether it may leave where it is.
    const moves = mayMoveBot({ everyBot, managesBot: manages, managesUnit: (one) => byId.get(one)?.manages === true }, unitId ?? null, unitId ?? null);
    nodes.push({
      id, kind: "bot", name: bot.name, ...(held.has(bot.id) ? { state: stateOf(bot.id) } : {}),
      can: [
        personal ? action("move_bot", false, "personal") : action("move_bot", moves, unitId === undefined ? "bots.manage" : "manages-bot"),
        action("set_bot_servers", visible.level(bot.id) === "edit", "manages-bot"),
        // What only who manages it may set, for the screen to open those fields: no operation has this name.
        action("manage_bot", manages, "manages-bot"),
        action("release_resource", releases, "connectors.manage"),
        action("pause", holds("server.manage"), "server.manage"),
        ...(personal ? [] : [action("arrange", structure || answers(unitId), "org.manage")]),
      ],
    });
    const role = unitId !== undefined && visible.leadsOf(unitId).includes(bot.id) ? { role: "coordinator" } : {};
    places.push({ node: id, parent: personal ? (people.has(owner) ? owner : STUDIO_ROOT) : unitId === undefined ? STUDIO_ROOT : nodeId("unit", unitId), ...role });
  }
  // Whom each resource bot turns to: a place, not a line, since it gives no permission. It comes last because nothing hangs
  // from it: the reader keeps the place their own bot is under.
  const drawn = new Set(nodes.map((node) => node.id)), turned = new Set<string>();
  for (const { work } of units) {
    if (!work?.turnsTo || work.bot === null) continue;
    const parent = nodeId("bot", work.bot), node = nodeId("person", personKeyOf(work.turnsTo.id));
    if (!drawn.has(parent) || turned.has(`${parent} ${node}`)) continue;
    turned.add(`${parent} ${node}`);
    places.push({ node: addPerson(work.turnsTo.id, work.turnsTo.name, true), parent, role: "resource" });
  }
  return { root: STUDIO_ROOT, nodes: [...nodes, ...people.values()], places };
}
