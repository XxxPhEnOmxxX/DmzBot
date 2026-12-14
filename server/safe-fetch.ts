// The fixed blocks of server mode (DMZ_MODE=server): an agent, and a fetch the server makes for content from outside,
// never reaches this machine, a private network, a link-local address, a cloud's metadata service or a reserved address,
// whatever a policy, a switch or an allow-list says.
import type { BlockList } from "node:net";

import { addressClass, ownAddresses } from "../electron/egress-addresses.mjs";

/** Whether `address` is closed by the fixed blocks: anything but a public address that is not this machine's own.
 * IPv4-mapped, NAT64 and 6to4 addresses are judged by the IPv4 address they carry; a name is never an address. */
export function isFixedBlock(address: string, own: BlockList = ownAddresses()): boolean {
  return addressClass(address, own) !== "public";
}
