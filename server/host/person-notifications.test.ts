import { describe, expect, it, vi } from "vitest";

import type { NotificationLogEntry } from "../../shared/notification.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { personKeyOf } from "../person-key.ts";
import { createPersonNotificationListing } from "./person-notifications.ts";

const ana = personKeyOf("ana");
const entry = (kind: string, threadId = "hers") => ({ id: kind, kind, botId: "b", botName: "B", threadId, title: "", body: "", at: 1, read: false }) as NotificationLogEntry;

function listingWith(permissions: Permission[] | null, reaches = () => true) {
  const visibleTo = vi.fn(() => ({ hides: (threadId: string) => threadId !== "hers" }));
  const asked = vi.fn(reaches);
  const listing = createPersonNotificationListing({
    people: {
      byKey: (key) => (key === ana ? { key, id: "ana", name: "Ana", email: "ana@acme.test", state: "active" } : null),
      permissionsOf: () => permissions && new Set(permissions),
    }, visibleTo, reaches: asked });
  return { listing, visibleTo, asked };
}

describe("a person's notifications without a session", () => {
  it("shows what they see, with read marks of their own, and spend only with usage.manage", () => {
    const plain = listingWith([]).listing(ana)!;
    expect(plain.reader).toBe(ana);
    expect([entry("done"), entry("done", "someone-else"), entry("spend", "")].map(plain)).toEqual([true, false, false]);
    expect(listingWith(["usage.manage"]).listing(ana)!(entry("spend", ""))).toBe(true);
  });

  it("asks the app's own routing, as someone who manages bots only with the permission", () => {
    const manager = listingWith(["bots.manage"], () => false);
    expect(manager.listing(ana)!(entry("approval"))).toBe(false);
    expect(manager.asked).toHaveBeenCalledWith({ person: ana, admin: true }, entry("approval"));
    expect(manager.visibleTo).toHaveBeenCalledWith({ kind: "member", email: "ana@acme.test", person: ana, manages: true });
    const plain = listingWith([]);
    plain.listing(ana)!(entry("approval"));
    expect(plain.asked).toHaveBeenCalledWith({ person: ana, admin: false }, entry("approval"));
    expect(plain.visibleTo).toHaveBeenCalledWith({ kind: "member", email: "ana@acme.test", person: ana });
  });

  it("is nothing for someone unknown, inactive or without a profile", () => {
    expect(listingWith([]).listing(personKeyOf("nobody"))).toBeNull();
    expect(listingWith(null).listing(ana)).toBeNull();
  });
});
