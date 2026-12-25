import { describe, expect, it, vi } from "vitest";

import { createMcpDeclared } from "./mcp-declared.ts";

const listed = [{ name: "whoami", readOnlyHint: true }, { name: "wipe", destructiveHint: true }, { name: "plain" }];
function declared(options: { saved?: "read"; answer?: unknown; spec?: () => unknown } = {}) {
  const test = vi.fn(async () => (options.answer ?? { status: 200, body: { ok: true, tools: listed } }) as { status?: number; body?: unknown });
  return { test, fill: createMcpDeclared({ specOf: options.spec ?? (() => ({ url: "u" })), savedClass: () => options.saved, test }).fill };
}
const filled = async (fill: ReturnType<typeof declared>["fill"], tool: string, extra: Record<string, unknown> = {}) => {
  const body: Record<string, unknown> = { server: "crm", tool, arguments: {}, ...extra };
  await fill("b1", body);
  return body;
};

describe("what a server declares, for a door that was not told (2026-12-13-13, F4c2)", () => {
  it("adds the server's own hints to a call nothing else classifies, listing its tools once", async () => {
    const d = declared();
    expect(await filled(d.fill, "whoami")).toMatchObject({ readOnlyHint: true });
    expect(await filled(d.fill, "wipe")).toMatchObject({ destructiveHint: true });
    expect(await filled(d.fill, "plain")).not.toHaveProperty("readOnlyHint");
    expect(d.test).toHaveBeenCalledTimes(1);
  });

  it("does not start the server for a saved class, a name that reads, or a caller that already said", async () => {
    const saved = declared({ saved: "read" });
    await filled(saved.fill, "whoami");
    const d = declared();
    await filled(d.fill, "list_contacts");
    await filled(d.fill, "whoami", { readOnlyHint: false });
    expect([saved.test.mock.calls.length, d.test.mock.calls.length]).toEqual([0, 0]);
  });

  it("leaves the call as it came when the tools cannot be listed, and asks again next time", async () => {
    const d = declared({ answer: { status: 429 } });
    expect(await filled(d.fill, "whoami")).not.toHaveProperty("readOnlyHint");
    await filled(d.fill, "whoami");
    expect(d.test).toHaveBeenCalledTimes(2);
    const broken = createMcpDeclared({ specOf: () => ({}), savedClass: () => undefined, test: async () => { throw new Error("no"); } });
    await expect(filled(broken.fill, "whoami")).resolves.not.toHaveProperty("readOnlyHint");
  });

  it("lists again once the server's configuration changed", async () => {
    let url = "a";
    const d = declared({ spec: () => ({ url }) });
    await filled(d.fill, "whoami");
    url = "b";
    await filled(d.fill, "whoami");
    expect(d.test).toHaveBeenCalledTimes(2);
  });

  it("asks nothing about a server the configuration does not have", async () => {
    const d = declared({ spec: () => undefined });
    await filled(d.fill, "whoami");
    await d.fill("b1", null);
    expect(d.test).not.toHaveBeenCalled();
  });
});
