// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { GB } from "@/lib/storage-report-fixture";

const server = vi.hoisted(() => ({ reads: [] as string[], answer: (): Promise<unknown> => Promise.resolve({ level: null }) }));
vi.mock("@/state/api", () => ({ api: (path: string) => { server.reads.push(path); return server.answer(); } }));

import { DiskStatus } from "./DiskStatus";

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  server.reads = [];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const show = () => act(async () => { root.render(createElement(DiskStatus)); });
const disk = (level: "ok" | "warn" | "full", freeGb: number) => () =>
  Promise.resolve({ level, usedPercent: 100 - freeGb, totalBytes: 100 * GB, freeBytes: freeGb * GB, at: 1 });
const row = () => container.querySelector<HTMLElement>("[data-disk-level]");

describe("the server disk in Settings → Storage", () => {
  it.each([
    ["ok", 60, "New files are being accepted."],
    ["warn", 15, "The disk is getting full. Free up space before new files are refused."],
    ["full", 3, "The disk is almost full: new files are being refused. Delete files or chats to make room."],
  ] as const)("level %s: the free space and what it means", async (level, freeGb, words) => {
    server.answer = disk(level, freeGb);
    await show();
    expect(server.reads).toEqual(["/api/server/disk"]);
    expect(row()?.dataset.diskLevel).toBe(level);
    expect(row()?.textContent).toContain(`${freeGb} GB free`);
    expect(row()?.textContent).toContain(words);
  });

  it("says it is loading until the server answers", async () => {
    server.answer = () => new Promise(() => {});
    await show();
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Loading…");
    expect(row()).toBeNull();
  });

  it("a failed read shows the error with Try again, which reads once more", async () => {
    server.answer = () => Promise.reject(new Error("offline"));
    await show();
    expect(container.querySelector("[data-load-failed]")).not.toBeNull();
    server.answer = disk("ok", 60);
    await act(async () => { container.querySelector<HTMLButtonElement>("[data-load-failed] button")!.click(); });
    expect(server.reads).toHaveLength(2);
    expect(container.querySelector("[data-load-failed]")).toBeNull();
    expect(row()?.dataset.diskLevel).toBe("ok");
  });

  it("before the server's first reading: says so instead of looking empty", async () => {
    server.answer = () => Promise.resolve({ level: null });
    await show();
    expect(container.textContent).toContain("The server hasn't read the disk yet.");
    expect(row()).toBeNull();
  });
});
