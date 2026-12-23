// @vitest-environment happy-dom
// Server mode (2026-12-13-04): a key is "p_" plus base64url, so its case counts. Every comparison has to hold whether
// shared/ keeps a key as it is or lowercases it, and departments keep comparing the session's email.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const shared = vi.hoisted(() => ({ keepsKeys: false }));
vi.mock("../../shared/bot-owner", async (original) => {
  const real = await original<typeof import("../../shared/bot-owner")>();
  const ownerEmail = (value: string) => (shared.keepsKeys && value.trim().startsWith("p_") ? value.trim() : real.ownerEmail(value));
  return { ...real, ownerEmail, botOwner: (bot: Parameters<typeof real.botOwner>[0]) => {
    const owner = bot.defaultBot?.person?.trim() || bot.reportsTo?.trim() || bot.createdBy?.trim();
    return owner ? ownerEmail(owner) : null;
  } };
});
vi.mock("../../shared/default-bot", async (original) => {
  const real = await original<typeof import("../../shared/default-bot")>();
  return { ...real, defaultBotPerson: (bot: Parameters<typeof real.defaultBotPerson>[0]) => (shared.keepsKeys ? bot.defaultBot?.person?.trim() ?? "" : real.defaultBotPerson(bot)) };
});
const identity = vi.hoisted(() => ({ state: { status: "loading" } as unknown }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => identity.state, currentIdentity: () => identity.state }));
vi.mock("./api", () => ({ api: vi.fn(async (path: string) => (path === "/api/auth/session" ? { email: "Bia@acme.test" } : {})) }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => false }));

import { inboxBotOf } from "@/components/SidebarPeople";
import { OwnerPicker } from "@/components/TeamOwner";
import { hiddenFromSidebar, myDefaultBot, someoneElsesDefaultBot, useViewerEmail } from "@/lib/default-bot";
import { useDepartmentManageCheck, useDepartmentOpenCheck } from "@/lib/use-department-lead";
import { initialState, StoreContext, type AppState, type Bot } from "@/state/store";
import { departmentOwner, mayChangeOwner, mayRename, ownerOf, personId, schedulableBots, setTeamPeople, teamBotName, type TeamPeople } from "./team-people";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ADA_KEY = "p_AdaZyXwVuTsRqPoNmLkJiH", BIA_KEY = "p_BiaAbCdEfGhIjKlMnOpQrS";
const ADA = { key: ADA_KEY, email: "ada@acme.test", name: "Ada", role: "member" };
const BIA = { key: BIA_KEY, email: "bia@acme.test", name: "Bia", role: "member", you: true as const };
const TEAM: TeamPeople = { people: [ADA, BIA], me: BIA, admin: false, needsYou: [], presence: false, perPerson: true };

let root: Root | null = null;
async function render(child: ReturnType<typeof createElement>, state: Partial<AppState> = {}): Promise<void> {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, ...state } as AppState, dispatch: vi.fn() };
  await act(async () => root!.render(createElement(StoreContext.Provider, { value: value as never }, child)));
}

beforeEach(() => {
  identity.state = { status: "server", me: { person: { id: "u1", email: BIA.email, name: "Bia" }, permissions: [] } };
  setTeamPeople(TEAM);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  setTeamPeople(null);
});

describe.each([["keeps the key's case", true], ["lowercases it", false]])("with shared/ that %s", (_name, keepsKeys) => {
  beforeEach(() => { shared.keepsKeys = keepsKeys; });
  const mine = { id: "mine", createdBy: ADA_KEY, reportsTo: BIA_KEY };
  const myDmzBot = { id: "dmz-bia", name: "DmzBot", defaultBot: { person: BIA_KEY } };
  const herDmzBot = { id: "dmz-ada", name: "DmzBot", defaultBot: { person: ADA_KEY } };

  it("finds a bot's owner and what the viewer may do with it", () => {
    expect(ownerOf(mine, TEAM)?.name).toBe("Bia");
    expect(departmentOwner([mine, { createdBy: BIA_KEY }], TEAM)?.name).toBe("Bia");
    expect(mayChangeOwner(mine, TEAM)).toBe(false);
    expect(mayRename({ yourAccess: "chat", ...myDmzBot }, TEAM)).toBe(true);
    expect(teamBotName(myDmzBot, TEAM)).toBe("DmzBot");
    expect(teamBotName(herDmzBot, TEAM)).toBe("DmzBot · Ada");
    expect(schedulableBots([mine, myDmzBot, herDmzBot], TEAM).map((bot) => bot.id)).toEqual(["mine", "dmz-bia"]);
  });

  it("knows the viewer's own DmzBot and their inbox", async () => {
    let viewer: string | null | undefined;
    await render(createElement(() => { viewer = useViewerEmail(); return null; }));
    expect(viewer).toBe(personId(BIA));
    expect(myDefaultBot([herDmzBot, myDmzBot], viewer)?.id).toBe("dmz-bia");
    expect(someoneElsesDefaultBot(myDmzBot, viewer)).toBe(false);
    expect(hiddenFromSidebar(herDmzBot, viewer)).toBe(true);
    expect(inboxBotOf([{ ...myDmzBot, hidden: false } as unknown as Bot], viewer ?? undefined)?.id).toBe("dmz-bia");
  });

  it("marks the current owner in the picker", async () => {
    setTeamPeople({ ...TEAM, admin: true });
    await render(createElement(OwnerPicker, { target: { botId: "mine", current: personId(ownerOf(mine, TEAM)!), x: 0, y: 0 }, onClose: vi.fn() }));
    expect([...document.querySelectorAll('[role="menuitemradio"]')].map((row) => row.getAttribute("aria-checked"))).toEqual(["false", "true"]);
  });
});

describe("departments in server mode", () => {
  it("compare the session's email, as before, not the key", async () => {
    let manages = false, opens = false;
    const Probe = () => { manages = useDepartmentManageCheck()("Sales"); opens = useDepartmentOpenCheck()("Sales"); return null; };
    await render(createElement(Probe), { departmentMeta: { members: { Sales: [{ email: BIA.email, lead: true }] } } } as never);
    expect(manages).toBe(true);
    expect(opens).toBe(true);
  });
});
