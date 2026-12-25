import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import { StoreProvider, type Bot, type Message } from "@/state/store";
import { ApprovalCard } from "./ApprovalCard";
import { pendingApprovals, PendingApprovalActions, PendingApprovalPanel } from "./PendingApproval";

const bot = { id: "bot-1", name: "Iris" } as never as Bot;
const asked = (kind: "mandateRequest" | "takeRequest" | "pendingRequest"): Message => ({
  id: kind, role: "bot", kind: "options", at: 1,
  card: { title: "Allow this in “Daily report”?", subtitle: "write and change: memory_log.", options: ["Confirm", "Cancel"], fixedOptions: true, requestId: `${kind}-1`, tool: "trigger", [kind]: { automation: "r1" } },
});

afterEach(() => setLocale("en"));

describe("the cards about an automation", () => {
  it.each(["mandateRequest", "takeRequest", "pendingRequest"] as const)("%s names the automation where the person answers it", (kind) => {
    const [pending] = pendingApprovals([asked(kind)]);
    const inStore = (child: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(StoreProvider, null, child));
    const panel = inStore(createElement(PendingApprovalPanel, { pending: pending!, count: 1, index: 0, botName: "Iris" }));
    expect(panel).toContain("Daily report");
    expect(panel).not.toContain("wants to");
    expect(renderToStaticMarkup(createElement(ApprovalCard, { bot, message: asked(kind), threadId: "t" }))).toContain("Daily report");
    setLocale("pt-br");
    const buttons = inStore(createElement(PendingApprovalActions, { pending: pending!, threadId: "t", bot, onCancelTurn: () => undefined }));
    expect(buttons).toContain(">Confirmar</button>");
    expect(buttons).toContain(">Cancelar</button>");
    expect(buttons).not.toContain("Negar");
  });
});
