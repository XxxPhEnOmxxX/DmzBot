// Side-effect import that scrubs ambient DMZ env before a module snapshots it (scripts/mcp-server.ts reads
// DMZBOT_URL / DMZ_PORT at evaluation). Import order is the contract: keep it above the module under test.
import { isAmbientDmzKey } from "./dmz-env.ts";

for (const key of Object.keys(process.env)) {
  if (isAmbientDmzKey(key)) delete process.env[key];
}
