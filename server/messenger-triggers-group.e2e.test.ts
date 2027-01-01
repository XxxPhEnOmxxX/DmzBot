// The building's and the course's examples of the triggers of the channels: a word and new people in a group, on the simulated service.
// A real server with a fake engine; what they share is in testing/messenger-triggers-groups.ts (2026-12-27-99).
import { describe } from "vitest";

import { groupStage, simulatedService, wordAndNewcomers } from "./testing/messenger-triggers-groups.ts";

describe.each([{ service: "the simulated service", start: simulatedService }])("the examples of a group, on $service", ({ start }) => {
  wordAndNewcomers(groupStage(start));
});
