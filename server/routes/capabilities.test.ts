import { describe, expect, it } from "vitest";

import type { CapabilityId } from "../../shared/capabilities.ts";
import { TRIGGER_PROMPT } from "../system-prompt.ts";
import { capabilityPromptBytes } from "./capabilities.ts";

const part = (id: string, text: string) => ({ id, label: id, text });

describe("what a capability weighs in the prompt", () => {
  const parts = [part("memory-rules", "Rules."), part("memory", "Notes é."), part("email", "Mail."), part("routine", TRIGGER_PROMPT), part("bundled-skills", "stale")];
  const skills = (off: readonly CapabilityId[]) => [part("bundled-skills", off.includes("pages") ? "" : "Dashboards.")];
  const lost = capabilityPromptBytes(parts, undefined, skills);

  it("is the parts that are its own, the skills that need it, and what names its tools", () => {
    expect(lost("memory")).toBe(Buffer.byteLength("Rules.Notes é."));
    expect(lost("email")).toBe("Mail.".length);
    expect(lost("pages")).toBe("Dashboards.".length);
    expect(lost("automations")).toBeGreaterThan(1_000);
    expect(lost("voice")).toBe(0);
  });

  it("leaves out what the bot's own selection already took away", () => {
    const scoped = capabilityPromptBytes(parts, { allow: [] }, skills);
    expect(scoped("automations")).toBeLessThan(lost("automations"));
  });
});
