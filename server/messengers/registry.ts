import { KIND, undeclared } from "./abilities.ts";
import type { MessengerDriver } from "./driver.ts";
import { simulated } from "./drivers/simulated.ts";

/** Throws at once over a connection that leaves something undeclared: the core decides by the declaration alone. */
export function createRegistry(drivers: readonly MessengerDriver[]) {
  const byKind = new Map<string, MessengerDriver>();
  for (const driver of drivers) {
    const { kind, can, setup, calls } = driver;
    if (!KIND.test(kind)) throw new Error(`"${kind}" is not a kind of connection: small letters and dashes.`);
    if (byKind.has(kind)) throw new Error(`There are two connections of the kind ${kind}.`);
    const missing = undeclared(can);
    if (missing) throw new Error(`The connection ${kind} does not declare ${missing}.`);
    if (can.needsPublicAddress && !calls) throw new Error(`The connection ${kind} is called by its service, and does not say how a call is proven.`);
    const names = setup.map(({ name }) => name), twice = names.find((name, at) => names.indexOf(name) !== at);
    if (twice) throw new Error(`The connection ${kind} asks for ${twice} twice.`);
    byKind.set(kind, driver);
  }
  return { kinds: [...byKind.keys()] as readonly string[], driverOf: (kind: string): MessengerDriver | null => byKind.get(kind) ?? null };
}

// One more connection is ready, and left out until the disk of the server that runs it is checked (U3 of 2026-12-27-94).
// registry.test.ts mounts its line, and fails if it enters here before that.
export const { kinds, driverOf } = createRegistry([simulated]);
