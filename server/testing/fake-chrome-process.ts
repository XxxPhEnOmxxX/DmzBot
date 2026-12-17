// FakeChrome (browser/testing/fake-chrome.ts) as a process the server launches, speaking CDP on --remote-debugging-pipe's
// descriptors 3 and 4, for tests of the whole server's browser routes where no Chrome is installed. Each command that
// acts on a page is written to DMZ_FAKE_CHROME_LOG.
import { appendFileSync, createReadStream, createWriteStream } from "node:fs";

import { FAKE_IDENTITY, FakeChrome } from "../browser/testing/fake-chrome.ts";

const VERSION = "153.0.0.0";
if (process.argv.includes("--version")) {
  console.log(`Google Chrome ${VERSION}`);
  process.exit(0);
}

const chrome = new FakeChrome();
const input = createReadStream("", { fd: 3, encoding: "utf8" });
const output = createWriteStream("", { fd: 4 });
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
    if (/^(?:Input\.dispatch|Page\.navigate$|Target\.createTarget|Fetch\.continueWithAuth)/u.test(method) && params?.type !== "mouseMoved") {
      appendFileSync(process.env.DMZ_FAKE_CHROME_LOG!, `${method}\n`);
    }
    chrome.send(message);
  }
});
input.on("end", () => process.exit(0));
