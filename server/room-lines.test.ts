import { describe, expect, it } from "vitest";

import { roomResetNote } from "./room-context.ts";
import { heldMemberLine, isHeldMemberLine } from "./room-holds.ts";
import { finishedWithoutSummaryLine } from "./room-reply.ts";
import { roomTurnTimeoutMessage } from "./room-turn-timeout.ts";
import "./server-line-packs.ts";
import { isServerLine } from "./server-lines.ts";
import { HARNESS_NOTICE } from "./sentinel/normalize.ts";
import { toolError } from "./sentinel/detectors/tool-error.ts";
import { turnStop } from "./sentinel/detectors/turn-stop.ts";
import type { DetectorConfig, SentinelRecord } from "./sentinel/types.ts";

describe("a room's status rows", () => {
  it("read in the room's language, and in English for a coordinator", () => {
    expect(heldMemberLine("Biber", "pt-br")).toBe("O bot Biber está pausado porque você o interrompeu. Mencione-o com @ ou diga retomar");
    expect(heldMemberLine("Biber")).toBe("Biber is held (stopped by you) — @mention it or say resume");
    expect(finishedWithoutSummaryLine("Biber", true, "pt-br")).toBe("Biber terminou sem um resumo. Pedindo um resultado breve");
    expect(roomTurnTimeoutMessage("Biber", 1, "pt-br")).toBe("A sessão de Biber no grupo ficou 1 minuto sem avançar e foi interrompida");
    expect(roomTurnTimeoutMessage("Biber", 20, "pt-br")).toBe("A sessão de Biber no grupo ficou 20 minutos sem avançar e foi interrompida");
    expect(roomResetNote("Biber", { reason: "threshold", percent: 92 }, "pt-br"))
      .toBe("Compactamos o contexto de Biber, que estava 92% ocupado: nova sessão com as mensagens recentes do grupo");
  });

  it("are recognized in every language when read back", () => {
    expect(isHeldMemberLine(heldMemberLine("Biber", "pt-br"))).toBe(true);
    expect(isHeldMemberLine(heldMemberLine("Ada Lovelace", "en"))).toBe(true);
    expect(isHeldMemberLine("Biber is busy in another conversation — skipped this round")).toBe(false);
    expect(isServerLine("server.rooms.postedIn", "Publicou em Standup")).toBe(true);
    expect(isServerLine("server.rooms.postedIn", "Posted in Standup")).toBe(true);
    expect(isServerLine("server.rooms.postedIn", "Posted Standup")).toBe(false);
  });
});

describe("the sentinel reading a Portuguese room", () => {
  const config: DetectorConfig = { queueWaitMs: 300_000, costUsd: 5, retryLoopMin: 3, now: 10_000_000 };
  // As sentinel/sources.ts reads a status row: a harness notice with the bots' names taken out.
  const notice = (id: string, text: string): SentinelRecord => ({ type: "tool", id, threadId: "room", at: 1, ok: false, tool: HARNESS_NOTICE, text });

  it("counts a stopped room turn as a timeout, and a held member as no failure", () => {
    const stopped = notice("m1", roomTurnTimeoutMessage("<bot>", 5, "pt-br"));
    expect(turnStop.detect([stopped], config).map((one) => one.kind)).toEqual(["turn_timeout"]);
    expect(toolError.detect([stopped], config)).toEqual([]);
    expect(toolError.detect([notice("m2", heldMemberLine("<bot>", "pt-br"))], config)).toEqual([]);
    expect(toolError.detect([notice("m3", "Uma ferramenta travou")], config)).toHaveLength(1);
  });
});
