import { describe, expect, it } from "vitest";

import type { MessengerChannel, MessengerLink } from "../identity/messengers.ts";
import { createAttend, type AttendDeps } from "./attend.ts";
import { testLink } from "./testing/link.ts";

const link = (id: string, bot: string | null, more: Partial<MessengerLink> = {}): MessengerLink => testLink({ id, to: bot === null ? { own: true } : { bot }, strangers: false, default: false, ...more });
const NAMES: Record<string, string> = { orders: "Orders", press: "Prensa São João", "of-lia": "Lia's helper", "of-bo": "Bo's helper", x: "X" };

/** Lia uses every bot but `closed`; the bots in `dead` no longer serve. */
function fixture(links: MessengerLink[], { owner = null as string | null, closed = [] as string[], dead = [] as string[], matter = [] as string[] } = {}) {
  const own: Record<string, string> = { lia: "of-lia", bo: "of-bo" };
  const botOf: AttendDeps["messengers"]["botOf"] = (one, person) => "bot" in one.to ? one.to.bot : person === undefined ? null : own[person] ?? null;
  const deps: AttendDeps = {
    messengers: {
      channel: () => ({ id: "c", owner } as MessengerChannel), linksOf: () => links, botOf,
      linkFor: (_channel, bot, person) => dead.includes(bot) ? null : links.find((one) => botOf(one, person) === bot) ?? null,
    },
    uses: (_person, bot) => !closed.includes(bot), nameOf: (bot) => NAMES[bot] ?? null,
    matter: (conversation, bot) => matter.includes(`${conversation}:${bot}`),
  };
  return createAttend(deps);
}
const DEFAULT = link("l1", "orders", { default: true }), PRESS = link("l2", "press");

describe("who answers a conversation", () => {
  it("is its owner, then the bot named in the first message, then the default", () => {
    const attends = fixture([DEFAULT, PRESS]);
    expect(attends({ channel: "c", owner: "press" }, "lia", "hi")).toEqual({ bot: "press", link: "l2", by: "owner", as: "person" });
    expect(attends({ channel: "c", owner: null }, "lia", "hi, prensa sao joao!")).toEqual({ bot: "press", link: "l2", by: "named", as: "person" });
    expect(attends({ channel: "c", owner: null }, "lia", "hi")).toEqual({ bot: "orders", link: "l1", by: "default", as: "person" });
  });

  it("stays with the owner when another is named", () => {
    expect(fixture([DEFAULT, PRESS])({ channel: "c", owner: "orders" }, "lia", "Prensa São João, please")).toMatchObject({ bot: "orders", by: "owner" });
  });

  it("starts over when the owner lost its link, its permission or itself", () => {
    expect(fixture([DEFAULT])({ channel: "c", owner: "press" }, "lia", "hi")).toMatchObject({ bot: "orders", by: "default" });
    expect(fixture([DEFAULT, link("l2", "press", { permissions: [] })])({ channel: "c", owner: "press" }, "lia", "hi")).toMatchObject({ bot: "orders", by: "default" });
    expect(fixture([DEFAULT, PRESS], { dead: ["press"] })({ channel: "c", owner: "press" }, "lia", "prensa são joão")).toMatchObject({ bot: "orders", by: "default" });
  });

  it("takes a name only whole, and none when two are named or the name is one letter", () => {
    const attends = fixture([DEFAULT, PRESS, link("l3", "x")]);
    for (const text of ["reorders are late", "Prensa São Joãozinho", "Orders and Prensa São João", "X"]) expect(attends({ channel: "c", owner: null }, "lia", text), text).toMatchObject({ by: "default" });
    expect(attends({ channel: "c", owner: null }, "lia", "@Orders: hi")).toMatchObject({ bot: "orders", by: "named" });
  });

  it("is each one's own bot by a link to the own bot, and nobody's for who has no account", () => {
    const attends = fixture([link("l1", null, { default: true })]);
    expect(attends({ channel: "c", owner: null }, "lia", "hi")).toMatchObject({ bot: "of-lia", as: "person" });
    expect(attends({ channel: "c", owner: null }, "bo", "hi")).toMatchObject({ bot: "of-bo" });
    expect(attends({ channel: "c", owner: "of-lia" }, "bo", "Lia's helper")).toMatchObject({ bot: "of-bo", by: "default" });
    expect(attends({ channel: "c", owner: null }, null, "hi")).toEqual({ refuse: "strangers" });
  });
});

describe("whoever is unknown", () => {
  it("is answered only by a link that takes strangers", () => {
    expect(fixture([DEFAULT])({ channel: "c", owner: null }, null, "hi")).toEqual({ refuse: "strangers" });
    expect(fixture([link("l1", "orders", { default: true, strangers: true })])({ channel: "c", owner: null }, null, "hi")).toEqual({ bot: "orders", link: "l1", by: "default", as: "contact" });
  });

  it("is what a person without the bot is to it", () => {
    expect(fixture([DEFAULT], { closed: ["orders"] })({ channel: "c", owner: null }, "lia", "hi")).toEqual({ refuse: "strangers" });
    expect(fixture([link("l1", "orders", { default: true, strangers: true })], { closed: ["orders"] })({ channel: "c", owner: null }, "lia", "hi")).toMatchObject({ bot: "orders", as: "contact" });
  });

  it("is everyone but the owner, on a channel of one's own", () => {
    const attends = fixture([DEFAULT], { owner: "lia" });
    expect(attends({ channel: "c", owner: null }, "lia", "hi")).toMatchObject({ as: "person" });
    expect(attends({ channel: "c", owner: null }, "bo", "hi")).toEqual({ refuse: "strangers" });
  });
});

it("says why nobody answers", () => {
  expect(fixture([])({ channel: "c", owner: null }, "lia", "hi")).toEqual({ refuse: "no-bot" });
  expect(fixture([DEFAULT], { dead: ["orders"] })({ channel: "c", owner: null }, "lia", "hi")).toEqual({ refuse: "no-bot" });
  expect(fixture([link("l1", "orders", { default: true, permissions: ["media"] })])({ channel: "c", owner: null }, "lia", "hi")).toEqual({ refuse: "no-permission" });
});

describe("whoever got a matter a bot opened", () => {
  it("is answered by that bot, about it alone, though the link takes nobody unknown", () => {
    const attends = fixture([DEFAULT, PRESS], { matter: ["v:press"] });
    expect(attends({ channel: "c", owner: "press", id: "v" }, null, "it arrived")).toEqual({ bot: "press", link: "l2", by: "owner", as: "contact", matter: true });
    expect(attends({ channel: "c", owner: "press", id: "w" }, null, "hi"), "another conversation").toEqual({ refuse: "strangers" });
    expect(attends({ channel: "c", owner: null, id: "v" }, null, "Prensa São João"), "nobody has it").toEqual({ refuse: "strangers" });
  });

  it("is one more unknown where the link takes them, and needs the link still to reply", () => {
    const open = fixture([link("l2", "press", { strangers: true })], { matter: ["v:press"] });
    expect(open({ channel: "c", owner: "press", id: "v" }, null, "hi")).toEqual({ bot: "press", link: "l2", by: "owner", as: "contact" });
    const mute = fixture([link("l2", "press", { permissions: [] })], { matter: ["v:press"] });
    expect(mute({ channel: "c", owner: "press", id: "v" }, null, "hi")).toEqual({ refuse: "no-permission" });
  });
});
