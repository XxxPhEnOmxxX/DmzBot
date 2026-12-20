import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { createBoatSignInHost } from "./boat-sign-in-host.ts";

it("refuses the sign-in without sending the person to a desktop app", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-boat-"));
  const host = createBoatSignInHost({
    desktop: false, port: 1, dataDir, cfg: {}, refresh: () => {}, managedBoatOwners: () => [], operationConflict: () => null,
    transitions: new Set<"box" | "vps">(), post: () => false,
  });
  let answer: unknown;
  await host.routes({
    req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL("http://127.0.0.1/api/boat/sign-in/start"),
    path: "/api/boat/sign-in/start", method: "POST", auth: { kind: "turn" } as never,
    json: ((_res: unknown, status: number, body: unknown) => { answer = { status, body }; }) as never,
    readBody: (async () => ({})) as never,
  });
  rmSync(dataDir, { recursive: true, force: true });
  expect(answer).toEqual({ status: 403, body: { error: "Signing in with a Boat account is not available on this server; paste a Boat API key." } });
});
