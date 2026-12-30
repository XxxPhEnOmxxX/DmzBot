// The fake WhatsApp, for a server under test that runs in another process: whatsapp-qr-hooks.mjs puts the connection in
// that server's registry, its thread turned here by whatsapp-qr-test.worker.ts. The test holds the fake itself.
import { pathToFileURL } from "node:url";

import { startFakeWhatsApp, type FakeWhatsApp } from "./fake-whatsapp.ts";

export interface WhatsAppServer {
  fake: FakeWhatsApp;
  /** What the server under test needs. */
  env: Record<string, string>;
  close(): Promise<void>;
}

export async function startWhatsApp(): Promise<WhatsAppServer> {
  const fake = await startFakeWhatsApp();
  const hooks = pathToFileURL(`${import.meta.dirname}/whatsapp-qr-hooks.mjs`).href;
  const turned = { url: fake.url, root: Buffer.from(fake.root.publicKey).toString("base64"), serial: fake.root.serial, files: fake.files.port };
  return { fake, env: { NODE_OPTIONS: `--import=${hooks}`, DMZ_TEST_WHATSAPP_QR: JSON.stringify(turned) }, close: () => fake.close() };
}
