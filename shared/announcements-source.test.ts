import { describe, expect, it } from "vitest";

import { ANNOUNCEMENT_IMAGE_PREFIX, ANNOUNCEMENTS_URL, isAnnouncementImageUrl } from "./announcements.ts";
import { ANNOUNCEMENTS_SOURCE } from "./announcements-source.ts";
import { PROMPTS_URL } from "./prompts-flag.ts";
import { RELEASES_URL } from "./release-notes.ts";

describe("where this build reads the announcements folder", () => {
  it("is nowhere: no cards, release notes or prompts switch to download, and no picture is accepted", () => {
    expect(ANNOUNCEMENTS_SOURCE).toBeNull();
    expect([ANNOUNCEMENTS_URL, PROMPTS_URL, RELEASES_URL, ANNOUNCEMENT_IMAGE_PREFIX]).toEqual([null, null, null, null]);
    expect(isAnnouncementImageUrl("https://raw.githubusercontent.com/acme/app/main/announcements/images/phone.png")).toBe(false);
  });
});
