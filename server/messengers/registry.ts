import { safeFetch, type SafeFetch } from "../safe-fetch.ts";
import { KIND, undeclared } from "./abilities.ts";
import type { MessengerDriver } from "./driver.ts";
import { simulated } from "./drivers/simulated.ts";
import { createTelegram } from "./drivers/telegram.ts";
import { createWhatsAppQr } from "./drivers/whatsapp-qr.ts";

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

/** Telegram in groups. Off as shipped: groups in every install is for the user to say (P9b of 2026-12-27-94). The version
 *  for the real proof of groups turns it on here, and nowhere else. */
export const TELEGRAM_GROUPS = false;
export const telegram = (groups: boolean, fetch: SafeFetch = safeFetch) => createTelegram({ fetch, groups });

/** WhatsApp by QR code in groups. Off as shipped: it keeps what third parties write, as with Telegram (answer 5 of 31/12). */
export const WHATSAPP_GROUPS = false;
export const whatsappQr = (groups: boolean, more: Parameters<typeof createWhatsAppQr>[0] = {}) => createWhatsAppQr({ ...more, groups });

export const { kinds, driverOf } = createRegistry([simulated, telegram(TELEGRAM_GROUPS), whatsappQr(WHATSAPP_GROUPS)]);
