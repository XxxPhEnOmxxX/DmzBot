import { afterEach, describe, expect, it, vi } from "vitest";
import { applyChange, blockOf, operationOf, previewChange, undoChange } from "./change-api";

const preview = { mark: "m1", confirm: true, lines: ["Põe A em Fiscal."], shown: [], gains: [], losses: [], hidden: false, undoable: true };
const answer = (status: number, body: unknown) => vi.fn(async (..._sent: [RequestInfo | URL, RequestInit?]) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const sent = (call: ReturnType<typeof answer>) => { const [path, init] = call.mock.calls[0]!; return [String(path), JSON.parse(String(init?.body ?? "null"))]; };
afterEach(() => vi.unstubAllGlobals());

describe("what is sent", () => {
  it("is the operation of each drop", () => {
    expect(operationOf("bot:a", { kind: "arrange", parent: "company", after: null, side: "left" })).toEqual({ op: "arrange", node: "bot:a", parent: "company", after: null, side: "left" });
    expect(operationOf("bot:a", { kind: "arrange", parent: "unit:x", after: "bot:b" })).toEqual({ op: "arrange", node: "bot:a", parent: "unit:x", after: "bot:b" });
    expect(operationOf("bot:a", { kind: "move", unit: "unit:x", allowed: true })).toEqual({ op: "move_bot", bot: "a", group: "x" });
    expect(operationOf("bot:a", { kind: "move", unit: null, allowed: true })).toEqual({ op: "move_bot", bot: "a", group: "none" });
    expect(operationOf("unit:x", { kind: "move", unit: "unit:y", allowed: true })).toEqual({ op: "change_group", group: "x", parent: "y" });
    expect(operationOf("unit:x", { kind: "move", unit: null, allowed: true })).toEqual({ op: "change_group", group: "x", parent: "top" });
    const release = { family: "app", name: "gmail" } as const, item = "bot:a/app/gmail";
    expect(operationOf(item, { kind: "move", unit: "unit:x", allowed: true, release })).toEqual({ op: "release_resource", family: "app", name: "gmail", node: "unit:x" });
    expect(operationOf(item, { kind: "move", unit: null, allowed: true, release })).toEqual({ op: "release_resource", family: "app", name: "gmail", node: "company" });
  });
  it("is the operation of an item's switch, and none for an item that has no switch", () => {
    const item = (family: string, op: string, more = {}) => ({ id: "i", holder: "bot:a", family, name: "estoque", meaning: "granted" as const, origin: { kind: "inherited" as const }, can: [{ op, allowed: true }], ...more });
    expect(blockOf(item("mcp", "set_bot_servers"), true)).toEqual({ op: "set_bot_servers", bot: "a", server: "estoque", blocked: true });
    expect(blockOf(item("app", "set_bot_app"), false)).toEqual({ op: "set_bot_app", bot: "a", app: "estoque", blocked: false });
    expect(blockOf(item("skill", "set_bot_skill"), true)).toEqual({ op: "set_bot_skill", bot: "a", skill: "estoque", blocked: true });
    expect(blockOf(item("mcp", "withdraw_resource", { holder: "unit:pay" }), true)).toEqual({ op: "withdraw_resource", family: "mcp", name: "estoque", node: "unit:pay" });
    expect(blockOf(item("mcp", "withdraw_resource", { holder: "unit:pay" }), false)).toBeNull();
    expect(blockOf(item("memory", "read"), true)).toBeNull();
  });
  it("asks for the preview, and applies with its mark", async () => {
    const operation = operationOf("bot:a", { kind: "move", unit: "unit:x", allowed: true });
    const asked = answer(200, preview);
    vi.stubGlobal("fetch", asked);
    expect(await previewChange(operation)).toEqual({ ok: true, data: preview });
    expect(sent(asked)).toEqual(["/api/studio/preview", { operations: [operation] }]);
    const applied = answer(200, { change: "c1", undoable: true });
    vi.stubGlobal("fetch", applied);
    expect(await applyChange(operation, "m1")).toEqual({ ok: true, data: { change: "c1", undoable: true } });
    expect(sent(applied)).toEqual(["/api/studio/apply", { operations: [operation], mark: "m1" }]);
  });
  it("undoes by the id of the change", async () => {
    const undone = answer(200, {});
    vi.stubGlobal("fetch", undone);
    expect((await undoChange("c1")).ok).toBe(true);
    expect(sent(undone)[0]).toBe("/api/studio/changes/c1/undo");
    vi.stubGlobal("fetch", answer(200, { notice: "Fiscal ficou sem coordenador." }));
    expect(await undoChange("c1")).toEqual({ ok: true, data: { notice: "Fiscal ficou sem coordenador." } });
  });
});

describe("a refusal", () => {
  it("carries the server's words, and the new preview of a 409", async () => {
    vi.stubGlobal("fetch", answer(409, { error: "Algo mudou.", code: "changed", preview: { ...preview, mark: "m2" } }));
    expect(await applyChange({ op: "arrange", node: "bot:a", parent: "company", after: null }, "m1")).toEqual({ ok: false, message: "Algo mudou.", preview: { ...preview, mark: "m2" } });
    vi.stubGlobal("fetch", answer(409, { error: "Já foi desfeito.", code: "undone" }));
    expect(await undoChange("c1")).toEqual({ ok: false, message: "Já foi desfeito." });
  });
  it("without an answer says that the server was not reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const refused = await undoChange("c1");
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.message).toBeTruthy();
    expect(!refused.ok && refused.message).not.toContain("Failed to fetch");
  });
});
