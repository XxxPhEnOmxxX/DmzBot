// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { channelCatalog } from "../../../server/event-channels/catalog";
import { FLOW_MAX_BYTES } from "../../../shared/event-channel";
import type { ChannelFileConflict, ChannelFileValues, ChannelView } from "../../../shared/event-channel-view";

const server = vi.hoisted(() => ({ api: vi.fn<(path: string, init?: { method?: string; body?: string }) => Promise<unknown>>(), saved: vi.fn<(blob: Blob, name: string) => void>(), file: vi.fn<(path: string) => Promise<Response>>() }));
vi.mock("@/state/store", () => ({ api: server.api }));
vi.mock("@/lib/relay-server", () => ({ serverFetch: server.file }));
vi.mock("@/lib/save-blob", () => ({ saveBlob: server.saved }));
const { ChannelExport } = await import("./ChannelExport");
const { ChannelImport } = await import("./ChannelImport");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const view = { id: "ch_1", name: "Ordens de Serviço", revision: 3 } as ChannelView;
const flow = { format: 1, id: "orders", version: "1.0.0", name: "Ordens de Serviço", nodes: [{ id: "rules", type: "decide", name: "Regras" }, { id: "call", type: "wake" }], links: [] };
/** Not as this page would write it: what is saved is the server's own text. */
const TEXT = `${JSON.stringify(flow)}  \n`;
const refusal = (status: number, body: object) => Object.assign(new Error("refused"), { status, body });
let container: HTMLDivElement, root: Root, values: ChannelFileValues[];
const onImported = vi.fn<(channel: ChannelView) => void>(), onChanged = vi.fn(), botName = (id: string) => ({ b1: "Pepper" })[id] ?? "A bot you don't see";
const button = (name: RegExp) => [...document.querySelectorAll("button")].find((one) => name.test(one.textContent!))!;
const click = (name: RegExp) => act(async () => button(name).click());
const dialog = () => document.querySelector<HTMLElement>("[role=alertdialog]"), alert = () => container.querySelector("[role=alert]")?.textContent ?? "";
const writes = () => server.api.mock.calls.filter(([, init]) => init?.method !== undefined).map(([path, init]) => [init!.method, path, JSON.parse(init!.body!) as unknown]);
const choose = (text: string) => act(async () => {
  const input = container.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File([text], "flow.json")] });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise((done) => setTimeout(done, 0));
});
const importer = (channel?: ChannelView) => act(async () => root.render(createElement(ChannelImport, { channel, botName, onImported })));
const conflict: ChannelFileConflict = { confirm: null, texts: [], otherFlow: null, leaving: [] };

beforeEach(() => {
  values = [];
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  server.saved.mockReset(); onImported.mockReset(); onChanged.mockReset();
  server.file.mockReset().mockImplementation(async () => new Response(TEXT, { headers: { "content-disposition": 'attachment; filename="ordens-de-servico.json"', "x-channel-revision": "3" } }));
  server.api.mockReset().mockImplementation(async (path) => (path.endsWith("/catalog") ? channelCatalog() : { channel: view, flow, slots: {}, log: true, fileValues: values }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

describe("exporting a channel", () => {
  const show = () => act(async () => root.render(createElement(ChannelExport, { channel: view, onChanged })));
  it("downloads the server's file at once when its rules carry no value", async () => {
    await show();
    await click(/^Export/);
    expect(dialog()).toBeNull();
    const [blob, name] = server.saved.mock.lastCall!;
    expect(name).toBe("ordens-de-servico.json");
    expect(await blob.text()).toBe(TEXT);
  });
  it("says first which rules carry values, and downloads only after a yes", async () => {
    values = [{ node: "rules", field: "customer", count: 3, personal: true }, { node: "rules", field: "status", count: 1, personal: false }];
    await show();
    await click(/^Export/);
    expect(server.saved).not.toHaveBeenCalled();
    expect(dialog()!.textContent).toMatch(/Regras.*customer.*3 values.*personal/s);
    expect(dialog()!.textContent).toMatch(/status.*1 value/s);
    await click(/^Cancel/);
    expect(server.saved).not.toHaveBeenCalled();
    await click(/^Export/);
    await click(/^Download/);
    expect(server.saved).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
  });
  it("downloads the very file it warned about, though the channel changes meanwhile", async () => {
    values = [{ node: "rules", field: "status", count: 1, personal: false }];
    await show();
    await click(/^Export/);
    server.file.mockResolvedValue(new Response("newer"));
    await click(/^Download/);
    expect(await server.saved.mock.lastCall![0].text()).toBe(TEXT);
  });
  it("reads both again when the channel changed between the file and its warning, and gives up if it goes on changing", async () => {
    values = [{ node: "rules", field: "status", count: 1, personal: false }];
    server.file.mockImplementationOnce(async () => new Response("older", { headers: { "x-channel-revision": "2" } }));
    await show();
    await click(/^Export/);
    await click(/^Download/);
    expect(await server.saved.mock.lastCall![0].text()).toBe(TEXT);
    expect(onChanged).not.toHaveBeenCalled();
    server.saved.mockReset(); values = [];
    server.file.mockImplementation(async () => new Response("older", { headers: { "x-channel-revision": "2" } }));
    await click(/^Export/);
    expect(server.saved).not.toHaveBeenCalled();
    expect(alert()).toContain("This channel changed");
    expect(onChanged, "what the person is told to check is read again").toHaveBeenCalledOnce();
  });
  it("downloads nothing when the flow repeats a secret, and says so", async () => {
    server.file.mockImplementation(async () => Response.json({ problems: [{ code: "kept-secret", node: "rules", message: "" }] }, { status: 400 }));
    await show();
    await click(/^Export/);
    expect(server.saved).not.toHaveBeenCalled();
    expect(alert()).toMatch(/Regras.*repeats a secret/s);
  });
});

describe("importing a channel", () => {
  const file = JSON.stringify(flow);
  const answer = (first: object, then: unknown = { channel: view }) => server.api.mockImplementation(async (path, init) => { if (path.endsWith("/catalog")) return channelCatalog(); if (!(JSON.parse(init!.body!) as { confirmed?: true }).confirmed) throw refusal(409, first); return then; });
  it("shows every text whole before it makes a channel, and makes it on a yes", async () => {
    const text = `Start\n${"word ".repeat(2_000)}End`;
    answer({ ...conflict, texts: [{ node: "call", option: "instructions", text }] });
    await importer();
    await choose(file);
    expect(writes()).toEqual([["POST", "/api/event-channels/file", { file }]]);
    expect(dialog()!.querySelector("textarea")!.value).toBe(text);
    expect(dialog()!.textContent).toMatch(/Wake a bot.*Instructions/s);
    expect(onImported).not.toHaveBeenCalled();
    await click(/^Create channel/);
    expect(writes()[1]).toEqual(["POST", "/api/event-channels/file", { file, confirmed: true }]);
    expect(onImported).toHaveBeenCalledWith(view);
    expect(dialog()).toBeNull();
  });
  it("says before it updates one that the file is of another flow, who leaves, and what the card would", async () => {
    answer({ confirm: { title: { key: "eventChannel.card.title.change" }, says: [], asks: [{ key: "eventChannel.card.case.log" }] }, texts: [], otherFlow: { from: { id: "orders", name: "Orders" }, to: { id: "inbox", name: "Shared inbox" } }, leaving: [{ slot: "north", bots: ["b1", "b9"] }, { slot: "south", unit: "u_sales", name: "Sales" }] });
    await importer(view);
    await choose(file);
    const says = dialog()!.textContent!;
    expect(says).toMatch(/another flow.*Shared inbox.*Orders/s);
    expect(says).toContain("Pepper"); expect(says).toContain("A bot you don't see"); expect(says).toContain("Sales"); expect(says).not.toContain("b9");
    expect(says).toContain("The channel stops keeping its log.");
    await click(/^Update channel/);
    expect(writes().at(-1)).toEqual(["PUT", "/api/event-channels/ch_1/file", { revision: 3, file, confirmed: true }]);
  });
  it("writes nothing when the person says no, and takes the same file again", async () => {
    answer(conflict);
    await importer();
    await choose(file);
    await click(/^Cancel/);
    expect(writes()).toHaveLength(1);
    expect(onImported).not.toHaveBeenCalled();
    await choose(file);
    expect(dialog()).not.toBeNull();
  });
  it("tells what is wrong with a file, and what a channel in use would lack", async () => {
    server.api.mockRejectedValue(refusal(400, { problems: [{ code: "unknown-entry", name: "enrich", message: "" }] }));
    await importer(view);
    await choose(file);
    expect(alert()).toContain("enrich");
    server.api.mockRejectedValue(refusal(409, { lacks: [{ code: "slot-empty", slot: "third" }] }));
    await choose(file);
    expect(alert()).toContain("third");
    server.api.mockRejectedValue(refusal(409, { revision: 4 }));
    await choose(file);
    expect(alert()).toMatch(/changed/i);
    expect(dialog()).toBeNull();
  });
  it("says so of a file that is no flow, and of another flow with the same name", async () => {
    server.api.mockRejectedValue(refusal(400, { problems: [{ code: "shape", message: "" }] }));
    await importer(view);
    await choose("{ nope");
    expect(alert()).toMatch(/not a channel's file/i);
    answer({ ...conflict, otherFlow: { from: { id: "a", name: "Orders" }, to: { id: "b", name: "Orders" } } });
    await choose(file);
    expect(dialog()!.textContent).toMatch(/another flow with the same name, “Orders”/);
  });
  it("sends no file larger than a flow may be", async () => {
    await importer();
    await choose("é".repeat(FLOW_MAX_BYTES / 2 + 1));
    expect(server.api).not.toHaveBeenCalled();
    expect(alert()).toMatch(/too large/i);
  });
});
