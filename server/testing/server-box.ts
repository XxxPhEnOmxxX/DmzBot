// The server's box, on, for a driver test: what BoxRunner makes of each spawn (the real rewrite of keys into the
// broker's tokens), run without bubblewrap so the fake CLI starts.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";

import { BOX_BROKER_PORT, BOX_EGRESS_PORT, BoxRunner, botBox } from "../bot-box/box.ts";
import type { BrokerGrant } from "../bot-box/broker.ts";

/** Turns the box on below `scratch`, and returns each token's grants as the broker was asked for them. `knobs` names
 * the fake CLI's own variables, which pass into the process as a test sets them. */
export function serverBoxOn(scratch: string, home: string, knobs: string): Array<Record<string, BrokerGrant>> {
  const minted: Array<Record<string, BrokerGrant>> = [];
  const dataDir = join(scratch, "data");
  const runner = new BoxRunner({
    bwrap: "/usr/bin/bwrap", bridge: { socat: null, bridgeScript: "/app/box-bridge.js", node: process.execPath }, denyEnv: new Set(), serverMode: true,
    setup: { dataDir, home, codeRoots: [], engineRoots: [], bridges: [{ name: "egress", port: BOX_EGRESS_PORT, socket: join(dataDir, "egress.sock") }, { name: "broker", port: BOX_BROKER_PORT, socket: join(dataDir, "broker.sock") }] },
    broker: { port: BOX_BROKER_PORT, mintForProcess: (input) => { minted.push({ ...input.grants }); return { token: `dmz_t0_${randomBytes(24).toString("hex")}` }; }, revoke: () => {} },
  });
  mkdirSync(join(scratch, "work"), { recursive: true });
  vi.spyOn(botBox, "enabled").mockReturnValue(true);
  vi.spyOn(botBox, "wrap").mockImplementation((request) => {
    const wrapped = runner.wrap(request);
    const passed = Object.fromEntries(Object.entries(request.env).filter(([name]) => name.startsWith(knobs))) as Record<string, string>;
    return { ...wrapped, command: request.command, args: [...request.args], env: { ...wrapped.env, ...passed }, extraFds: [] };
  });
  return minted;
}
