import { useIdentity } from "@/identity/use-identity";
import { effectivePermissions } from "../../shared/identity/permissions";

/** What offering a phone depends on: a server in server mode pairs none, and there the Devices page is only for who
 * manages the server. The local mode always has both. */
export interface PairingPlace { server: boolean; devices: boolean }

export function usePairingPlace(): PairingPlace {
  const state = useIdentity();
  if (state.status !== "server") return { server: false, devices: true };
  return { server: true, devices: effectivePermissions(new Set(state.me.permissions)).has("server.manage") };
}
