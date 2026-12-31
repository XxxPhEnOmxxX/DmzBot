import { describe, expect, it } from "vitest";
import { phoneBackStep, phoneBackSteps, stepsHome, type PhoneBackPlace } from "./phone-back";

const CHAT: PhoneBackPlace = { calendar: false, drawerOpen: false, panelOpen: false, preview: false, appsPage: false, drawerSteps: 0, home: 0 };

describe("the phone's back button", () => {
  it("has nothing to step back from on the Studio, so back leaves the app", () => {
    expect(phoneBackSteps(CHAT)).toBe(0);
  });

  it("goes from the automations calendar back to the list first, even when the hidden bot list has steps", () => {
    const calendar = { ...CHAT, calendar: true, drawerSteps: 1 };
    expect(phoneBackSteps(calendar)).toBe(2);
    expect(phoneBackStep(calendar)).toBe("calendar");
    expect(phoneBackStep({ ...calendar, calendar: false })).toBe("drawer");
  });

  it("closes the apps page reached from the list as the list comes back", () => {
    const apps = { ...CHAT, appsPage: true, drawerSteps: 1 };
    expect(phoneBackSteps(apps)).toBe(1);
    expect(phoneBackStep(apps)).toBe("apps-page");
    expect(phoneBackStep({ ...apps, drawerOpen: true }), "the list open over it closes first").toBe("drawer");
  });

  it("closes the open list before a side panel, and a side panel before going back to the list", () => {
    expect(phoneBackStep({ ...CHAT, drawerOpen: true, panelOpen: true, drawerSteps: 1 })).toBe("drawer");
    expect(phoneBackStep({ ...CHAT, panelOpen: true, drawerSteps: 1 })).toBe("panels");
    expect(phoneBackSteps({ ...CHAT, panelOpen: true, drawerSteps: 1 })).toBe(2);
  });

  it("closes a file or app preview over the chat like a side panel", () => {
    const preview = { ...CHAT, preview: true, drawerSteps: 1 };
    expect(phoneBackSteps(preview)).toBe(2);
    expect(phoneBackStep(preview)).toBe("panels");
    expect(phoneBackSteps({ ...preview, panelOpen: true }), "one step closes both").toBe(2);
  });

  it("goes from a conversation to the Studio, and from a page to what it covers and then the Studio", () => {
    expect(stepsHome({ activeView: "studio" })).toBe(0);
    expect(stepsHome({ activeView: "chat" })).toBe(1);
    expect(stepsHome({ activeView: "routines", behind: "studio" })).toBe(1);
    expect(stepsHome({ activeView: "routines", behind: "chat" })).toBe(2);
    expect(phoneBackSteps({ ...CHAT, home: 1 })).toBe(1);
    expect(phoneBackStep({ ...CHAT, home: 1 })).toBe("home");
    expect(phoneBackStep({ ...CHAT, home: 1, panelOpen: true }), "a panel closes first").toBe("panels");
  });

  it("goes back to the bot list from a chat picked there, and from the list to the Studio", () => {
    const picked = { ...CHAT, home: 1, drawerSteps: 1 };
    expect(phoneBackSteps(picked)).toBe(2);
    expect(phoneBackStep(picked)).toBe("drawer");
    expect(phoneBackStep({ ...CHAT, home: 1, drawerOpen: true, panelOpen: true }), "the list that came back").toBe("home");
  });

  it("closes a level of the screen before leaving it, and after what is open over it", () => {
    const configuring = { ...CHAT, layers: 2, home: 1 };
    expect(phoneBackSteps(configuring)).toBe(3);
    expect(phoneBackStep(configuring)).toBe("layer");
    expect(phoneBackStep({ ...configuring, drawerOpen: true }), "the list open over it closes first").not.toBe("layer");
    expect(phoneBackStep({ ...configuring, panelOpen: true })).toBe("panels");
  });
});
