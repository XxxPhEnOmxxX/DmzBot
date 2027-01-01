import { describe, expect, it } from "vitest";

import type { TeamSetupRequest } from "../packages/phone-protocol/src/team-setup.ts";
import { cardFor, cardWithholds, decisionWords, setupCardsFor, type LevelOf } from "./setup-card-view.ts";

const edits = (...ids: string[]): LevelOf => (id) => (ids.includes(id) ? "edit" : "chat");
const base = { version: 1 as const, requestId: "r", botId: "lead", threadId: "t", createdAt: 1, reason: "Asked" };
const profile = (changes: object, before: object) => ({ title: "Update Clerk's profile?", subtitle: "Why: Asked\n-OLD\n+NEW", options: [], requestId: "r",
  profileRequest: { ...base, targetBotId: "clerk", targetName: "Clerk", changes, before, expectedRevision: "digest", undo: { appliedRevision: "digest" } } });
const team = (operations: object[], more: object = {}) => ({ title: "Apply setup?", subtitle: "Why: Asked\n+NEW", options: [], requestId: "r",
  teamSetupRequest: { ...base, requesterRevision: "digest", newTeams: [], operations, ...more } as unknown as TeamSetupRequest });

describe("a profile card", () => {
  const card = profile({ soul: "NEW", title: "Clerk" }, { soul: "OLD", title: "Aide" });

  it("is whole to who edits the bot it changes, whoever proposed it", () => {
    expect(cardFor(card, edits("clerk"))).toBe(card);
    const cut = cardFor(card, edits("lead"));
    expect(JSON.stringify(cut)).not.toMatch(/OLD|NEW|digest/u);
    expect(cut).toMatchObject({ title: card.title, subtitle: "Why: Asked\nChanges Clerk: standing instructions, title.", profileRequest: { changes: { soul: "", title: "Clerk" }, before: { title: "Aide" } } });
    expect(cut.profileRequest).not.toHaveProperty("undo");
  });

  it("is whole to everyone when it changes nothing of the setup", () => {
    const plain = profile({ title: "Clerk" }, { title: "Aide" });
    expect(cardWithholds(plain, edits())).toBe(false);
    expect(cardFor(plain, edits())).toBe(plain);
  });
});

describe("a team card", () => {
  const update = { action: "update", botId: "clerk", fields: { soul: "NEW", mcpServers: ["stock"] }, expectedRevision: "digest" };
  const create = { action: "create", botId: "new", fields: { name: "Scribe", soul: "NEW" } };

  it("is whole only to who edits every bot it changes, and the asking bot when it makes one", () => {
    const card = team([update, create]);
    expect(cardFor(card, edits("lead", "clerk"))).toBe(card);
    for (const level of [edits("lead"), edits("clerk"), edits()]) {
      const cut = cardFor(card, level);
      expect(JSON.stringify(cut)).not.toMatch(/NEW|stock|digest/u);
      expect(cut.subtitle).toBe("Why: Asked\nUpdate @clerk: standing instructions, MCP servers.\nCreate @Scribe: name, standing instructions.");
    }
  });

  it("keeps the group's capability profile and what Undo would restore from who may not read them", () => {
    const cut = cardFor(team([create], { group: { unitId: "u", name: "Sales", by: [], capabilityProfile: "reader" }, undo: { created: [], before: [{ botId: "clerk", fields: { soul: "OLD" } }], revisions: {} } }), edits());
    expect(JSON.stringify(cut)).not.toMatch(/reader|OLD/u);
    expect(cut.teamSetupRequest!.group).toMatchObject({ name: "Sales" });
  });
});

describe("what a person is sent", () => {
  it("has each card cut wherever it is, the words an inbox row repeats, and nothing else touched", () => {
    const row = { id: "1", text: "Why: Asked -OLD +NEW", card: profile({ soul: "NEW" }, { soul: "OLD" }) }, other = { id: "2", text: "hi" };
    const body = { groups: [{ messages: [row, other] }], rows: [other] };
    const seen = setupCardsFor(body, edits());
    expect(JSON.stringify(seen)).not.toMatch(/OLD|NEW/u);
    expect(seen.groups[0]!.messages[1]).toBe(other);
    expect(seen.rows).toBe(body.rows);
    expect(setupCardsFor(body, edits("clerk"))).toBe(body);
  });

  it("has the step that proposed it without what it was answered, which may name the servers asked for", () => {
    const step = { kind: "activity", tool: { name: "mcp__agents__propose_team_setup", ok: true, output: "Left out: erp" } };
    expect(JSON.stringify(setupCardsFor([step], () => "none"))).not.toContain("erp");
  });

  it("has the step that proposed it without its input, for everyone", () => {
    const step = (name: string) => ({ kind: "activity", tool: { name, ok: true, input: '{"soul":"NEW"}' } });
    for (const name of ["mcp__agents__propose_profile", "agents.propose_team_setup", "create_bot"]) expect(setupCardsFor(step(name), edits("clerk", "lead")).tool).toEqual({ name, ok: true });
    const read = step("Read");
    expect(setupCardsFor(read, edits())).toBe(read);
  });
});

describe("a decision's words", () => {
  const row = { tool: "update_profile", summary: "Whose profile: @Clerk\nWhy: Asked\n-OLD\n+NEW" };

  it("are the card's as the person reads it, and the reason alone when the card is gone", () => {
    const card = () => profile({ soul: "NEW" }, { soul: "OLD" });
    expect(decisionWords(row, card, edits("clerk"))).toBe(row.summary);
    expect(decisionWords(row, card, edits())).toBe("Why: Asked\nChanges Clerk: standing instructions.");
    expect(decisionWords(row, () => undefined, edits("clerk"))).toBe("Whose profile: @Clerk\nWhy: Asked");
    expect(decisionWords({ tool: "Bash", summary: "ls" }, () => undefined, edits())).toBe("ls");
  });
});
