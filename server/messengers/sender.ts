// Who wrote, as the server keeps them: sealed, and tied to one row.
import type { Sender } from "./driver.ts";
import type { Seal, SealPurpose } from "./seal.ts";

const NAME_MAX = 80;

/** Security: anyone chooses their own name at the service, so it cannot break a line or turn the text around it. */
export const shownName = (name: string): string => [...name.replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").trim()].slice(0, NAME_MAX).join("");

/** `said`: the name is the one a person here gave them, until the service tells another: who asked for a message, or an
 * administrator who registered them. */
export type KeptSender = Sender & { said?: "order" | "admin" };

export function sealSender(seal: Pick<Seal, "seal">, purpose: SealPurpose, row: string, sender: KeptSender): Uint8Array {
  const name = sender.name === undefined ? "" : shownName(sender.name);
  return seal.seal(purpose, row, JSON.stringify({ id: sender.id, ...(sender.passing ? { passing: true } : {}), ...(sender.phone ? { phone: sender.phone } : {}), ...(name ? { name, ...(sender.said ? { said: sender.said } : {}) } : {}) }));
}

export function openSender(seal: Pick<Seal, "open">, purpose: SealPurpose, row: string, sealed: Uint8Array): KeptSender | null {
  const opened = seal.open(purpose, row, sealed);
  return opened && JSON.parse(opened.toString("utf8")) as KeptSender;
}
