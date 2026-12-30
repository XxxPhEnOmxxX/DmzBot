import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./TeamLibraryPanel.tsx", import.meta.url), "utf8");

describe("TeamLibraryPanel", () => {
  it("dims the app behind Templates without a full-window backdrop blur", () => {
    // Without a GPU (software rendering) a full-window blur is redrawn on every frame, so the page lags while it is open.
    const overlay = source.match(/className="(fixed inset-0 [^"]*)"/)?.[1];
    expect(overlay).toContain("bg-black/55");
    expect(source).not.toMatch(/backdrop-blur|backdrop-filter|backdropFilter/);
  });

  it("is one gallery: no tabs, and no import, scout, share or backup inside it", () => {
    expect(source).not.toMatch(/role="tab(list)?"/);
    expect(source).not.toMatch(/teams\/scout|team-library\/github|ShareTeamDialog|dmzbot\.backup|type="file"/);
  });

  it("shows community templates as cards with every bot's face, and adds every one of them through Import", () => {
    expect(source).toContain("<TeamCatalogCard");
    expect(source).not.toContain("TeamGlyph");
    // One way in, so an older team's file never becomes a department either and shows its brief before it is written.
    expect(source).toMatch(/link \? \{ url: link \} : olderTeamSource\(/);
    expect(source).toMatch(/addImport\(from, dispatch, agreedOf\(pending\?\.team, agreed, pending\?\.needs\)\)/);
    expect(source).not.toMatch(/teams\/import|template-add/);
  });

  it("shows a team of the organization's library before adding it, and sends back only what was ticked", () => {
    expect(source).toContain('onAdd={(entry) => void (entry.kind === "team" ? loadOrgDetails(entry) : addOrgPackage(entry))}');
    expect(source).toContain("teamOfPackage(preview.document, preview.creates)");
    expect(source).toContain("body: JSON.stringify({ packageId: entry.packageId, ...agreedOf(pending?.team, agreed, pending?.needs) })");
  });

  it("with no library in this build, says so and links to no repository", () => {
    expect(source).toContain("const noLibrary = catalog?.repositoryUrl === null;");
    expect(source).toMatch(/\{!pending && catalog\?\.repositoryUrl && \(/);
    expect(source).toContain('t("templates.noLibrary")');
  });
});
