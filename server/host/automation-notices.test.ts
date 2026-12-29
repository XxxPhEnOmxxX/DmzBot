// Who hears that automations were paused, and what the Audit page records (host/automation-notices.ts).
import { describe, expect, it } from "vitest";

import { createAutomationReport, type AutomationEvent } from "./automation-notices.ts";

const OWNER = "p_owner", DIEGO = "p_diego", ANA = "p_ana", GONE = "p_gone";
function setup(homes: Record<string, string> = {}) {
  const delivered: { to: string; text: string; from: { name: string; botId?: string } }[] = [];
  const audit: { actor: string; event: string; target?: string; details?: Record<string, unknown> }[] = [];
  const names: Record<string, string> = { [OWNER]: "Owner", [DIEGO]: "Diego", [ANA]: "Ana", [GONE]: "Gone" };
  const report = createAutomationReport({
    people: { managersOfBots: () => [OWNER, ANA], isActive: (key) => key !== GONE, byKey: (key) => ({ id: `id-${names[key]}`, name: names[key]! }) },
    audit: (entry) => audit.push(entry), deliver: (to, delivery) => delivered.push({ to, ...delivery }),
    language: () => "en", homeOf: (_kind, id) => homes[id] ?? null,
  });
  return { report, delivered, audit, to: (person: string) => delivered.filter((one) => one.to === person).map((one) => one.text) };
}
const item = (id: string, name: string, extra: Partial<AutomationEvent["items"][number]> = {}) =>
  ({ kind: "routine" as const, id, name, botId: "bot", author: DIEGO, reason: "author-inactive" as const, ...extra });

describe("the notice of paused automations", () => {
  it("is one notice for several paused at once, to those who manage bots and to the author", () => {
    const { report, delivered, to, audit } = setup();
    report({ type: "paused", items: [item("1", "Morning"), item("2", "Evening")] });
    expect(delivered.map((one) => one.to).sort()).toEqual([ANA, DIEGO, OWNER].sort());
    expect(to(ANA)).toEqual([expect.stringContaining("Morning, Evening")]);
    expect(audit).toEqual([1, 2].map((n) => ({ actor: "system", event: "agents.work-paused", target: "id-Diego", details: { kind: "routine", item: String(n), reason: "author-inactive" } })));
  });

  it("names nothing of another person's private routine", () => {
    const { report, to, delivered } = setup({ 1: DIEGO });
    report({ type: "paused", items: [item("1", "Therapy notes")] });
    expect(to(DIEGO)[0]).toContain("Therapy notes");
    for (const person of [OWNER, ANA]) {
      expect(to(person)).toEqual([expect.stringContaining("Diego")]);
      expect(to(person)[0]).not.toContain("Therapy");
    }
    expect(delivered.filter((one) => one.to !== DIEGO).every((one) => one.from.botId === undefined)).toBe(true);
  });

  it("tells nobody else of what is on a channel of someone's own, not even that there is one", () => {
    const { report, delivered } = setup();
    report({ type: "paused", items: [item("1", "My flat", { kind: "messenger-trigger", home: DIEGO })] });
    expect(delivered.map(({ to, text }) => [to, text.includes("My flat")])).toEqual([[DIEGO, true]]);
  });

  it("does not go to an author who is no longer active, and says when there is no author", () => {
    const { report, delivered, to } = setup();
    report({ type: "paused", items: [item("1", "Morning", { author: GONE })] });
    expect(delivered.map((one) => one.to)).not.toContain(GONE);
    report({ type: "paused", items: [item("2", "Orphan", { author: undefined, reason: "no-author" })] });
    expect(to(OWNER).at(-1)).toContain("no author");
  });

  it("says of a paused link how it is taken over, by conversation", () => {
    const { report, to, delivered, audit } = setup();
    report({ type: "paused", items: [{ kind: "agent-link", id: "l1", name: "Ana → Billing", botId: "", author: DIEGO, reason: "author-inactive" }] });
    expect(to(ANA)).toEqual([expect.stringMatching(/Link between agents paused: Ana → Billing\..*telling their own agent/)]);
    expect(to(ANA)[0]).not.toContain("on the screen");
    // The Audit page says a link, not "a routine or automation".
    expect(audit).toEqual([{ actor: "system", event: "agents.link-paused", target: "id-Diego", details: { kind: "agent-link", item: "l1", reason: "author-inactive" } }]);
    expect(delivered[0]!.from.botId).toBeUndefined();
  });

  it("records who took one over and tells the former author, nobody else", () => {
    const { report, delivered, audit, to } = setup();
    report({ type: "taken", by: ANA, items: [item("1", "Morning", { author: ANA, previous: DIEGO, reason: undefined })] });
    expect(delivered.map((one) => one.to)).toEqual([DIEGO]);
    expect(to(DIEGO)).toEqual([expect.stringMatching(/Ana took over your automation “Morning”/)]);
    expect(audit).toEqual([{ actor: "id-Ana", event: "agents.work-taken", target: "id-Diego", details: { kind: "routine", item: "1" } }]);
  });

  it("tells whoever has it back that it is theirs again, and tells no one it was taken", () => {
    const { report, delivered, to } = setup();
    report({ type: "taken", returned: true, by: DIEGO, items: [item("1", "Morning", { author: DIEGO, previous: ANA })] });
    expect(delivered.map((one) => one.to)).toEqual([DIEGO]);
    expect(to(DIEGO)).toEqual([expect.stringMatching(/Morning.*yours again/s)]);
  });

  it("says nothing of a change of hands to who made it, or to who is gone", () => {
    const { report, delivered } = setup();
    report({ type: "taken", by: DIEGO, items: [item("1", "Morning", { author: DIEGO })] });
    report({ type: "taken", by: ANA, items: [item("2", "Evening", { author: ANA, previous: GONE })] });
    expect(delivered).toEqual([]);
  });

  it("tells only the author of a routine that waits for them, once for all of theirs", () => {
    const { report, delivered, to, audit } = setup();
    report({ type: "paused", items: [item("1", "Morning", { reason: "awaiting-author" }), item("2", "Evening", { reason: "awaiting-author" })] });
    expect(delivered.map((one) => one.to)).toEqual([DIEGO]);
    expect(to(DIEGO)).toEqual([expect.stringMatching(/Morning, Evening.*turn/s)]);
    expect(audit).toHaveLength(2);
  });

  it("says of a messenger's link that whoever is unknown there is no longer answered", () => {
    const { report, to } = setup();
    report({ type: "paused", items: [item("1", "Office", { kind: "messenger" }), item("2", "Evening")] });
    expect(to(DIEGO)).toEqual([expect.stringMatching(/Office.*\n\n.*Evening/s)]);
    expect(to(DIEGO)[0]).toMatch(/no account|unknown/i);
  });
});
