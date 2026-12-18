// FakeChrome as a process (like fake-chrome-process.ts) whose preview pictures are held, for tests of the server's final
// screen settlement in server mode. A preview picture is a JPEG Page.captureScreenshot (the screenshot tool asks for a PNG).
// DMZ_GATED_CHROME_DIR: the folder of the gates. When a preview capture arrives it writes `capture.entered` there and
// holds the answer until `capture.gate` exists; once the answer is written it writes `capture.finished`.
import { appendFileSync, createReadStream, createWriteStream, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { FAKE_IDENTITY, FakeChrome } from "../browser/testing/fake-chrome.ts";

const VERSION = "153.0.0.0";
if (process.argv.includes("--version")) {
  console.log(`Google Chrome ${VERSION}`);
  process.exit(0);
}

const dir = process.env.DMZ_GATED_CHROME_DIR!;
const chrome = new FakeChrome();
const input = createReadStream("", { fd: 3, encoding: "utf8" });
const output = createWriteStream("", { fd: 4 });
chrome.onMessage((message) => output.write(`${message}\0`));
chrome.onClose(() => process.exit(0));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function handle(message: string): Promise<void> {
  const { id, method, params, sessionId } = JSON.parse(message) as { id: number; method: string; params?: Record<string, unknown>; sessionId?: string };
  if (method === "Runtime.evaluate" && String(params?.expression).includes("userAgentData")) {
    const high = { ...FAKE_IDENTITY.userAgentMetadata, fullVersionList: [{ brand: "Google Chrome", version: VERSION }], uaFullVersion: VERSION };
    output.write(`${JSON.stringify({ id, sessionId, result: { result: { type: "object", value: { userAgent: FAKE_IDENTITY.userAgent, high } } } })}\0`);
    return;
  }
  if (method === "Page.captureScreenshot" && params?.format === "jpeg") {
    writeFileSync(join(dir, "capture.entered"), "started");
    while (!existsSync(join(dir, "capture.gate"))) await wait(10);
    chrome.send(message);
    // Once the answer has been written.
    setImmediate(() => writeFileSync(join(dir, "capture.finished"), "finished"));
    return;
  }
  if (/^(?:Input\.dispatch|Page\.navigate$|Target\.createTarget|Fetch\.continueWithAuth)/u.test(method) && params?.type !== "mouseMoved") {
    appendFileSync(join(dir, "acted.log"), `${method}\n`);
  }
  chrome.send(message);
}

let buffer = "";
input.on("data", (chunk) => {
  buffer += String(chunk);
  for (let end = buffer.indexOf("\0"); end >= 0; end = buffer.indexOf("\0")) {
    const message = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    void handle(message);
  }
});
input.on("end", () => process.exit(0));
