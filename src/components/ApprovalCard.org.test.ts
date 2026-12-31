import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import { StoreProvider, type Bot, type Message } from "@/state/store";
import { ApprovalCard } from "./ApprovalCard";
import { pendingApprovals, PendingApprovalActions } from "./PendingApproval";

const groups = (card: Partial<NonNullable<Message["card"]>> = {}): Message => ({
  id: "org-card", role: "bot", kind: "options", at: 1,
  card: {
    title: "Change the groups?", subtitle: 'Why: Asked\nPut Caio (caio@acme.test) in "Sul" as member.', options: ["Confirm", "Cancel"], requestId: "org-1", tool: "set_up_org",
    orgRequest: { requestId: "org-1", botId: "bot-1", threadId: "thread-1", person: "me", reason: "Asked", operations: [] }, ...card,
  },
});
const bot = { id: "bot-1", name: "Iris" } as never as Bot;
const drawn = (message: Message) => renderToStaticMarkup(createElement(ApprovalCard, { bot, message, threadId: "thread-1" }));

afterEach(() => setLocale("en"));

describe("the card about the groups", () => {
  it("asks in its own words, with what would change, and nothing is remembered", () => {
    const markup = drawn(groups());
    expect(markup).toContain("Change the groups?");
    expect(markup).toContain("caio@acme.test");
    expect(markup).not.toContain("set_up_org");
    const [pending] = pendingApprovals([groups()]);
    expect(pending?.allowKey).toBeUndefined();
    const actions = renderToStaticMarkup(createElement(StoreProvider, null,
      createElement(PendingApprovalActions, { pending: pending!, threadId: "thread-1", bot, onCancelTurn: () => undefined })));
    expect(actions).toContain(">Change groups</button>");
    expect(actions).not.toContain("Always allow");
  });

  it("says how it ended", () => {
    expect(drawn(groups({ answered: "allow" }))).toContain("Groups changed");
    expect(drawn(groups({ answered: "deny" }))).toContain("Cancelled");
  });

  it("is one line with Undo when it applied at once, and without it when nothing can be taken back", () => {
    const applied = (undo: boolean) => groups({
      title: "Groups changed", options: [], answered: "allow", autoApplied: true,
      orgRequest: { ...groups().card!.orgRequest!, result: { state: "applied" }, ...(undo ? { undo: [{ op: "archive_group", group: "u1" }] } : {}) },
    });
    expect(drawn(applied(true))).toContain("Iris changed the groups");
    expect(drawn(applied(true))).toContain(">Undo</button>");
    expect(drawn(applied(false))).not.toContain(">Undo</button>");
    setLocale("pt-br");
    expect(drawn(applied(true))).toContain("Iris mudou os grupos");
  });
});

describe("the card about the structure a bot wants to change", () => {
  const asked = (card: Partial<NonNullable<Message["card"]>> = {}): Message => ({
    id: "studio-card", role: "bot", kind: "options", at: 1,
    card: {
      title: "Change the structure?", subtitle: "Why: Asked\nCaixa can use Notas again.", options: ["Confirm", "Cancel"], requestId: "studio-1", tool: "studio",
      studioRequest: { requestId: "studio-1", botId: "bot-1", threadId: "thread-1", person: "me", reason: "Asked", operations: [], mark: "m" }, ...card,
    },
  });

  it("asks with its own words, says how it ended, and nothing is remembered", () => {
    expect(drawn(asked())).toContain("Change the structure?");
    const [pending] = pendingApprovals([asked()]);
    expect(pending?.allowKey).toBeUndefined();
    const actions = renderToStaticMarkup(createElement(StoreProvider, null,
      createElement(PendingApprovalActions, { pending: pending!, threadId: "thread-1", bot, onCancelTurn: () => undefined })));
    expect(actions).toContain(">Apply change</button>");
    expect(actions).not.toContain("Always allow");
    expect(drawn(asked({ answered: "allow" }))).toContain("Structure changed");
    setLocale("pt-br");
    expect(renderToStaticMarkup(createElement(StoreProvider, null,
      createElement(PendingApprovalActions, { pending: pending!, threadId: "thread-1", bot, onCancelTurn: () => undefined })))).toContain(">Aplicar mudança</button>");
  });

  it("is one line with Undo once said yes to, when it can be taken back", () => {
    const accepted = (undoable: boolean, card: Partial<NonNullable<Message["card"]>> = {}) => asked({
      answered: "allow", ...card,
      studioRequest: { ...asked().card!.studioRequest!, change: "change-1", undoable, result: { state: "applied" } },
    });
    expect(drawn(accepted(true))).toContain("Iris changed the structure");
    expect(drawn(accepted(true))).toContain(">Undo</button>");
    expect(drawn(accepted(true, { undone: true }))).not.toContain(">Undo</button>");
    expect(drawn(accepted(false))).toContain("Structure changed");
    expect(drawn(accepted(false))).not.toContain(">Undo</button>");
  });
});
