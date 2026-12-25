// The released internal addresses wired to the server (ADR 0012, 5.5 to 5.7): the lists in config.json, DmzBot's own
// ports, the Audit log and the routes. Off server mode nothing is released and there are no routes.
import { resolveTarget } from "../browser/egress/gate.ts";
import { browserEgress, OwnListeners } from "../browser/egress/registry.ts";
import type { AppConfig } from "../config.ts";
import { setReleaseSource, type InternalAddress } from "../internal-addresses.ts";
import { setPostizReleaseConfig } from "../postiz/release.ts";
import { createAddressList, createInternalAddressRoutes, type AddressAuditEvent, type AddressList, type InternalAddressRouteDeps } from "../routes/internal-addresses.ts";
import type { RouteHandler } from "../routes/pass.ts";

export interface InternalAddressHostDeps {
  config(): { internalAddresses?: InternalAddress[] } & Pick<AppConfig, "mcpServers" | "postiz">;
  save(patch: { internalAddresses: InternalAddress[] }): void;
  record(entry: { actor: string; event: AddressAuditEvent; details: Record<string, string> }): void;
}

let list: AddressList | null = null;
/** The saved lists, for the mcp_server tool; null off server mode, where nothing is released. */
export const releasedAddressList = (): AddressList | null => list;

export function createInternalAddressHost(deps: InternalAddressHostDeps): RouteHandler[] {
  const listeners = new OwnListeners();
  const entries = () => deps.config().internalAddresses ?? [];
  const ownPort = (port: number) => listeners.has(port);
  setReleaseSource({ entries, ownPort });
  setPostizReleaseConfig(deps.config);
  const lists: InternalAddressRouteDeps = {
    entries,
    ownPort,
    resolve: resolveTarget,
    save: (internalAddresses) => deps.save({ internalAddresses }),
    record: (actor, event, details) => deps.record({ actor, event, details }),
    changed: () => browserEgress.dropConnections(),
  };
  list = createAddressList(lists);
  return [createInternalAddressRoutes(lists)];
}
