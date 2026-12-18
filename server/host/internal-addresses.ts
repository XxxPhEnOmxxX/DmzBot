// The released internal addresses wired to the server (ADR 0012, 5.5 to 5.7): the lists in config.json, DmzBot's own
// ports, the Audit log and the routes. Off server mode nothing is released and there are no routes.
import { resolveTarget } from "../browser/egress/gate.ts";
import { browserEgress, OwnListeners } from "../browser/egress/registry.ts";
import type { AppConfig } from "../config.ts";
import { setReleaseSource, type InternalAddress } from "../internal-addresses.ts";
import { setPostizReleaseConfig } from "../postiz/release.ts";
import { createInternalAddressRoutes, type AddressAuditEvent } from "../routes/internal-addresses.ts";
import type { RouteHandler } from "../routes/pass.ts";

export interface InternalAddressHostDeps {
  serverMode: boolean;
  config(): { internalAddresses?: InternalAddress[] } & Pick<AppConfig, "mcpServers" | "postiz">;
  save(patch: { internalAddresses: InternalAddress[] }): void;
  record(entry: { actor: string; event: AddressAuditEvent; details: Record<string, string> }): void;
}

export function createInternalAddressHost(deps: InternalAddressHostDeps): RouteHandler[] {
  if (!deps.serverMode) return [];
  const listeners = new OwnListeners("server");
  const entries = () => deps.config().internalAddresses ?? [];
  const ownPort = (port: number) => listeners.has(port);
  setReleaseSource({ entries, ownPort });
  setPostizReleaseConfig(deps.config);
  return [createInternalAddressRoutes({
    entries,
    ownPort,
    resolve: resolveTarget,
    save: (internalAddresses) => deps.save({ internalAddresses }),
    record: (actor, event, details) => deps.record({ actor, event, details }),
    changed: () => browserEgress.dropConnections(),
  })];
}
