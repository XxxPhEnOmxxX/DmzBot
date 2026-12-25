import type { RoomCreateResponse, RoomUpdateResponse, WireGroup } from "../../shared/wire.ts";
import { validateBotCwd } from "../bot-cwd.ts";
import { personKey } from "../person-key.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import { NO_SUCH_DEPARTMENT, type RoomAdmission } from "../default-groups.ts";
import { NO_SUCH_CONVERSATION } from "../host/team-private.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { GroupDefaultResponder, GroupRecord, Store } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface GroupRouteDeps {
  store: Pick<Store, "bot" | "group" | "messagesFor" | "patchGroup" | "sections">;
  /** A member may only put bots they can see in a room. */
  visibleFor(auth: RequestAuth): VisibleSet;
  createChannel(value: unknown): GroupRecord;
  publicGroupState(record: GroupRecord): WireGroup;
  /** A room as this person has read it (a Team Cloud); the room itself anywhere else. */
  groupFor?(auth: RequestAuth, group: WireGroup): WireGroup;
  /** A Team Cloud: whether this person may open the department's own group (department-access.ts). */
  mayOpenDepartment?(auth: RequestAuth, section: string): boolean;
  /** Whether this person is of the group, or answers for it from above: who may open its room. */
  mayOpenUnit?(auth: RequestAuth, unitId: string): boolean;
  ensureDefaultGroup?(target: { kind: "team" } | { kind: "department"; section: string } | { kind: "unit"; unitId: string }, admits: RoomAdmission): { group: GroupRecord; created: boolean } | { error: string; status: number };
  createCrossDepartmentGroup?(input: { sections: string[]; botIds?: string[]; name?: string; bulletin?: string }, admits: RoomAdmission): { group: GroupRecord } | { error: string; status: number };
}

/** A room's default responder from a request body; null when it is not one, or names a bot outside the room. */
export function checkedGroupResponder(value: unknown, memberIds: string[]): GroupDefaultResponder | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const responder = value as { kind?: unknown; botId?: unknown; fallbackBotId?: unknown };
  if (responder.kind === "everyone") return { kind: "everyone" };
  if (responder.kind === "mentions") return { kind: "mentions" };
  if (responder.kind === "auto") {
    if (responder.fallbackBotId === undefined || responder.fallbackBotId === null) return { kind: "auto" };
    return typeof responder.fallbackBotId === "string" && memberIds.includes(responder.fallbackBotId)
      ? { kind: "auto", fallbackBotId: responder.fallbackBotId }
      : null;
  }
  if (
    responder.kind === "member" &&
    typeof responder.botId === "string" &&
    memberIds.includes(responder.botId)
  ) {
    return { kind: "member", botId: responder.botId };
  }
  return null;
}

export function createGroupRoutes(deps: GroupRouteDeps): RouteHandler {
  const { store, createChannel, publicGroupState } = deps;
  return async ({ req, res, path, method, auth, json, readBody }) => {
    let m: RegExpMatchArray | null = null;
    const visible = deps.visibleFor(auth);
    const own = (group: WireGroup) => deps.groupFor?.(auth, group) ?? group;
    // Security: seeing a bot to manage it opens no room with it (ADR 0011). Asked once the body is here, as things then are.
    const unread = (ids: readonly unknown[]) => { const now = deps.visibleFor(auth); return ids.some((id) => typeof id === "string" && store.bot(id) && !now.reads(id)); };
    // Security: who created a room is read from the session, never from the body, and may delete it.
    const created = (group: GroupRecord): GroupRecord => (auth.kind === "session" && auth.principal
      ? store.patchGroup(group.id, { createdBy: personKey(auth.session) }) ?? group : group);
    if (method === "POST" && path === "/api/groups") {
      const body = await readBody(req);
      const hiddenMember = Array.isArray(body?.memberIds) ? body.memberIds.find((id: unknown) => typeof id === "string" && store.bot(id) && !visible.bot(id)) : undefined;
      if (hiddenMember) return json(res, 400, { error: `unknown channel member: ${String(hiddenMember)}` });
      if (Array.isArray(body?.memberIds) && unread(body.memberIds)) return json(res, 404, { error: NO_SUCH_CONVERSATION });
      const group = created(createChannel(body));
      return json(res, 201, { group: { ...own(publicGroupState(group)), messages: [] } } satisfies RoomCreateResponse);
    }
    if (method === "POST" && path === "/api/groups/default" && deps.ensureDefaultGroup) {
      const body = await readBody(req);
      const kind = body?.kind;
      if (kind !== "team" && kind !== "department" && kind !== "unit") {
        return json(res, 400, { error: "kind must be team, department or unit" });
      }
      if (kind === "unit") {
        const unitId = typeof body?.unitId === "string" ? body.unitId : "";
        if (!deps.mayOpenUnit?.(auth, unitId)) return json(res, 404, { error: "No such group" });
        const result = deps.ensureDefaultGroup({ kind: "unit", unitId }, (memberIds) => !unread(memberIds));
        if ("error" in result) return json(res, result.status, { error: result.error });
        return json(res, result.created ? 201 : 200, {
          group: { ...own(publicGroupState(result.group)), messages: store.messagesFor(result.group.threadId) },
          created: result.created,
        });
      }
      if (kind === "department") {
        const section = typeof body?.section === "string" ? body.section.trim() : "";
        if (!section) return json(res, 400, { error: "section is required for department default group" });
        if ((!visible.everything && !visible.sections(store.sections).includes(section)) || deps.mayOpenDepartment?.(auth, section) === false) {
          return json(res, NO_SUCH_DEPARTMENT.status, { error: NO_SUCH_DEPARTMENT.error });
        }
        const result = deps.ensureDefaultGroup({ kind: "department", section }, (memberIds, existing) => (!existing || deps.visibleFor(auth).group(existing.id)) && !unread(memberIds));
        if ("error" in result) return json(res, result.status, { error: result.error });
        return json(res, result.created ? 201 : 200, {
          group: { ...own(publicGroupState(result.group)), messages: store.messagesFor(result.group.threadId) },
          created: result.created,
        });
      }
      const result = deps.ensureDefaultGroup({ kind: "team" }, () => true);
      if ("error" in result) return json(res, result.status, { error: result.error });
      if (!visible.everything && !deps.visibleFor(auth).group(result.group.id)) {
        return json(res, 403, { error: "You do not have access to this team group" });
      }
      return json(res, result.created ? 201 : 200, {
        group: { ...own(publicGroupState(result.group)), messages: store.messagesFor(result.group.threadId) },
        created: result.created,
      });
    }
    if (method === "POST" && path === "/api/groups/cross-department" && deps.createCrossDepartmentGroup) {
      const body = await readBody(req);
      const sections = Array.isArray(body?.sections) ? body.sections.filter((s: unknown): s is string => typeof s === "string") : [];
      const botIds = Array.isArray(body?.botIds) ? body.botIds.filter((id: unknown): id is string => typeof id === "string") : undefined;
      if (botIds) {
        const hiddenMember = botIds.find((id: string) => store.bot(id) && !visible.bot(id));
        if (hiddenMember) return json(res, 400, { error: `unknown channel member: ${hiddenMember}` });
        if (unread(botIds)) return json(res, 404, { error: NO_SUCH_CONVERSATION });
      }
      if (!visible.everything) {
        const visibleSectionSet = new Set(visible.sections(store.sections));
        if (sections.some((section: string) => !visibleSectionSet.has(section.trim()))) {
          return json(res, 403, { error: "You can only coordinate departments you have access to" });
        }
      }
      const result = deps.createCrossDepartmentGroup({
        sections,
        botIds,
        name: typeof body?.name === "string" ? body.name : undefined,
        bulletin: typeof body?.bulletin === "string" ? body.bulletin : undefined,
      }, (memberIds) => !unread(memberIds));
      if ("error" in result) return json(res, result.status, { error: result.error });
      return json(res, 201, { group: { ...own(publicGroupState(created(result.group))), messages: [] } } satisfies RoomCreateResponse);
    }
    m = path.match(/^\/api\/groups\/([\w-]+)\/setup$/);
    if (m && method === "PATCH") {
      const group = store.group(m[1]);
      if (!group) return json(res, 404, { error: "no such room" });
      if (group.dm) return json(res, 400, { error: "direct-message channels do not have room setup" });
      const body = await readBody(req);
      if (body.action !== "complete" && body.action !== "skip") {
        return json(res, 400, { error: "action must be complete or skip" });
      }
      const settled = group.setupCompletedAt != null || group.setupSkippedAt != null;
      const talkedIn = store.messagesFor(group.threadId).length > 0;
      if (settled && (talkedIn || body.action === "skip")) {
        return json(res, 200, { group: own(publicGroupState(group)) } satisfies RoomUpdateResponse);
      }
      if (talkedIn) return json(res, 409, { error: "room setup must be finished before the first message" });

      const patch: Partial<Pick<GroupRecord, "cwd" | "defaultResponder" | "bulletin" | "setupCompletedAt" | "setupSkippedAt" | "responderChosen">> = {};
      if (body.action === "complete") {
        const checked = validateBotCwd(body.cwd ?? null);
        if (!checked.ok) return json(res, 400, { error: checked.error });
        if (typeof body.bulletin !== "string") return json(res, 400, { error: "bulletin must be a string" });
        if (body.bulletin.length > 12_000) return json(res, 400, { error: "bulletin must be at most 12000 characters" });
        const responder = checkedGroupResponder(body.defaultResponder, group.memberIds);
        if (!responder) return json(res, 400, { error: "invalid default responder" });
        patch.cwd = checked.cwd ?? undefined;
        patch.defaultResponder = responder;
        patch.responderChosen = true;
        patch.bulletin = body.bulletin;
        patch.setupCompletedAt = group.setupCompletedAt ?? Date.now();
      } else {
        patch.setupSkippedAt = Date.now();
      }
      const updated = store.patchGroup(m[1], patch);
      if (!updated) return json(res, 404, { error: "no such room" });
      return json(res, 200, { group: own(publicGroupState(updated)) } satisfies RoomUpdateResponse);
    }
    return PASS;
  };
}
