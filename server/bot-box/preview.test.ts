import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { MAX_PREVIEW_CONNECTIONS, PREVIEW_HOLD_MS, PreviewBoxes, previewHeld, previewPort } from "./preview.ts";
import { dialRelay, listenBoxRelay } from "./relay.ts";

const linuxBox = describe.skipIf(process.platform === "win32");
const MEMBER = "member-0123456789abcdef";

linuxBox("the preview of a bot's own box", () => {
  const cleanup: Array<() => void> = [];
  afterEach(() => { for (const step of cleanup.splice(0).reverse()) step(); });

  /** A box whose loopback this test is: it dials the relay as the box's bridge does. */
  const box = (boxes: PreviewBoxes, info: { botId: string; threadId: string | null; home?: string | null; reserved?: number[] }) => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-preview-"));
    const relay = listenBoxRelay(join(dir, "relay.sock"));
    const inside = dialRelay(relay.socketPath, 20);
    const remove = boxes.add({ home: null, ...info, reserved: new Set(info.reserved ?? [3128]) }, relay);
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }), remove, () => inside.close());
    return { remove, inside };
  };
  const listener = async () => {
    const server = createServer((socket) => socket.end("hello"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => server.close());
    return (server.address() as { port: number }).port;
  };
  const read = (socket: import("node:net").Socket) => new Promise<string>((resolve) => {
    let got = "";
    socket.on("data", (chunk) => { got += chunk; }).on("end", () => resolve(got));
  });

  it("reaches the port in the box of that bot's conversation, and no other", async () => {
    const boxes = new PreviewBoxes();
    box(boxes, { botId: "a", threadId: "t1" });
    const port = await listener();
    expect(await read((await boxes.connect("a", "t1", null, port))!)).toBe("hello");
    expect(await boxes.connect("b", "t1", null, port)).toBeNull();
    expect(await boxes.connect("a", "t2", null, port)).toBeNull();
    expect(await boxes.connect("a", "t2", MEMBER, port)).toBeNull();
  });

  it("serves a process several conversations share only where one person's home runs it", async () => {
    const boxes = new PreviewBoxes();
    box(boxes, { botId: "a", threadId: null, home: "team" });
    const port = await listener();
    expect(await boxes.connect("a", "t1", "team", port)).toBeNull();
    box(boxes, { botId: "a", threadId: null, home: MEMBER });
    expect(await boxes.connect("a", "t1", MEMBER, port)).not.toBeNull();
    expect(await boxes.connect("a", "t1", "member-fedcba9876543210", port)).toBeNull();
  });

  it("finds the box that has the port open, newest first", async () => {
    const boxes = new PreviewBoxes();
    box(boxes, { botId: "a", threadId: "t1" });
    const port = await listener();
    const dead = mkdtempSync(join(tmpdir(), "dmz-preview-"));
    const silent = listenBoxRelay(join(dead, "relay.sock"));
    cleanup.push(() => rmSync(dead, { recursive: true, force: true }), boxes.add({ botId: "a", threadId: "t1", home: null, reserved: new Set() }, silent));
    expect(await read((await boxes.connect("a", "t1", null, port))!)).toBe("hello");
  });

  it("answers nothing for a closed box, a port below 1024 or one the box itself uses", async () => {
    const boxes = new PreviewBoxes();
    const port = await listener();
    const mine = box(boxes, { botId: "a", threadId: "t1", reserved: [port] });
    expect(await boxes.connect("a", "t1", null, port)).toBeNull();
    expect(previewPort(80)).toBe(false);
    expect(previewPort(1023)).toBe(false);
    expect(previewPort(1024)).toBe(true);
    expect(previewPort(65_536)).toBe(false);
    mine.remove();
    expect(boxes.has("a", "t1", null)).toBe(false);
  });

  it("caps the connections open at once", async () => {
    const boxes = new PreviewBoxes();
    box(boxes, { botId: "a", threadId: "t1" });
    const server = createServer(() => {});
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const open: import("node:net").Socket[] = [];
    cleanup.push(() => server.close(), () => { for (const socket of open) socket.destroy(); });
    for (let index = 0; index < MAX_PREVIEW_CONNECTIONS; index++) open.push((await boxes.connect("a", "t1", null, port))!);
    expect(await boxes.connect("a", "t1", null, port)).toBeNull();
    open.pop()!.destroy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await boxes.connect("a", "t1", null, port)).not.toBeNull();
  }, 30_000);

  it("keeps the conversation's engine while someone watches the preview, for half an hour at most", () => {
    const boxes = new PreviewBoxes();
    let watching = true;
    const at = 1_000_000;
    boxes.hold("t1", () => watching, at);
    expect(previewHeld("t1", at + 60_000, boxes)).toBe(true);
    watching = false;
    expect(previewHeld("t1", at + 60_000, boxes)).toBe(false);
    watching = true;
    // Pages that keep connecting do not stretch it.
    boxes.hold("t1", () => watching, at + PREVIEW_HOLD_MS - 1);
    expect(previewHeld("t1", at + PREVIEW_HOLD_MS, boxes)).toBe(false);
    expect(previewHeld("t2", at, boxes)).toBe(false);
    expect(previewHeld(undefined, at, boxes)).toBe(false);
  });
});
