import { describe, expect, it } from "vitest";
import { browserCapabilities } from "@/lib/browser-capabilities";
import en from "@/locales/en.json";
import type { Bot, InstanceInfo } from "@/state/store";
import {
  busyBoatView,
  instanceSupportsLocalComputer,
  localComputerDisabledReason,
  localComputerSelectable,
  persistedComputerSelectionMatches,
  resolveBoatPanelAction,
  shouldPollCloudPreview,
} from "./local-computer";

describe("local computer UI eligibility", () => {
  it("requires the selected instance to advertise approval-capable local MCP", () => {
    const bot = {
      modelSelection: { instanceId: "claude", model: "test" },
      approvalMode: "ask" as const,
    } satisfies Pick<Bot, "modelSelection" | "approvalMode">;
    const instances = [
      {
        instanceId: "claude",
        capabilities: { localComputerMcp: true },
      },
    ] satisfies Array<Pick<InstanceInfo, "instanceId" | "capabilities">>;
    expect(instanceSupportsLocalComputer(instances as InstanceInfo[], bot)).toBe(true);
    expect(
      instanceSupportsLocalComputer(
        [{ ...instances[0], capabilities: {} }] as InstanceInfo[],
        bot,
      ),
    ).toBe(false);
    expect(
      instanceSupportsLocalComputer(
        [{ ...instances[0], capabilities: { computerMcp: true } }] as InstanceInfo[],
        bot,
      ),
    ).toBe(true);
    expect(
      instanceSupportsLocalComputer(
        [{ ...instances[0], capabilities: { localComputerMcp: "full-access" } }] as InstanceInfo[],
        bot,
      ),
    ).toBe(false);
    expect(
      instanceSupportsLocalComputer(
        [{ ...instances[0], capabilities: { localComputerMcp: "full-access", computerMcp: true } }] as InstanceInfo[],
        bot,
      ),
    ).toBe(false);
    expect(
      instanceSupportsLocalComputer(
        [{ ...instances[0], capabilities: { localComputerMcp: "full-access" } }] as InstanceInfo[],
        { ...bot, approvalMode: "full" },
      ),
    ).toBe(true);
  });

  it("reports an inherited team Boat without choosing a private Boat or local fallback", () => {
    for (const configured of [false, true]) {
      for (const boatState of [null, "idle", "archived", "provisioning"]) {
        for (const canUseCloud of [false, true]) {
          expect(resolveBoatPanelAction({ computer: undefined, configured, boatState, canUseCloud,
           teamComputer: true })).toBe("team-boat");
        }
      }
    }
    expect(resolveBoatPanelAction({ computer: "cloud", configured: true, boatState: "idle",
      canUseCloud: true,teamComputer: true })).toBe("attach-ready-boat");
  });

  it("never creates a missing Boat merely because an Auto panel opened", () => {
    expect(
      resolveBoatPanelAction({
        computer: undefined,
        configured: true,
        boatState: null,
        canUseCloud: true,
      }),
    ).toBe("auto-unavailable");
  });

  it("shows existing Auto Boats without provisioning or waking them", () => {
    const base = {
      configured: true,
      canUseCloud: true,
      computer: undefined,
    };
    for (const boatState of ["idle", "ready", "running"]) {
      expect(resolveBoatPanelAction({ ...base, boatState })).toBe("show-ready-boat");
    }
    for (const boatState of ["archived", "stopped"]) {
      expect(resolveBoatPanelAction({ ...base, boatState })).toBe("show-sleeping-boat");
    }
    for (const boatState of ["provisioning", "creating", "unknown-provider-state"]) {
      expect(resolveBoatPanelAction({ ...base, boatState })).toBe("show-pending-boat");
    }
  });

  it("never creates or wakes a Boat because Cloud computer was chosen or the panel opened", () => {
    const cloud = { computer: "cloud" as const, configured: true, canUseCloud: true,};
    expect(resolveBoatPanelAction({ ...cloud, boatState: null })).toBe("cloud-new");
    for (const boatState of ["archived", "stopped"]) {
      expect(resolveBoatPanelAction({ ...cloud, boatState })).toBe("cloud-asleep");
    }
    for (const boatState of ["idle", "ready", "running"]) {
      expect(resolveBoatPanelAction({ ...cloud, boatState })).toBe("attach-ready-boat");
    }
    expect(resolveBoatPanelAction({ ...cloud, boatState: "provisioning" })).toBe("busy-boat");
  });

  it("watches instead of provisioning while a turn owns the box", () => {
    const cloud = { computer: "cloud" as const, configured: true, canUseCloud: true,busy: true };
    for (const boatState of ["ready", "idle", "running"]) {
      expect(resolveBoatPanelAction({ ...cloud, boatState })).toBe("attach-ready-boat");
    }
    for (const boatState of ["archived", "stopped", "provisioning", null]) {
      expect(resolveBoatPanelAction({ ...cloud, boatState })).toBe("busy-boat");
    }
    expect(resolveBoatPanelAction({ ...cloud, boatState: "ready", canUseCloud: false })).toBe("auto-unavailable");
    expect(resolveBoatPanelAction({ ...cloud, computer: undefined, boatState: "ready" })).toBe("show-ready-boat");
    expect(resolveBoatPanelAction({ ...cloud, computer: undefined, boatState: null })).toBe("auto-unavailable");
  });

  it("while it watches, spins only for a cloud computer that is really starting", () => {
    expect(busyBoatView(null, true)).toEqual({ line: "computer.cloud.new", spinner: false });
    expect(busyBoatView(null, false)).toEqual({ line: "computer.cloud.new", spinner: false });
    for (const boatState of ["archived", "stopped"]) {
      expect(busyBoatView(boatState, true)).toEqual({ line: "computer.cloud.asleep", spinner: false });
      expect(busyBoatView(boatState, false)).toEqual({ line: "computer.cloud.asleep", spinner: false });
    }
    expect(busyBoatView("provisioning", true)).toEqual({ line: "computer.phase.busyBoat", spinner: true });
    expect(busyBoatView("resuming", false)).toEqual({ line: "computer.phase.starting", spinner: true });
  });

  it("never gives any engine a passive Auto creation exception", () => {
    expect(resolveBoatPanelAction({
      computer: undefined,
      configured: true,
      boatState: null,
      canUseCloud: true,
    })).toBe("auto-unavailable");
    expect(resolveBoatPanelAction({
      computer: undefined,
      configured: true,
      boatState: "archived",
      canUseCloud: true,
    })).toBe("show-sleeping-boat");
  });

  it("refuses cloud preview polling when a stale ready phase belongs to Auto or another destination", () => {
    const ready = {
      computer: "cloud" as const,
      cloudBackend: "box" as const,
      phase: "ready",
      botId: "bot-a",
      resolvedBotId: "bot-a",
      resolvedComputer: "cloud" as const,
      resolvedCloudBackend: "box" as const,
    };
    expect(shouldPollCloudPreview(ready)).toBe(true);
    expect(shouldPollCloudPreview({ ...ready, computer: undefined })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, computer: "local" })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, phase: "starting" })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, botId: "bot-b" })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, resolvedBotId: null })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, resolvedComputer: undefined })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, cloudBackend: "vps" })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, resolvedCloudBackend: "vps" })).toBe(false);
  });

  it("rejects stale persisted selections in both cloud-backend switch directions", () => {
    const expected = { computer: "cloud" as const, cloudBackend: "box" as const };
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: expected })).toBe(true);
    expect(persistedComputerSelectionMatches({
      ...expected,
      persistedBot: { computer: "cloud", cloudBackend: "vps" },
    })).toBe(false);
    expect(persistedComputerSelectionMatches({
      computer: "cloud",
      cloudBackend: "vps",
      persistedBot: { computer: "cloud", cloudBackend: "box" },
    })).toBe(false);
    expect(persistedComputerSelectionMatches({
      ...expected,
      persistedBot: { computer: undefined, cloudBackend: "box" },
    })).toBe(false);
  });
});

describe("what the person reads about using this computer", () => {
  const capabilities = browserCapabilities();

  it("offers it to no bot, and never sends the person to an app", () => {
    expect(localComputerSelectable({ capabilities, providerSupportsLocal: true })).toBe(false);
    expect(localComputerDisabledReason({ capabilities, providerSupportsLocal: true })).toBeNull();
    expect(localComputerDisabledReason({ capabilities, providerSupportsLocal: false })).toBe(en["computer.problem.localAiCannot"]);
  });

  it("keeps the same plain words in the questions and the place lines the app shows", () => {
    const shown = Object.entries(en as Record<string, string>).filter(([key]) =>
      key.startsWith("approval.yourComputer.") || key.startsWith("computer.problem.local") || key.startsWith("place.view.") || key.startsWith("place.action."));
    expect(shown.length).toBeGreaterThan(40);
    for (const [key, text] of shown) expect(text, key).not.toMatch(/DevTools|profile[- ]access|grant\b|bind to|\bCUA\b|Cua Driver|Boat key/i);
    // Boat makes the cloud desktops, and is named where they are offered.
    expect((en as Record<string, string>)["place.view.ccNeedsKey.line"]).toContain("from Boat");
  });
});
