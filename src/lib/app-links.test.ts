import { afterEach, describe, expect, it, vi } from "vitest";

import { openExternalLink, safeHttpUrl, teamAdminPage, teamPeoplePage } from "./app-links";

describe("safeHttpUrl", () => {
  it("answers only a web address, so a server cannot hand the page a javascript: link", () => {
    expect(safeHttpUrl("https://example.com/key")).toBe("https://example.com/key");
    expect(safeHttpUrl("http://127.0.0.1:4100/api/published-pages/x/")).toBe("http://127.0.0.1:4100/api/published-pages/x/");
    for (const refused of ["javascript:alert(1)", "data:text/html,<script></script>", "mailto:a@b.c", "//evil.example", "not a url", ""]) {
      expect(safeHttpUrl(refused)).toBeNull();
    }
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("a link the server supplies", () => {
  it("is not built from a Cloud address that is not a web address", () => {
    for (const cloudPage of ["javascript:alert(1)", "data:text/html,<script></script>", "not a url"]) {
      expect(teamPeoplePage({ id: "team-1", cloudPage })).toBeNull();
      expect(teamAdminPage({ id: "team-1", cloudPage })).toBeNull();
    }
    expect(teamPeoplePage({ id: "team 1", cloudPage: "https://cloud.example/cloud/" })).toBe("https://cloud.example/cloud/team/team%201/people?do=invite");
    expect(teamAdminPage({ id: "team-1", cloudPage: "https://cloud.example/cloud" })).toBe("https://cloud.example/cloud/team/team-1");
  });

  it("is not handed to window.open in a browser unless it is a web address, an email draft or a note", async () => {
    const opened = vi.fn();
    vi.stubGlobal("window", { open: opened, location: { href: "http://127.0.0.1:4100/chat" } });

    await openExternalLink("javascript:alert(1)");
    await openExternalLink("data:text/html,<script></script>");
    await openExternalLink(" javascript:alert(1)");
    await openExternalLink("https://example.com/key");
    await openExternalLink("/api/published-pages/x/");
    await openExternalLink("mailto:a@b.c");

    expect(opened.mock.calls.map(([url]) => url)).toEqual(["https://example.com/key", "http://127.0.0.1:4100/api/published-pages/x/", "mailto:a@b.c"]);
    expect(opened).toHaveBeenCalledWith("https://example.com/key", "_blank", "noopener,noreferrer");
  });
});
