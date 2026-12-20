import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";

vi.stubGlobal("window", { isSecureContext: true });
// Server mode, signed in as someone who holds every administrative permission.
const identity = vi.hoisted(() => ({ state: { status: "server", me: { person: { id: "u1", email: "ada@acme.test", name: "Ada" }, permissions: ["server.manage", "bots.manage", "bots.trust", "usage.manage", "people.manage", "connectors.manage", "bots.create", "providers.manage"] } } as unknown }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => identity.state, currentIdentity: () => identity.state }));
const fixture = vi.hoisted(() => ({ config: null as unknown, menuOpen: false, computerMcp: true }));
// Static markup never runs the click that opens the menu; this renders it open.
vi.mock("./MenuMotion", async (importOriginal) => ({
  ...await importOriginal<typeof import("./MenuMotion")>(),
  useMenuMotion: () => ({ shown: fixture.menuOpen, closing: false, className: "", exitProps: {} }),
}));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    useStore: () => ({
      state: {
        ...original.initialState,
        config: fixture.config ?? original.initialState.config,
        instances: [{
          instanceId: "test",
          driverKind: "grokAgent",
          displayName: "Grok",
          snapshot: { state: "available" },
          capabilities: { computerMcp: fixture.computerMcp, browserMcp: true },
        } as InstanceInfo],
      },
      dispatch: vi.fn(),
    }),
  };
});
const { PlaceChip, usePlaceAvailability, usePlaceMenuItem } = await import("./PlaceChip");
afterAll(() => vi.unstubAllGlobals());

const bot = {
  id: "bot",
  threadId: "thread",
  name: "Rio",
  title: "",
  description: "",
  color: "green",
  notifications: true,
  unread: false,
  busy: false,
  messages: [],
  computer: "local",
  modelSelection: { instanceId: "test", model: "grok-4.6" },
} as Bot;

describe("PlaceChip composer trigger", () => {
  it("is icon-only, with the place name in the accessible name and tooltip", () => {
    const html = renderToStaticMarkup(createElement(PlaceChip, {
      bot,
      live: false,
      onPin: () => {},
    } satisfies ComponentProps<typeof PlaceChip>));
    expect(html).toContain('data-testid="place-chip"');
    expect(html).toContain('aria-label="Where this conversation works: Off"');
    expect(html).toContain("Off — From this bot&#x27;s Works on setting");
    expect(html).not.toContain("disabled");
  });
});

describe("the menu's first row", () => {
  afterEach(() => { fixture.menuOpen = false; });
  const rows = (props: Partial<ComponentProps<typeof PlaceChip>>) => {
    fixture.menuOpen = true;
    const html = renderToStaticMarkup(createElement(PlaceChip, { bot, live: false, onPin: () => {}, ...props }));
    return {
      html,
      rows: html.split('role="menuitemradio"').slice(1).map((row) => ({
        checked: row.startsWith(' aria-checked="true"'),
        text: row.slice(row.indexOf(">") + 1, row.indexOf("</button>"))
          .replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim(),
      })),
    };
  };

  it("is Auto itself for a bot on Auto, selected while the conversation has no pin", () => {
    const { html, rows: menu } = rows({ bot: { ...bot, computer: undefined } });
    expect(menu[0]).toEqual({ checked: true, text: "Auto Picks the right place for each task" });
    expect(html).not.toContain("Follow this bot");
    expect(html).toContain('aria-label="Where this conversation works: Auto"');
    expect(menu).toHaveLength(3);
    expect(menu.filter((row) => row.text.startsWith("Auto"))).toHaveLength(1);
  });

  it("stays Auto, unchecked, when the conversation is pinned elsewhere", () => {
    const { html, rows: menu } = rows({ bot: { ...bot, computer: undefined }, task: { surface: "browser" } });
    expect(menu[0]).toEqual({ checked: false, text: "Auto Picks the right place for each task" });
    expect(menu.find((row) => row.checked)?.text).toMatch(/^Browser /);
    expect(html).toContain('aria-label="Where this conversation works: Browser"');
  });

  it("keeps Auto checked for the place Auto picked, which is no pin of the person's", () => {
    const { html, rows: menu } = rows({ bot: { ...bot, computer: undefined }, task: { surface: "browser", surfaceAuto: true } });
    expect(menu[0]).toEqual({ checked: true, text: "Auto Picks the right place for each task" });
    expect(menu.filter((row) => row.checked)).toHaveLength(1);
    expect(html).toContain('aria-label="Where this conversation works: Browser"');
    expect(html).toContain("Browser — From this bot&#x27;s Works on setting");
    expect(html).not.toContain("text-accent hover:text-accent");
  });

  it("keeps following the bot's setting when the bot works on a specific place", () => {
    const { html, rows: menu } = rows({ bot: { ...bot, computer: "local" } });
    expect(menu[0]).toEqual({ checked: true, text: "Follow this bot's setting Currently Off" });
    expect(html).not.toContain("Picks the right place for each task");
  });
});

describe("the phone's place menu", () => {
  it("keeps Auto checked for the place Auto picked, and still lets the person pin that place", () => {
    const onPin = vi.fn();
    let item: ReturnType<typeof usePlaceMenuItem> | undefined;
    function Probe() {
      item = usePlaceMenuItem({ bot: { ...bot, computer: undefined }, task: { surface: "browser", surfaceAuto: true }, onPin });
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    const menu = item!.submenu!;
    expect(menu.filter((row) => row.active).map((row) => row.key)).toEqual(["place:follow"]);
    menu.find((row) => row.key === "place:browser")!.onSelect();
    expect(onPin).toHaveBeenCalledWith("browser");
  });
});

describe("a browser's page", () => {
  afterEach(() => { fixture.menuOpen = false; fixture.config = null; });
  const submenu = (of: Bot) => {
    let items: { label: unknown }[] = [];
    function Probe() { items = usePlaceMenuItem({ bot: of, onPin: () => {} }).submenu ?? []; return null; }
    renderToStaticMarkup(createElement(Probe));
    return items.map((item) => item.label);
  };

  it.each([true, false])("leaves This computer and the private desktop out of both menus, browser %s", (browser) => {
    fixture.config = { features: { browser }, browserEngine: { kind: "engine" } };
    fixture.menuOpen = true;
    const html = renderToStaticMarkup(createElement(PlaceChip, { bot: { ...bot, computer: undefined }, live: false, onPin: () => {} }));
    const rows = html.split('role="menuitemradio"').slice(1);
    expect(rows).toHaveLength(3);
    expect(html).not.toContain("This computer");
    expect(html).not.toContain("Private desktop");
    expect(submenu(bot)).toHaveLength(3);
    expect(submenu(bot)).not.toContain("This computer");
    expect(submenu(bot)).not.toContain("Private desktop");
  });

  it.each(["local", "vm"] as const)("shows a bot saved on %s as Browser while its browser is on", (computer) => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine" } };
    const html = renderToStaticMarkup(createElement(PlaceChip, { bot: { ...bot, computer }, live: false, onPin: () => {} }));
    expect(html).toContain('aria-label="Where this conversation works: Browser"');
  });

  it("shows it as Off once the bot's browser is off", () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine" } };
    const html = renderToStaticMarkup(createElement(PlaceChip, { bot: { ...bot, browser: false }, live: false, onPin: () => {} }));
    expect(html).toContain('aria-label="Where this conversation works: Off"');
  });
});

describe("the places a conversation can be pinned to", () => {
  it("reaches the cloud desktop and the browser, with no entry for this computer or a Local VM", () => {
    let seen: ReturnType<typeof usePlaceAvailability> | undefined;
    function Probe() { seen = usePlaceAvailability(bot); return null; }
    renderToStaticMarkup(createElement(Probe));
    expect(Object.keys(seen!)).toEqual(["cloud", "browser"]);
  });
});

describe("J11: the chip names a place's problem in the panel's words", () => {
  afterEach(() => { fixture.menuOpen = false; fixture.computerMcp = true; });

  it("greys out the cloud desktop for a model that can't use one, with the same few words and line", () => {
    fixture.computerMcp = false;
    fixture.menuOpen = true;
    const html = renderToStaticMarkup(createElement(PlaceChip, { bot, live: false, onPin: () => {} }));
    const row = html.split('role="menuitemradio"').slice(1).find((entry) => entry.includes("Cloud desktop"))!;
    expect(row).toContain('disabled=""');
    expect(row).toContain("Not with this model");
    expect(row).toContain("title=\"grok-4.6 can&#x27;t use a desktop. Choose a model that can, such as Claude or ChatGPT.\"");
  });
});
