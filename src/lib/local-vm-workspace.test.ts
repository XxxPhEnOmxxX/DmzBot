import { afterEach, describe, expect, it, vi } from "vitest";

const relay = vi.hoisted(() => ({ serverFetch: vi.fn() }));
vi.mock("./relay-server", () => ({ serverFetch: relay.serverFetch }));

import {
  openLocalVmViewer,
  readyLocalVmViewerUrl,
  sanitizeLocalVmWorkspaceStatus,
} from "./local-vm-workspace";

describe("Local VM workspace status", () => {
  const ready = {
    mode: "per-bot",
    max_instances: 2,
    container: "running",
    network: "loopback",
    security: "hardened",
    persistence: "durable",
    desktopReady: true,
    ready: true,
    viewer_url: "http://127.0.0.1:6080/vnc.html#password=secret",
    problem: "must not enter state",
  };

  it("retains only normalized readiness facts and drops URL and arbitrary text", () => {
    const status = sanitizeLocalVmWorkspaceStatus(ready);
    expect(status).toEqual({
      mode: "per-bot",
      maxInstances: 2,
      container: "running",
      network: "loopback",
      security: "hardened",
      persistence: "durable",
      desktopReady: true,
      ready: true,
    });
    expect(status).not.toHaveProperty("viewer_url");
    expect(status).not.toHaveProperty("problem");
  });

  it("fails closed when any required readiness guard is unsafe", () => {
    expect(sanitizeLocalVmWorkspaceStatus({ ...ready, network: "unsafe" }).ready).toBe(false);
    expect(sanitizeLocalVmWorkspaceStatus({ ...ready, desktopReady: false }).ready).toBe(false);
    expect(readyLocalVmViewerUrl({ ...ready, security: "unsafe" })).toBeNull();
  });

  it("returns a ready URL only for the immediate native-view handoff", () => {
    expect(readyLocalVmViewerUrl(ready)).toBe(ready.viewer_url);
  });
});

describe("opening the viewer in the browser", () => {
  afterEach(() => { vi.unstubAllGlobals(); relay.serverFetch.mockReset(); });
  const viewerUrl = "http://127.0.0.1:6080/vnc.html#password=secret";
  const answer = (body: unknown, ok = true) => relay.serverFetch.mockResolvedValue({ ok, json: async () => body });

  it("opens a ready viewer address in a new tab, without opener or referrer", async () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    answer({ mode: "per-bot", max_instances: 2, container: "running", network: "loopback", security: "hardened", persistence: "durable", desktopReady: true, ready: true, viewer_url: viewerUrl });
    await openLocalVmViewer("Watch");
    expect(open).toHaveBeenCalledExactlyOnceWith(viewerUrl, "_blank", "noopener,noreferrer");
  });

  it("opens nothing while the VM is not ready or the server refuses", async () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    answer({ ready: false, viewer_url: viewerUrl });
    await openLocalVmViewer("Watch");
    answer({}, false);
    await openLocalVmViewer("Watch");
    expect(open).not.toHaveBeenCalled();
  });
});
