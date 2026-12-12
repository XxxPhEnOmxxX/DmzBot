import { beforeEach, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import { accountLine } from "./account-summary";

beforeEach(() => setLocale("en"));

it("says who the page belongs to without an account: this device, or the server a browser signed in to", () => {
  expect(accountLine({ browser: false, place: "croissant.home.arpa" })).toBe("On this device");
  expect(accountLine({ browser: true, place: "croissant.home.arpa" })).toContain("croissant.home.arpa");
});
