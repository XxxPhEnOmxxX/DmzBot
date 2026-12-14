// Server mode (2026-12-13-04): people are named by a key, everyone has only their own conversations, and only
// bots.manage manages bots. The server's answers are simulated.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useEffect: (effect: () => void) => { effect(); } }));
vi.mock("./api", () => ({ api: vi.fn() }));
vi.mock("@/lib/session", () => ({ readSessionState: vi.fn(async () => ({ kind: "session", id: "s1", label: "Bia", scopes: ["admin", "client"], expiresAt: 9 })) }));
const identity = vi.hoisted(() => ({ state: { status: "local" } as unknown }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => identity.state, currentIdentity: () => identity.state }));

import { useViewerEmail } from "@/lib/default-bot";
import { api } from "./api";
import { usePerPerson } from "./per-person";
import { openOwnTeamChat, ownChatOf, setTeamChats, teamChats, useTeamChats } from "./team-chats";
import { currentTeamPeople, departmentOwner, mayChangeOwner, mayRename, ownerOf, schedulableBots, setTeamPeople, teamBotName, useTeamPeopleLoader } from "./team-people";
import { teamSideView, teamThreadToOpen } from "./team-side";

const BIA_KEY = "p_BiaAbCdEfGhIjKlMnOpQrS", ADA_KEY = "p_AdaZyXwVuTsRqPoNmLkJiH";
const PEOPLE = [{ key: ADA_KEY, name: "Ada", email: "ada@acme.test" }, { key: BIA_KEY, name: "Bia", email: "bia@acme.test" }];
const server = (permissions: string[] = []) => ({ status: "server", me: { person: { id: "u1", email: "Bia@acme.test", name: "Bia" }, permissions } });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const load = async () => {
  useTeamPeopleLoader({}, "v1");
  await flush();
  return currentTeamPeople()!;
};

beforeEach(() => {
  vi.mocked(api).mockImplementation(async (path: string) => (path === "/api/team/people" ? { people: PEOPLE } : { items: [] }) as never);
});
afterEach(() => {
  identity.state = { status: "local" };
  setTeamPeople(null);
  setTeamChats(null);
  vi.mocked(api).mockReset();
});

describe("usePerPerson", () => {
  const Probe = () => createElement("p", null, String(usePerPerson()));
  it("is true in server mode alone", () => {
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<p>false</p>");
    identity.state = server();
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<p>true</p>");
  });
});

describe("the people in server mode", () => {
  it("loads them with no team in the config, and knows which one is signed in by the email", async () => {
    identity.state = server();
    const team = await load();
    expect(team.perPerson).toBe(true);
    expect(team.people.map((person) => person.key)).toEqual([ADA_KEY, BIA_KEY]);
    expect(team.me).toMatchObject({ key: BIA_KEY, you: true });
    expect(team.people.filter((person) => person.you)).toHaveLength(1);
  });

  it("starts from who the server says is here, and shows no presence when it says nothing", async () => {
    identity.state = server();
    expect((await load()).presence).toBe(false);
    vi.mocked(api).mockImplementation(async (path: string) => (path === "/api/team/people" ? { people: [{ ...PEOPLE[0], here: true }, { ...PEOPLE[1], here: false }] } : { items: [] }) as never);
    setTeamPeople(null);
    const team = await load();
    expect(team.presence).toBe(true);
    expect(team.people.map((person) => person.here)).toEqual([true, false]);
  });

  it("manages bots by bots.manage, never by the session's admin scope", async () => {
    identity.state = server();
    expect((await load()).admin).toBe(false);
    identity.state = server(["bots.manage"]);
    expect((await load()).admin).toBe(true);
  });

  it("loads nothing in the local mode off a team", async () => {
    useTeamPeopleLoader({}, "v1");
    await flush();
    expect(currentTeamPeople()).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });
});

describe("a bot's owner in server mode", () => {
  const mine = { createdBy: ADA_KEY, reportsTo: BIA_KEY };
  const dmzbot = { name: "DmzBot", defaultBot: { person: BIA_KEY } };

  it("is found, and compared, by the key", async () => {
    identity.state = server();
    const team = await load();
    expect(ownerOf(mine, team)?.name).toBe("Bia");
    expect(departmentOwner([mine, { createdBy: BIA_KEY }], team)?.name).toBe("Bia");
    expect(mayChangeOwner(mine, team)).toBe(true);
    expect(mayChangeOwner({ createdBy: ADA_KEY }, team)).toBe(false);
    expect(mayRename({ yourAccess: "chat", ...dmzbot }, team)).toBe(true);
    expect(teamBotName(dmzbot, team)).toBe("DmzBot");
    expect(teamBotName({ name: "DmzBot", defaultBot: { person: ADA_KEY } }, team)).toBe("DmzBot · Ada");
    expect(schedulableBots([{ id: "mine", ...dmzbot }, { id: "hers", defaultBot: { person: ADA_KEY } }], team).map((bot) => bot.id)).toEqual(["mine"]);
  });

  it("is not named from the key when that person is no longer listed", async () => {
    identity.state = server();
    const team = await load();
    expect(ownerOf({ createdBy: "p_GoneGoneGoneGoneGoneGo" }, team)).toBeNull();
    expect(teamBotName({ name: "DmzBot", defaultBot: { person: "p_GoneGoneGoneGoneGoneGo" } }, team)).toBe("DmzBot");
  });

  it("makes the viewer's own DmzBot theirs: the sidebar's viewer is their key", async () => {
    const Probe = () => createElement("p", null, String(useViewerEmail()));
    identity.state = server();
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<p>undefined</p>");
    await load();
    expect(renderToStaticMarkup(createElement(Probe))).toBe(`<p>${BIA_KEY.toLowerCase()}</p>`);
  });
});

describe("conversations in server mode", () => {
  const bot = { id: "fox", tasks: [{ threadId: "old", private: true, updatedAt: 1 }, { threadId: "new", private: true, updatedAt: 2 }, { threadId: "main" }] };

  it("are each person's own, with nothing to wait for", () => {
    identity.state = server(["bots.manage"]);
    useTeamChats({});
    expect(teamChats()).toEqual({ teamId: "server", member: true, opened: [], perPerson: true });
    expect(ownChatOf(bot, teamChats()!)).toBe("new");
    const open = vi.fn();
    expect(openOwnTeamChat(vi.fn(), bot, open)).toBe(true);
    expect(open).toHaveBeenCalledWith("new");
  });

  it("have no Just me and Team sides", () => {
    identity.state = server();
    useTeamChats({});
    const shared = { id: "fox", threadId: "t", yourAccess: "chat", tasks: [{ threadId: "t", sharedChat: true }] };
    const view = teamSideView([shared], [{ id: "room" }], teamChats(), "me");
    expect(view.switchable).toBe(false);
    expect(view.bots).toEqual([shared]);
    expect(view.groups).toEqual([{ id: "room" }]);
    expect(teamThreadToOpen(shared, teamChats())).toBeNull();
  });

  it("are left alone in the local mode off a team", () => {
    useTeamChats({});
    expect(teamChats()).toBeNull();
  });
});
