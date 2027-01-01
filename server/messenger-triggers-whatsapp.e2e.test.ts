// The building's and the course's examples of the triggers of the channels, on a fake WhatsApp by QR code.
// A real server with a fake engine; what they share is in testing/messenger-triggers-groups.ts (2026-12-27-99).
import { describe } from "vitest";

import { groupStage, whatsappService, wordAndNewcomers } from "./testing/messenger-triggers-groups.ts";

describe.each([{ service: "a fake WhatsApp", start: whatsappService }])("the examples of a group, on $service", ({ start }) => {
  wordAndNewcomers(groupStage(start));
});
