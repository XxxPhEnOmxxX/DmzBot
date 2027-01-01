import { describe, expect, it } from "vitest";

import english from "../../src/locales/en.json" with { type: "json" };
import { safeFetch } from "../safe-fetch.ts";
import type { MessengerDriver } from "./driver.ts";
import { simulated } from "./drivers/simulated.ts";
import { createWhatsAppOfficial } from "./drivers/whatsapp-official.ts";
import { createRegistry, driverOf, kinds, telegram, TELEGRAM_GROUPS, whatsappQr, WHATSAPP_GROUPS } from "./registry.ts";
import { PROFILES } from "./testing/profiles.ts";

const driver = (more: Partial<MessengerDriver> = {}): MessengerDriver => ({
  kind: "some-service", can: PROFILES.free, setup: [], identitySpace: () => "some-service", link: () => null, open: () => Promise.reject(new Error("not here")), ...more,
});

describe("the registry of connections", () => {
  it("finds a connection by its kind, and says when there is none", () => {
    const one = driver();
    expect(createRegistry([one]).driverOf("some-service")).toBe(one);
    expect(createRegistry([one]).driverOf("other")).toBeNull();
    expect(createRegistry([one]).kinds).toEqual(["some-service"]);
    expect(driverOf("simulated")?.kind).toBe("simulated");
    expect(driverOf("constructor")).toBeNull();
  });

  // Telegram's terms ask for data encrypted at rest, and nothing else in the product keeps a contact from outside off a
  // disk that is not: whoever runs the server checks its disk before the first such channel (U3 of 2026-12-27-94).
  it("ships with Telegram, and with its groups off", () => {
    expect(kinds).toEqual(["simulated", "telegram", "whatsapp-qr"]);
    expect(TELEGRAM_GROUPS).toBe(false);
    expect(driverOf("telegram")?.can.groups).toBe("none");
    expect(driverOf("telegram")?.can.tellsNewcomers).not.toBe(true);
  });

  it("has Telegram take part in groups only when the line says so", () => {
    expect(telegram(true).can).toMatchObject({ groups: "existing", tellsNewcomers: true });
    expect(telegram(false).can.groups).toBe("none");
  });

  it("ships with WhatsApp by QR code, and with its groups off", () => {
    expect(WHATSAPP_GROUPS).toBe(false);
    expect(driverOf("whatsapp-qr")?.can.groups).toBe("none");
    expect(whatsappQr(true).can.groups).toBe("existing");
  });

  // The official WhatsApp mode enters the registry with the real proof (P15 of 2026-12-27-98), with the user present.
  it("ships without the official WhatsApp mode, whose line is ready", () => {
    expect(kinds).not.toContain("whatsapp-official");
    expect(createRegistry([simulated, createWhatsAppOfficial({ fetch: safeFetch })]).kinds).toEqual(["simulated", "whatsapp-official"]);
  });

  // The QR Code warning names the official API as the way out only once that kind is offered (spec of 2026-12-27-95).
  it("points the warning of the QR Code mode at the official API exactly when that kind is offered", () => {
    expect(english["messengers.kind.whatsapp-qr.risk"].includes("official API")).toBe(driverOf("whatsapp-official") !== null);
  });

  it("refuses one the service calls that cannot tell its calls from anyone else's", () => {
    const can = { ...PROFILES.free, needsPublicAddress: true }, calls = { mayRead: () => false, proves: () => null };
    expect(() => createRegistry([driver({ can })])).toThrow("The connection some-service is called by its service, and does not say how a call is proven.");
    expect(createRegistry([driver({ can, calls })]).kinds).toEqual(["some-service"]);
  });

  it("refuses one that leaves an ability undeclared, and names it", () => {
    const { sameIdOnRetry: _left, ...can } = PROFILES.free;
    expect(() => createRegistry([driver({ can: can as unknown as MessengerDriver["can"] })])).toThrow("The connection some-service does not declare sameIdOnRetry.");
  });

  it("refuses two of one kind, a kind that is not a plain name, and two fields of one name", () => {
    expect(() => createRegistry([driver(), driver()])).toThrow("two connections of the kind some-service");
    expect(() => createRegistry([driver({ kind: "Some Service" })])).toThrow("is not a kind");
    expect(() => createRegistry([driver({ setup: [{ name: "token", secret: true }, { name: "token", secret: false }] })])).toThrow("asks for token twice");
  });
});
