import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", async (importOriginal) => ({ ...await importOriginal<typeof import("@/state/store")>(), api }));

// As the route table answers, and as the older routes of server/index.ts do. The words are another language's: they are never read.
const PERMISSION = { errorKey: "serverError.identity.permission", errorParams: { permission: "connectors.manage" }, code: "permission", permission: "connectors.manage" };
const SCOPE = { errorKey: "serverError.auth.lacksScope", errorParams: { scope: "admin" } };
const refusal = (body: object = PERMISSION, status = 403) => Object.assign(new Error("proibido"), { status, body });

beforeEach(() => {
  vi.resetModules();
  api.mockReset();
});

it("stops asking for the engines' limits once the server says this session lacks the admin scope", async () => {
  api.mockRejectedValue(refusal());
  const { loadLimits } = await import("./limit-resets");
  await loadLimits();
  await loadLimits();
  await loadLimits(true);
  expect(api).toHaveBeenCalledTimes(1);
});

it("keeps asking after any other failure", async () => {
  api.mockRejectedValue(Object.assign(new Error("busy"), { status: 503 }));
  const { loadLimits } = await import("./limit-resets");
  await loadLimits();
  await loadLimits();
  expect(api).toHaveBeenCalledTimes(2);
});

it("asks for the connected apps once, and answers a refused session's later reads from that", async () => {
  api.mockRejectedValue(refusal());
  const { preloadConnectedApps } = await import("@/components/PluginsPanel");
  expect(await preloadConnectedApps()).toEqual({ services: {}, authoritative: true, refused: true });
  expect(await preloadConnectedApps(true)).toEqual({ services: {}, authoritative: true, refused: true });
  expect(api).toHaveBeenCalledTimes(1);
});

it("knows a refusal by what the answer carries, never by its words", async () => {
  const { lacksAdminScope } = await import("./admin-scope");
  expect([PERMISSION, SCOPE].map((body) => lacksAdminScope(refusal(body)))).toEqual([true, true]);
  // Another reason to refuse, another status, and a refusal with only words.
  for (const other of [refusal({ errorKey: "serverError.auth.crossOrigin" }), refusal({ code: "restarting" }), refusal(PERMISSION, 409), refusal({}), new Error("forbidden: this session lacks the admin scope"), null]) {
    expect(lacksAdminScope(other)).toBe(false);
  }
});

it("asks again once what this person may do was read again", async () => {
  const { unlessRefused } = await import("./admin-scope");
  await unlessRefused("/api/updates/clis", async () => { throw refusal(); }, null);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ person: { id: "p" }, permissions: ["server.manage"] }), { status: 200 })));
  await (await import("@/identity/use-identity")).reloadIdentity();
  vi.unstubAllGlobals();
  expect(await unlessRefused("/api/updates/clis", async () => "now", null)).toBe("now");
});

it("keeps the refusal of the connected apps when the Apps panel saves the nothing it shows", async () => {
  api.mockRejectedValue(refusal());
  const { preloadConnectedApps, rememberConnectorStatus } = await import("./connected-apps");
  await preloadConnectedApps();
  rememberConnectorStatus({}, true);
  expect(await preloadConnectedApps()).toMatchObject({ refused: true });
  // Once they may see them, what the panel shows is kept again.
  (await import("./admin-scope")).forgetRefusals();
  api.mockResolvedValue({ services: {} });
  await preloadConnectedApps();
  rememberConnectorStatus({ slack: { connected: true } }, true);
  expect(await preloadConnectedApps()).toEqual({ services: { slack: { connected: true } }, authoritative: true });
});

it("answers a refused route's later reads without asking, and leaves other routes alone", async () => {
  const { unlessRefused } = await import("./admin-scope");
  const request = vi.fn().mockRejectedValue(refusal());
  expect(await unlessRefused("/api/instances", request, null)).toBeNull();
  expect(await unlessRefused("/api/instances", request, null)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  expect(await unlessRefused("/api/live/call", async () => ({ call: null }), null)).toEqual({ call: null });
  await expect(unlessRefused("/api/live/call", async () => { throw new Error("offline"); }, null)).rejects.toThrow("offline");
});
