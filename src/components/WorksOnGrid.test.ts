import { describe, expect, it } from "vitest";
import { browserCapabilities } from "@/lib/browser-capabilities";
import { t } from "@/lib/i18n";
import { worksOnChoices, worksOnHintKey, worksOnSelected } from "./WorksOnGrid";

const web = browserCapabilities();

describe("the Works on cards in a browser", () => {
  it("offers no card for a computer of the person's own", () => {
    expect(worksOnChoices(web).map(([mode]) => mode)).toEqual([null, "cloud", "vm", "browser", "off"]);
  });

  it("says where the bot works, without sending the person to another app", () => {
    expect(t(worksOnHintKey(null, web))).toBe("Choose where this bot works.");
    expect(t(worksOnHintKey({ cloudHome: true }, web))).toMatch(/It can also use your computer whenever .+ is open on it\.$/);
  });

  it("checks Auto for a bot with no setting and the named card otherwise", () => {
    expect(worksOnSelected(null, undefined)).toBe(true);
    expect(worksOnSelected("browser", "browser")).toBe(true);
    expect(worksOnSelected(null, "off")).toBe(false);
  });
});
