import { describe, expect, it } from "vitest";
import { computerForBot, haveParam, localFrameTime } from "./map-computers";
import type { MapComputer } from "../../shared/map-computer";

describe("map computers in the renderer", () => {
  const computers: MapComputer[] = [
    { id: "ada", kind: "bot", name: "Ada", botIds: ["ada"], state: "working" },
    { id: "computer_t", kind: "team", name: "Shared", general: true, botIds: ["ben", "cy"], state: "idle" },
  ];

  it("sends a bot's live frames to its own computer, else to the shared one it uses", () => {
    expect(computerForBot(computers, "ada")?.id).toBe("ada");
    expect(computerForBot(computers, "cy")?.id).toBe("computer_t");
    expect(computerForBot(computers, "zed")).toBeUndefined();
  });

  it("names the frames it holds and dates server frames on this clock", () => {
    expect(haveParam({ ada: { url: "blob:a", at: 1, version: "map-1" }, computer_t: { url: "blob:b", at: 2, version: "live" } }))
      .toBe("ada:map-1,computer_t:live");
    expect(localFrameTime(9_000, 10_000, 50_000)).toBe(49_000);
    expect(localFrameTime(11_000, 10_000, 50_000)).toBe(50_000);
  });
});
