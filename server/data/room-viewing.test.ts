import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { roomViewing, type RoomViewingDeps } from "./room-viewing.ts";

const session = { kind: "session" } as RequestAuth;
const deps = (seen: boolean): RoomViewingDeps<object, string> => ({
  bot: () => ({}), conversation: () => (seen ? "room:r" : null), sheets: { for: () => ({ card: (id) => (id === "c_1" ? {} : undefined) }) },
});
const room = { memberIds: ["sales"] };

describe("the result viewed in a room", () => {
  it("is dropped for a bot this person may not see there, and for a request that is no person's", () => {
    const view = { botId: "sales", cardId: "c_1" };
    expect(Object.keys(roomViewing(deps(true), session, room, "t", view)!)).toEqual(["sales"]);
    expect(roomViewing(deps(false), session, room, "t", view)).toBeUndefined();
    expect(roomViewing(deps(true), { kind: "turn" }, room, "t", view)).toBeUndefined();
  });
});
