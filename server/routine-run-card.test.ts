import { describe, expect, it } from "vitest";

import { routineRunFallbackText } from "./routine-run-card.ts";
import "./server-line-packs.ts";

const card = { runId: "run-1", routineId: "inbox", routineName: "Inbox digest", scheduledFor: 0 };

describe("the text of a routine run's card, for clients that show no cards", () => {
  it("says how the run stands, in the language of the conversation's person", () => {
    expect(routineRunFallbackText({ ...card, status: "failed", error: "Signed out" })).toBe("Routine “Inbox digest” failed\n\nSigned out");
    expect(routineRunFallbackText({ ...card, status: "failed", error: "Signed out" }, "pt-br")).toBe("Rotina “Inbox digest” falhou\n\nSigned out");
    expect(routineRunFallbackText({ ...card, status: "queued", deferredAt: 1 }, "pt-br")).toBe("Rotina “Inbox digest” adiada: destino ocupado");
    expect(routineRunFallbackText({ ...card, status: "completed", goalStatus: "needs-input" })).toBe("Routine “Inbox digest” needs your input");
    expect(routineRunFallbackText({ ...card, status: "running" })).toBe("Routine “Inbox digest” running");
  });
});
