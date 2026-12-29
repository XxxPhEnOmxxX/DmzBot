// The WhatsApp connection as the image ships it: one file, with its WebAssembly beside it and no node_modules in reach.
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { bundleWhatsAppLine } from "../../../scripts/bundle-whatsapp-line.mjs";
import { SERVER_ROOT } from "../../proxy-paths.ts";
import { mediaSink, type Incoming } from "../driver.ts";
import { fixture, WAIT } from "../testing/whatsapp-qr-fixture.ts";
import { lineFile } from "./whatsapp-qr-link.ts";

let out: string;
const shipped = () => join(out, "messengers", "drivers", "whatsapp-qr.worker.js"), turned = () => join(out, "messengers", "testing", "whatsapp-qr-test.worker.js");
beforeAll(async () => {
  out = realpathSync(mkdtempSync(join(tmpdir(), "dmz-line-bundle-")));
  await bundleWhatsAppLine({ outdir: out });
  await bundleWhatsAppLine({ outdir: out, entry: "messengers/testing/whatsapp-qr-test.worker.ts" });
}, 60_000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("the WhatsApp connection in the image", () => {
  it("pairs, talks both ways and brings a file", async () => {
    const f = await fixture({ line: pathToFileURL(turned()) }), ana = f.fake.person("5511900000002", "90000000000002"), bytes = randomBytes(300_000);
    await f.ready();
    await ana.write("bom dia");
    await vi.waitFor(() => { expect(f.received).toHaveLength(1); }, WAIT);
    const first = f.received[0]!.message as Extract<Incoming, { is: "message" }>, connection = f.supervisor.connectionOf("one")!;
    expect(first.text).toBe("bom dia");
    expect(await connection.send({ conversation: first.conversation.id, id: "row-1-0", reply: true, text: "olá" })).toMatchObject({ is: "sent" });
    expect(f.fake.sent.map(({ text }) => text)).toEqual(["olá"]);
    await ana.write({ documentMessage: { ...f.fake.files.keep(bytes, "document"), fileName: "nota.pdf" } }, undefined, { attrs: { type: "media" } });
    await vi.waitFor(() => { expect(f.received).toHaveLength(2); }, WAIT);
    const got: Buffer[] = [];
    await connection.media((f.received[1]!.message as typeof first).media![0]!.ref, mediaSink(1_000_000, async (part) => { got.push(Buffer.from(part)); }));
    expect(Buffer.concat(got).equals(bytes)).toBe(true);
  }, 60_000);

  it("starts the thread that ships, which asks for its session before it reaches anything", async () => {
    const worker = new Worker(shipped(), { env: {}, execArgv: [], stdout: true, stderr: true });
    try {
      const first = await new Promise((done, fail) => { worker.once("message", done); worker.once("error", fail); worker.once("exit", (code) => fail(new Error(`exit ${code}`))); });
      expect(first).toMatchObject({ id: expect.any(Number) });
    } finally { await worker.terminate(); }
  });

  it("is where the server looks for it, in the source and in the image", () => {
    expect(lineFile().href).toBe(pathToFileURL(join(SERVER_ROOT, "messengers", "drivers", "whatsapp-qr.worker.ts")).href);
    const script = readFileSync(join(SERVER_ROOT, "..", "scripts", "bundle-server.mjs"), "utf8");
    expect(script).toContain("await bundleWhatsAppLine({ outdir })");
    for (const file of ["simd", "nosimd"]) expect(existsSync(join(out, "messengers", "drivers", "wasm", `${file}.wasm`))).toBe(true);
    for (const notice of ["LICENSES.txt", "baileys-core-THIRD_PARTY_LICENSES.md"]) expect(script).toContain(`join(root, "third_party", "baileys", "${notice}")`);
  });
});
