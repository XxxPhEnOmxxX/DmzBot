// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
import { ContactsModal } from "./ContactsModal";
import type { MessengerContactsPage, MessengerContactView } from "../../../../shared/messengers";

const contact = (id: string, name: string | null, more: Partial<MessengerContactView> = {}): MessengerContactView => ({ id, name, phoneEnd: "4321", firstAt: 1, lastAt: Date.now() - 60_000, linked: false, person: null, blocked: [], ...more });

let root: Root, pages: MessengerContactsPage[], sent: { method: string; path: string }[], read: string[], answer: { status: number; body: object } | null, broken: boolean, onClose: ReturnType<typeof vi.fn<() => void>>;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async (manages = true, registers = false) => { await act(async () => root.render(h(ContactsModal, { channel: { id: "tg", name: "Front desk", manages }, registers, onClose }))); await settle(); };
const dialog = () => document.querySelector("[data-studio-modal]")!.textContent ?? "";
const buttons = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].filter((one) => !one.closest("[hidden]") && (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (name: string) => { await act(async () => buttons(name)[0]!.click()); await settle(); };

beforeEach(() => {
  setLocale("en");
  pages = [{ contacts: [contact("c1", "Ana")], next: null }]; sent = []; read = []; answer = null; broken = false; onClose = vi.fn<() => void>();
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET";
    if (method === "GET") {
      read.push(path);
      if (broken) return reply({ error: "no" }, 500);
      return reply(path.includes("after=") ? pages[1]! : pages[0]!);
    }
    sent.push({ method, path });
    return answer ? reply(answer.body, answer.status) : reply({ ok: true });
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("contacts of a channel", () => {
  it("shows who wrote, the end of the phone, and how they stand", async () => {
    pages[0]!.contacts = [contact("c1", "Ana", { person: { id: "p", name: "Rui" }, linked: true }), contact("c2", null, { blocked: ["asked"], lastAt: null })];
    await draw();
    expect(dialog()).toContain("Ana");
    expect(dialog()).toContain("4321");
    expect(dialog()).toContain("Linked to Rui");
    expect(dialog()).toContain("A contact with no name");
    expect(dialog()).toContain("Asked to get no more messages");
  });

  it("says when the name is one given by who asked for the message", async () => {
    pages[0]!.contacts = [contact("c1", "Ana"), contact("c2", "Rui", { nameSaid: true })];
    await draw();
    const rows = [...document.querySelectorAll("[data-contact]")].map((row) => row.textContent ?? "");
    expect(rows.map((row) => row.includes("Name given by whoever asked for the message"))).toEqual([false, true]);
  });

  it("has nothing to do with them for who does not manage the channel", async () => {
    await draw(false);
    for (const name of ["Block", "Delete contact"]) expect(buttons(name), name).toEqual([]);
  });

  it("blocks and unblocks, reading again", async () => {
    await draw();
    const before = read.length;
    await press("Block");
    expect(sent).toEqual([{ method: "POST", path: "/api/messengers/tg/contacts/c1/block" }]);
    expect(read.length).toBeGreaterThan(before);
  });

  it("unblocks only what an admin blocked", async () => {
    pages[0]!.contacts = [contact("c1", "Ana", { blocked: ["admin"] })];
    await draw();
    pages[0]!.contacts = [contact("c1", "Ana", { blocked: ["asked"] })];
    await press("Unblock");
    expect(sent).toEqual([{ method: "POST", path: "/api/messengers/tg/contacts/c1/unblock" }]);
    // What they asked stays: nothing here undoes it.
    expect(buttons("Unblock")).toEqual([]);
    expect(buttons("Block")).toHaveLength(1);
  });

  it("says what deleting takes and what stays, and only deletes after the yes", async () => {
    await draw();
    await press("Delete contact");
    expect(sent).toEqual([]);
    expect(dialog()).toContain("notes");
    expect(dialog()).toContain("files");
    expect(dialog()).toContain("scrambled mark");
    await press("Cancel");
    expect(sent).toEqual([]);
    await press("Delete contact");
    await press("Delete");
    expect(sent).toEqual([{ method: "DELETE", path: "/api/messengers/tg/contacts/c1" }]);
    expect(buttons("Delete")).toEqual([]);
  });

  it("says why the server refused, keeping the question open", async () => {
    answer = { status: 409, body: { error: "A backup is running." } };
    await draw();
    await press("Delete contact");
    await press("Delete");
    expect(dialog()).toContain("A backup is running.");
    expect(buttons("Delete")).toHaveLength(1);
  });

  it("goes on to the next page", async () => {
    pages = [{ contacts: [contact("c1", "Ana")], next: "5.c1" }, { contacts: [contact("c2", "Bia")], next: null }];
    await draw();
    await press("Show more");
    expect(read.at(-1)).toBe("/api/messengers/tg/contacts?after=5.c1");
    expect(dialog()).toContain("Ana");
    expect(dialog()).toContain("Bia");
    expect(buttons("Show more")).toEqual([]);
  });

  it("says when nobody wrote yet, and offers to try again when it could not be read", async () => {
    pages = [{ contacts: [], next: null }];
    await draw();
    expect(dialog()).toContain("Nobody has written yet.");
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    broken = true;
    await draw();
    broken = false;
    await press("Try again");
    expect(dialog()).toContain("Nobody has written yet.");
  });
});

describe("registering a contact by phone", () => {
  let asked: { path: string; mark?: string; operation: object }[], known: boolean;
  const LINE = "Registers the contact.", KNOWN = "This phone already belongs to a contact.";
  beforeEach(() => {
    asked = []; known = false;
    const read = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
      if (!path.startsWith("/api/studio/")) return read(path, init);
      const body = JSON.parse(String(init!.body)) as { operations: object[]; mark?: string };
      asked.push({ path, operation: body.operations[0]!, ...(body.mark && { mark: body.mark }) });
      const reply = (data: object, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
      if (path === "/api/studio/preview") return reply({ mark: "m", confirm: !known, lines: [known ? KNOWN : LINE], shown: [], gains: [], losses: [], hidden: false, undoable: false });
      pages = [{ contacts: [contact("c9", "Carla", { phoneEnd: "0101", lastAt: null }), ...pages[0]!.contacts], next: null }];
      return reply({ change: null, undoable: false });
    }));
  });

  const inputs = () => [...document.querySelectorAll<HTMLInputElement>("[data-studio-modal] form input")];
  const type = async (at: number, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(inputs()[at], value);
    inputs()[at]!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const fill = async (name = "Carla", phone = "+55 11 95555-0101") => { await draw(true, true); await press("Register contact"); await type(0, name); await type(1, phone); };
  const card = () => document.querySelector("[data-studio-inline-preview]");

  it("is offered to who manages the channel alone, and only where the kind takes it", async () => {
    await draw(false, true);
    expect(buttons("Register contact")).toEqual([]);
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await draw(true, false);
    expect(buttons("Register contact")).toEqual([]);
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await draw(true, true);
    expect(buttons("Register contact")).toHaveLength(1);
  });

  it("waits for both fields, shows what it does with one pair of buttons, and registers only after the yes", async () => {
    await draw(true, true);
    await press("Register contact");
    expect(buttons("Register")[0]!.disabled).toBe(true);
    await type(0, "  Carla ");
    await type(1, "+55 11 95555-0101");
    await press("Register");
    expect(asked).toEqual([{ path: "/api/studio/preview", operation: { op: "add_contact", channel: "tg", name: "Carla", phone: "+55 11 95555-0101" } }]);
    expect(card()!.textContent).toContain(LINE);
    expect(buttons("Cancel")).toHaveLength(1);
    expect(buttons("Register")).toEqual([]);
    await press("Apply");
    expect(asked.at(-1)).toMatchObject({ path: "/api/studio/apply", mark: "m" });
    expect(document.querySelector("[data-studio-field-notice]")!.textContent).toBe("Contact registered.");
    expect(dialog()).toContain("Carla");
    expect(inputs()).toEqual([]);
  });

  it("gives the question up on Cancel and brings its own buttons back", async () => {
    await fill();
    await press("Register");
    await press("Cancel");
    expect(card()).toBeNull();
    expect(buttons("Register")).toHaveLength(1);
    expect(asked.map((one) => one.path)).toEqual(["/api/studio/preview"]);
  });

  it("marks a number with no country code, ties the sentence to the field, takes the focus there and asks the server nothing", async () => {
    await fill("Carla", "11 95555-0101");
    await press("Register");
    const phone = inputs()[1]!;
    expect(phone.getAttribute("aria-invalid")).toBe("true");
    const said = phone.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent).join(" ");
    expect(said).toContain("starting with +");
    expect(document.activeElement).toBe(phone);
    expect(asked).toEqual([]);
    await type(1, "+55 11 95555-0101");
    expect(phone.getAttribute("aria-invalid")).toBeNull();
  });

  it("says the number is already a contact's, with nothing to apply, and stops saying it once the number changes", async () => {
    known = true;
    await fill();
    await press("Register");
    expect(dialog()).toContain(KNOWN);
    expect(buttons("Apply")).toEqual([]);
    expect(asked.map((one) => one.path)).toEqual(["/api/studio/preview"]);
    await type(1, "+55 11 95555-0102");
    expect(dialog()).not.toContain(KNOWN);
  });
});
