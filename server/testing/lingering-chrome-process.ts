// FakeChrome (browser/testing/fake-chrome.ts) as a process the server launches, like fake-chrome-process.ts, but one that
// outlives its server the way a Chrome does when the server is killed: it does not leave when the CDP pipe ends, only when
// asked to close or signalled. For the tests of what the server does with the Chromes it finds at boot.
import { createReadStream, createWriteStream } from "node:fs";

import { FAKE_IDENTITY, FakeChrome } from "../browser/testing/fake-chrome.ts";

const VERSION = "153.0.0.0";
if (process.argv.includes("--version")) {
  console.log(`Google Chrome ${VERSION}`);
  process.exit(0);
}

const chrome = new FakeChrome();
const input = createReadStream("", { fd: 3, encoding: "utf8" });
const output = createWriteStream("", { fd: 4 });
output.on("error", () => undefined);
chrome.onMessage((message) => output.write(`${message}\0`));
chrome.onClose(() => process.exit(0));
let buffer = "";
input.on("data", (chunk) => {
  buffer += String(chunk);
  for (let end = buffer.indexOf("\0"); end >= 0; end = buffer.indexOf("\0")) {
    const message = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    const { id, method, params, sessionId } = JSON.parse(message) as { id: number; method: string; params?: Record<string, unknown>; sessionId?: string };
    // The identity the launcher reads once from a real Chrome.
    if (method === "Runtime.evaluate" && String(params?.expression).includes("userAgentData")) {
      const high = { ...FAKE_IDENTITY.userAgentMetadata, fullVersionList: [{ brand: "Google Chrome", version: VERSION }], uaFullVersion: VERSION };
      output.write(`${JSON.stringify({ id, sessionId, result: { result: { type: "object", value: { userAgent: FAKE_IDENTITY.userAgent, high } } } })}\0`);
      continue;
    }
    chrome.send(message);
  }
});
input.on("error", () => undefined);
// Not `end`: the pipe's other side is gone with the server, and this Chrome stays.
setInterval(() => undefined, 60_000);
