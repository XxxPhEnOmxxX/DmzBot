// The channels people talk to bots through (2026-12-27-84): what they are and how they are doing, and what is not
// structure. Adding, linking and removing go by the Studio's operations (server/messengers/operations.ts).
//   GET    /api/messengers                                the channels this person sees, the rule of people's own, and
//                                                         for who administers them whether starts wait after a backup
//   GET    /api/messengers/kinds                          what each kind can do, the fields it asks for, and whether it can be added
//   GET    /api/messengers/<id>
//   POST   /api/messengers/<id>/connect                   { revision, fields } → the channel; a new credential goes whole
//   POST   /api/messengers/<id>/disconnect                { revision } → the channel
//   GET    /api/messengers/<id>/pairing                   { state, step }
//   GET    /api/messengers/<id>/templates                 to who manages it → { revision, templates }; else { count }
//   GET    /api/messengers/<id>/contacts                  ?after=<next> → { contacts, next }, the last to write first
//   GET    /api/messengers/<id>/starts                    ?after=<next> → { starts, next }, the newest first, to who manages it
//   POST   /api/messengers/<id>/contacts/<c>/block|unblock
//   POST   /api/messengers/<id>/contacts/<c>/bind         { person }
//   DELETE /api/messengers/<id>/contacts/<c>
//   DELETE /api/messengers/<id>/people/<person>           the person is linked there no more; by id or by key
//   POST   /api/messengers/<id>/invites                   { person, bot? } → { until }; by id or by key
//   POST   /api/messengers/<id>/simulate                  { as: "me" | "contact", name?, text } → { id, from }
// Security invariants: only a person's own session, never a script token or a turn; a channel out of the person's sight
// is answered like one that is not there; no answer has a credential, and only the contacts have a name or a phone's end.
import { z } from "zod";

import { presetOf, type GroupBot, type LinkTarget, type MessengerGroupView, type MessengerStartView, type MessengerTriggerView, type MessengerView, type MessengerContactsPage, type MessengerFoundGroups, type MessengerKindView, type MessengerList, type MessengerPairing } from "../../shared/messengers.ts";
import type { MessengerPeople } from "../identity/messenger-people.ts";
import { MessengerError, type MessengerChannel, type Messengers } from "../identity/messengers.ts";
import { permissionGaps } from "../messengers/abilities.ts";
import type { MessengerDb } from "../messengers/db.ts";
import type { DriverContext, MessengerDriver } from "../messengers/driver.ts";
import { groupTitle } from "../messengers/group-view.ts";
import { ruleOf, starts } from "../messengers/start-rule.ts";
import { listStarts } from "../messengers/start-list.ts";
import type { StartLimits } from "../messengers/starts.ts";
import type { Blocks } from "../messengers/blocks.ts";
import type { SimulatedDriver } from "../messengers/drivers/simulated.ts";
import { messengerRefusal } from "../messengers/refusal-lines.ts";
import type { createRegistry } from "../messengers/registry.ts";
import { settingFields } from "../messengers/secrets.ts";
import { viewOfTemplates, type TemplateCatalog } from "../messengers/templates.ts";
import { openSender } from "../messengers/sender.ts";
import type { Supervisor } from "../messengers/supervisor.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteContext, type RouteHandler } from "./pass.ts";

type Block = (channel: string, contact: string, why: "admin", by: string) => Promise<void> | void;

export interface MessengerRouteDeps {
  messengers: Pick<Messengers, "channel" | "channels" | "linksOf" | "linkFor" | "maySee" | "mayManage" | "administers" | "policy" | "connect" | "change" | "templatesOf">;
  connections: Pick<Supervisor, "connect" | "disconnect" | "stateOf" | "pairingOf" | "addressOf" | "accountNameOf">;
  registry: ReturnType<typeof createRegistry>;
  store: Pick<MessengerDb, "db" | "open" | "refOf">;
  blocks: Pick<Blocks, "standing">;
  groups: { botsFor(channel: string): GroupBot[]; views(channel: string, sees?: (person: string) => boolean): MessengerGroupView[]; /** Those the service lists and nothing is kept of. */ listed(channel: string): Promise<readonly { found: string; name?: string }[]> };
  /** What wakes the bot of a link, as this reader may see it. */
  triggers(link: string, reader: { id: string; manages: boolean; sees(person: string): boolean }): MessengerTriggerView[];
  templates: Pick<TemplateCatalog, "read">;
  /** Where the service of a channel calls this server; null while it could not. */
  callAt(channel: string): DriverContext["call"] | null;
  /** Whether a service could call this server at all. */
  publicAddress(): boolean;
  starting: { limits: Pick<StartLimits, "today" | "held">; heldAfterRestore(): boolean };
  /** On the database of the messengers' registry. */
  transaction<T>(work: () => T): T;
  people: Pick<MessengerPeople, "invite" | "personOf" | "unlinkFrom">;
  bindByHand(by: string, contact: string, person: string): void;
  block: Block;
  unblock: Block;
  forgetContact(by: string, contact: string): Promise<void> | void;
  names: { bot(id: string): string | null; person(id: string): string | null; /** By the key of the person. */ byKey(key: string): string | null };
  seesBot(auth: RequestAuth, botId: string): boolean;
  /** Who has this key, when the reader finds them on the map; null for anyone else and for a key of nobody. */
  personByKey(auth: RequestAuth, reader: string, key: string): string | null;
  language(person: string): string | undefined;
  /** The Studio's reading changed. */
  changed(): void;
}

const ONE = /^\/api\/messengers\/([\w-]{1,128})$/;
const READS = /^\/api\/messengers\/([\w-]{1,128})\/(pairing|contacts|starts|templates|groups|call-address)$/;
const ACTS = /^\/api\/messengers\/([\w-]{1,128})\/(connect|disconnect|invites|simulate)$/;
const CONTACT = /^\/api\/messengers\/([\w-]{1,128})\/contacts\/([\w-]{1,128})$/;
const PERSON = /^\/api\/messengers\/([\w-]{1,128})\/people\/([\w-]{1,128})$/;
const CONTACT_ACTS = /^\/api\/messengers\/([\w-]{1,128})\/contacts\/([\w-]{1,128})\/(block|unblock|bind)$/;

type Asked = { list: true } | { kinds: true } | { id: string; part?: string; contact?: string } | { unlink: string; id: string };

function askedOf(method: string, path: string): Asked | null {
  if (method === "GET") {
    if (path === "/api/messengers") return { list: true };
    if (path === "/api/messengers/kinds") return { kinds: true };
    const found = ONE.exec(path) ?? READS.exec(path);
    return found && { id: found[1]!, part: found[2] };
  }
  if (method === "POST") {
    const act = ACTS.exec(path), contact = CONTACT_ACTS.exec(path);
    return act ? { id: act[1]!, part: act[2] } : contact && { id: contact[1]!, contact: contact[2], part: contact[3] };
  }
  const person = method === "DELETE" ? PERSON.exec(path) : null;
  if (person) return { unlink: person[2]!, id: person[1]! };
  const gone = method === "DELETE" ? CONTACT.exec(path) : null;
  return gone && { id: gone[1]!, contact: gone[2], part: "delete" };
}
const PAGE = 100;
const CURSOR = /^(\d{1,16})\.([\w-]{1,128})$/;

const revision = z.number().int().positive();
const connectSchema = z.strictObject({ revision, fields: z.record(z.string().max(64), z.string().max(8_192)), accept: z.literal(true).optional() });
const disconnectSchema = z.strictObject({ revision });
const bindSchema = z.object({ person: z.string().min(1).max(128) });
const inviteSchema = z.object({ person: z.string().min(1).max(128), bot: z.string().min(1).max(128).optional() });
const simulateSchema = z.discriminatedUnion("as", [
  z.object({ as: z.literal("me"), text: z.string().min(1) }), z.object({ as: z.literal("contact"), name: z.string().trim().min(1).max(80), text: z.string().min(1) }),
]);

class Refused extends Error {
  readonly status: number;
  readonly code: string;
  readonly line: ServerLineKey;
  constructor(status: number, code: string, line: ServerLineKey) { super(code); this.status = status; this.code = code; this.line = line; }
}
const invalid = () => new Refused(400, "invalid", "server.messengers.refused.invalid");
const isSimulated = (driver: MessengerDriver | null): driver is SimulatedDriver => driver !== null && "service" in driver;

export function createMessengerRoutes(deps: MessengerRouteDeps): RouteHandler {
  const { messengers, connections, registry, store, blocks, people, names } = deps;
  /** A person is named by id or by the key the map carries. A key that resolves to nobody goes on as written, and so is
   * refused as anyone who is not there. */
  const named = (auth: RequestAuth, me: string, asked: string): string => (asked.startsWith("p_") ? deps.personByKey(auth, me, asked) ?? asked : asked);

  function viewOf(auth: RequestAuth, me: string, channel: MessengerChannel): MessengerView {
    const all = messengers.linksOf(channel.id), links = all.filter(({ to }) => !("bot" in to) || deps.seesBot(auth, to.bot));
    const state = connections.stateOf(channel.id), driver = registry.driverOf(channel.kind), manages = messengers.mayManage(me, channel.id);
    const target = (to: LinkTarget) => ("bot" in to ? { bot: to.bot, name: names.bot(to.bot) ?? "" } : { own: true as const });
    const seen = (bot: string) => deps.seesBot(auth, bot);
    // Security: seeing the channel is not seeing the people who answer for what is on it.
    const sees = (person: string) => deps.personByKey(auth, me, personKeyOf(person)) !== null;
    const groups = (reader?: (person: string) => boolean) => ({
      groupBots: deps.groups.botsFor(channel.id).filter(({ bot }) => seen(bot)),
      groups: deps.groups.views(channel.id, reader).map((group) => ({ ...group, bots: group.bots.filter(seen), tools: group.tools.filter(({ bot }) => seen(bot)), ...(group.bots.every(seen) ? {} : { hidden: true as const }) })),
    });
    // Who only answers for its unit is told what each group is and who answers for it, and nothing of how it is set up.
    const seenGroups = () => groups(sees).groups.map(({ id, name, state, mode, bots, responsible, hiddenResponsible, hidden, presenting }) => ({ id, name, state, mode, bots, responsible, ...(presenting ? { presenting } : {}), ...(hiddenResponsible ? { hiddenResponsible } : {}), ...(hidden ? { hidden } : {}) }));
    const author = () => {
      const name = names.person(channel.connectedBy ?? channel.createdBy);
      return name === null ? {} : channel.connectedBy === null ? { createdBy: name } : { connectedBy: name };
    };
    const address = manages ? connections.addressOf(channel.id) : null;
    const accountName = manages ? connections.accountNameOf(channel.id) : null;
    // What is owed to the service is said apart: it did not limit the account.
    const limited = state.is === "on" && state.limited && state.limited.why !== "payment" ? { until: state.limited.until } : null;
    return {
      ...(manages ? { ...groups(), ...author() } : { groups: seenGroups() }), ...(address === null ? {} : { address }), ...(accountName === null ? {} : { accountName }), ...(limited ? { limited } : {}),
      id: channel.id, kind: channel.kind, name: channel.name, place: channel.place, own: channel.owner !== null, on: channel.on, state: state.is, ...(state.is === "refused" ? { why: state.why } : {}),
      revision: channel.revision, manages, ...(manages ? { settings: channel.settings } : {}), gaps: driver ? permissionGaps(driver.can) : {}, hidden: links.length < all.length,
      links: links.map((link) => ({
        id: link.id, to: target(link.to), permissions: link.permissions, preset: presetOf(link.permissions), strangers: link.strangers, mandate: link.mandate,
        mandateBy: link.mandateBy !== null && sees(link.mandateBy) ? names.person(link.mandateBy) : null, start: starts(link.permissions) ? ruleOf(link) : null, startedToday: deps.starting.limits.today(link.id), startsHeld: deps.starting.limits.held(link.id), default: link.default, idleHours: link.idleHours, serves: !("bot" in link.to) || messengers.linkFor(channel.id, link.to.bot) !== null,
        triggers: deps.triggers(link.id, { id: me, manages, sees }),
      })),
    };
  }

  function contactsOf(channel: MessengerChannel, manages: boolean, after: string | null): MessengerContactsPage {
    const from = after === null ? null : CURSOR.exec(after);
    if (after !== null && !from) throw invalid();
    const at = from ? Number(from[1]) : Number.MAX_SAFE_INTEGER;
    const rows = store.db.prepare("SELECT id, ref, sealed, first_at, last_at, coalesce(last_at, first_at) AS seen FROM contacts WHERE channel = ? AND (seen < ? OR (seen = ? AND id > ?)) ORDER BY seen DESC, id LIMIT ?").all(channel.id, at, at, from?.[2] ?? "", PAGE + 1);
    const space = registry.driverOf(channel.kind)?.identitySpace(channel);
    const page = rows.slice(0, PAGE), last = page.at(-1);
    return {
      contacts: page.map((row) => {
        const sender = openSender(store, "contact", String(row.id), row.sealed as Uint8Array), person = space === undefined ? null : people.personOf(space, String(row.ref));
        const { asked, admin, byPhone } = blocks.standing(channel.id, String(row.id));
        return {
          id: String(row.id), name: sender?.name ?? null, ...(sender?.said === "order" ? { nameSaid: true as const } : {}), phoneEnd: sender?.phone?.slice(-4) ?? null, firstAt: Number(row.first_at), lastAt: row.last_at as number | null, linked: person !== null,
          // Who answers for a group is not told of people outside it.
          person: person !== null && manages ? { id: person, name: names.person(person) ?? "" } : null, blocked: [...(admin ? ["admin" as const] : []), ...(asked === null ? [] : ["asked" as const])], ...(byPhone ? { barredBy: "phone" as const } : {}),
        };
      }),
      next: rows.length > PAGE && last ? `${Number(last.seen)}.${String(last.id)}` : null,
    };
  }

  async function connect(me: string, channel: MessengerChannel, body: unknown): Promise<void> {
    const asked = connectSchema.safeParse(body);
    if (!asked.success) throw invalid();
    const { fields } = asked.data, driver = registry.driverOf(channel.kind);
    if (!driver) throw new MessengerError("kind");
    // Security: the screen asks it, and so does the server, since a call can be made without the screen.
    if (driver.risky && !asked.data.accept) throw new Refused(400, "risk", "server.messengers.refused.risk");
    const settings = settingFields(driver.setup, fields, channel.settings);
    // The connection refuses at once what it cannot open with, and then the registry keeps nothing.
    const opening = deps.transaction(() => {
      messengers.connect(me, channel.id, asked.data.revision, settings, Boolean(driver.risky));
      return connections.connect(channel.id, fields, me);
    });
    deps.changed();
    await opening;
  }

  function simulate(me: string, channel: MessengerChannel, body: unknown): { id: string; from: string } {
    const driver = registry.driverOf(channel.kind);
    if (!isSimulated(driver)) throw new Refused(400, "simulated", "server.messengers.refused.simulated");
    const asked = simulateSchema.safeParse(body);
    if (!asked.success || asked.data.text.length > driver.can.text.max) throw invalid();
    if (connections.stateOf(channel.id).is !== "on") throw new MessengerError("off");
    const { data } = asked, name = data.as === "me" ? names.person(me) : data.name, from = data.as === "me" ? `person:${me}` : `contact:${channel.id}:${data.name}`;
    // Security: a made-up contact may have been linked to someone since, and would speak as them.
    const space = driver.identitySpace(channel), person = people.personOf(space, store.refOf(space, from));
    if (person !== null && person !== me) throw new Refused(403, "other-person", "server.messengers.refused.otherPerson");
    const id = driver.service(channel.id).write({ is: "message", text: data.text, conversation: { id: from, kind: "direct" }, from: { id: from, ...(name ? { name } : {}) } });
    return { id, from };
  }

  async function answer({ url, auth, readBody, req }: RouteContext, me: string, asked: Asked): Promise<{ status: number; body: unknown }> {
    const ok = (body: unknown, status = 200) => ({ status, body });
    if ("list" in asked) return ok({ channels: messengers.channels().filter((one) => messengers.maySee(me, one.id)).map((one) => viewOf(auth, me, one)), policy: messengers.policy(), ...(messengers.administers(me) ? { startsHeld: deps.starting.heldAfterRestore() } : {}) } satisfies MessengerList);
    if ("kinds" in asked) {
      return ok({ kinds: registry.kinds.map((kind) => { const driver = registry.driverOf(kind)!; const reached = !driver.can.needsPublicAddress || deps.publicAddress(); return { kind, can: driver.can, gaps: permissionGaps(driver.can), fields: driver.setup, ...(driver.risky ? { risky: true as const } : {}), simulated: isSimulated(driver), available: reached, ...(reached ? {} : { why: "public-address" as const }) } satisfies MessengerKindView; }) });
    }
    // Not by the channel being in sight first: who only answers for its group is told the same as anyone.
    if ("unlink" in asked) {
      people.unlinkFrom(me, asked.id, named(auth, me, asked.unlink));
      return ok({ ok: true });
    }

    const { id, part, contact } = asked, channel = messengers.channel(id);
    if (!channel || !messengers.maySee(me, id)) throw new MessengerError("missing");
    const manages = messengers.mayManage(me, id), view = () => ok(viewOf(auth, me, messengers.channel(id) ?? channel));
    if (part === undefined) return view();
    if (part === "contacts") return ok(contactsOf(channel, manages, url.searchParams.get("after")));
    if (part === "templates") {
      // Who only sees the channel is told how many are on, and nothing of them.
      if (!manages) return ok({ count: messengers.templatesOf(id).length });
      const list = await deps.templates.read(id).catch((error: unknown) => { throw error instanceof MessengerError ? error : new Refused(502, "templates", "server.messengers.refused.templates"); });
      return ok({ revision: messengers.channel(id)!.revision, templates: viewOfTemplates(list, messengers.templatesOf(id)) });
    }
    if (!manages) throw new MessengerError("denied");
    if (part === "call-address") {
      if (!registry.driverOf(channel.kind)?.can.needsPublicAddress) throw new MessengerError("missing");
      const call = deps.callAt(id);
      if (!call) throw new MessengerError("address");
      // Security: with the code someone may point another account's calls here; it goes to who administers the channel alone.
      return ok({ url: call.url, token: call.token });
    }
    if (part === "groups") return ok({ groups: (await deps.groups.listed(id)).map(({ found, name }) => ({ found, name: groupTitle(name ?? null) })) } satisfies MessengerFoundGroups);
    if (part === "starts") {
      const botOfLink = (link: string) => { const to = messengers.linksOf(id).find((one) => one.id === link)?.to; return to && "bot" in to ? to.bot : null; };
      const listed = listStarts(store.db, id, url.searchParams.get("after"), { now: Date.now(), botOfLink });
      if (!listed) throw invalid();
      return ok({ ...listed, starts: listed.starts.map((one): MessengerStartView => ({
        ...one, bot: one.bot !== null && deps.seesBot(auth, one.bot) ? { id: one.bot, name: names.bot(one.bot) ?? "" } : null, // Security: a name goes only to who finds its person on the map; managing the channel is not that.
        by: one.by !== null && deps.personByKey(auth, me, one.by) !== null ? names.byKey(one.by) : null,
      })) });
    }
    if (part === "pairing") return ok({ state: connections.stateOf(id).is, step: connections.pairingOf(id, me) } satisfies MessengerPairing);

    if (contact !== undefined) {
      if (!store.db.prepare("SELECT 1 FROM contacts WHERE id = ? AND channel = ?").get(contact, id)) throw new MessengerError("missing");
      if (part === "block") await deps.block(id, contact, "admin", me);
      else if (part === "unblock") await deps.unblock(id, contact, "admin", me);
      else if (part === "delete") await deps.forgetContact(me, contact);
      else {
        const body = bindSchema.safeParse(await readBody(req));
        if (!body.success) throw invalid();
        deps.bindByHand(me, contact, body.data.person);
      }
      return ok({ ok: true });
    }

    const body = await readBody(req);
    if (part === "simulate") return ok(simulate(me, channel, body), 201);
    if (part === "invites") {
      const wanted = inviteSchema.safeParse(body);
      if (!wanted.success) throw invalid();
      const { person, bot } = wanted.data;
      if (bot !== undefined && !deps.seesBot(auth, bot)) throw new MessengerError("target");
      return ok(await people.invite(me, named(auth, me, person), id, bot), 201);
    }
    if (part === "connect") await connect(me, channel, body);
    else {
      const wanted = disconnectSchema.safeParse(body);
      if (!wanted.success) throw invalid();
      messengers.change(me, id, wanted.data.revision, { on: false });
      deps.changed();
      await connections.disconnect(id);
    }
    return view();
  }

  return async (ctx) => {
    const { res, path, method, auth, json } = ctx, asked = askedOf(method, path);
    if (!asked) return PASS;
    if (auth.kind !== "session" || auth.session.token || !auth.session.userId) return json(res, 403, userError("serverError.identity.forbidden"));
    const me = auth.session.userId;
    res.setHeader("cache-control", "no-store");
    try {
      const done = await answer(ctx, me, asked);
      return json(res, done.status, done.body);
    } catch (error) {
      const refused = error instanceof Refused ? error : messengerRefusal(error);
      if (!refused) throw error;
      const field = "field" in refused ? refused.field : undefined;
      return json(res, refused.status, { error: serverLine(deps.language(me), refused.line, field === undefined ? undefined : { field }), code: refused.code, ...(field === undefined ? {} : { field }) });
    }
  };
}
