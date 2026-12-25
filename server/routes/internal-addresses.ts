// The exact internal addresses released in server mode (ADR 0012, 5.5), for whoever holds agents.network:
//   GET    /api/agent-addresses                              → { entries: [{ use, address, addresses }] }
// `use` is one of the lists in shared/internal-addresses.ts.
//   POST   /api/agent-addresses   { use, address }           → added, resolved now
//   PUT    /api/agent-addresses   { use, previous, address } → changed; the same address is checked again
//   DELETE /api/agent-addresses   { use, address }           → removed
// Every change is a line of the Audit log.
import { z } from "zod";

import { suggestedAddresses } from "../address-suggestions.ts";
import { personKey } from "../person-key.ts";
import { ADDRESS_USES, addressText, checkInternalAddress, parseInternalAddress, type AddressUse, type CheckDeps, type InternalAddress } from "../internal-addresses.ts";
import { may } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const MAX_ENTRIES = 64;

export type AddressAuditEvent = "agents.address-added" | "agents.address-changed" | "agents.address-removed";

export interface InternalAddressRouteDeps extends CheckDeps {
  entries(): readonly InternalAddress[];
  save(next: InternalAddress[]): void;
  record(actor: string, event: AddressAuditEvent, details: Record<string, string>): void;
  /** A list changed: what the old one opened is closed. */
  changed(): void;
}

const bodySchema = z.object({ use: z.enum(ADDRESS_USES), address: z.string().max(300), previous: z.string().max(300).optional() }).strict();

/** The saved lists: what the screen's route and the mcp_server tool change, each change a line of the Audit log. */
export function createAddressList(deps: InternalAddressRouteDeps) {
  const indexOf = (list: readonly InternalAddress[], use: AddressUse, text: string) => {
    const parsed = parseInternalAddress(text);
    return parsed ? list.findIndex((entry) => entry.use === use && addressText(entry) === addressText(parsed)) : -1;
  };
  const done = (next: InternalAddress[], actor: string, event: AddressAuditEvent, use: AddressUse, details: Record<string, string>) => {
    deps.save(next);
    deps.record(actor, event, { list: use, ...details });
    deps.changed();
  };
  return {
    check: (use: AddressUse, address: string) => checkInternalAddress(use, address, deps),
    has: (use: AddressUse, address: string) => indexOf(deps.entries(), use, address) >= 0,
    /** Saves a checked entry, in `previous`'s place when given. */
    put(actor: string, entry: InternalAddress, previous?: string): "done" | "missing" | "exists" | "tooMany" {
      const { use } = entry;
      // Read after the lookup, so a change made while it ran is kept.
      const list = deps.entries();
      const replaced = previous === undefined ? -1 : indexOf(list, use, previous);
      if (previous !== undefined && replaced < 0) return "missing";
      const text = addressText(entry);
      const same = indexOf(list, use, text);
      if (same >= 0 && same !== replaced) return "exists";
      if (replaced >= 0) {
        done(list.map((each, index) => (index === replaced ? entry : each)), actor, "agents.address-changed", use, { address: text, previous: addressText(list[replaced]!) });
        return "done";
      }
      if (list.length >= MAX_ENTRIES) return "tooMany";
      done([...list, entry], actor, "agents.address-added", use, { address: text });
      return "done";
    },
    remove(actor: string, use: AddressUse, address: string): boolean {
      const at = indexOf(deps.entries(), use, address);
      if (at < 0) return false;
      const gone = addressText(deps.entries()[at]!);
      done(deps.entries().filter((_, index) => index !== at), actor, "agents.address-removed", use, { address: gone });
      return true;
    },
  };
}
export type AddressList = ReturnType<typeof createAddressList>;

export function createInternalAddressRoutes(deps: InternalAddressRouteDeps): RouteHandler {
  const view = () => ({ entries: deps.entries().map((entry) => ({ use: entry.use, address: addressText(entry), addresses: entry.addresses })) });
  const list = createAddressList(deps);
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/agent-addresses") return PASS;
    const actor = auth.kind === "session" && !auth.session.token ? auth.session.userId : undefined;
    if (!actor || !may(auth, "agents.network")) return json(res, 403, { ...userError("serverError.addresses.forbidden") });
    res.setHeader("Cache-Control", "no-store");
    if (method === "GET") {
      const suggested = auth.kind === "session" ? suggestedAddresses(personKey(auth.session)) : {};
      return json(res, 200, { ...view(), ...(Object.keys(suggested).length ? { suggested } : {}) });
    }
    if (method !== "POST" && method !== "PUT" && method !== "DELETE") return json(res, 405, { error: "method not allowed" });
    if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
    const body = bodySchema.safeParse(await readBody(req, 2_048));
    if (!body.success || (method === "PUT") !== (body.data.previous !== undefined)) return json(res, 400, { ...userError("serverError.addresses.invalid") });
    const { use, address, previous } = body.data;
    const missing = () => json(res, 404, { ...userError("serverError.addresses.missing") });
    if (method === "DELETE") return list.remove(actor, use, address) ? json(res, 200, view()) : missing();
    const checked = await list.check(use, address);
    if (!checked.ok) return json(res, 400, { ...userError(`serverError.addresses.${checked.reason}`) });
    const put = list.put(actor, checked.entry, previous);
    if (put === "missing") return missing();
    if (put === "exists") return json(res, 409, { ...userError("serverError.addresses.exists") });
    if (put === "tooMany") return json(res, 400, { ...userError("serverError.addresses.tooMany") });
    return json(res, 200, view());
  };
}
