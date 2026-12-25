// Putting a person's own server, as a turn mounts it over stdio, behind the door (2026-12-13-13, F4c2). The outermost
// process asks: a gate or a URL server's proxy takes the door in its environment, and a bare command gets a gate.
import { doorEnv } from "./mcp-door-ask.ts";
import { gateServer } from "./mcp-gate-config.ts";
import { SPAWNED_PROXIES } from "./proxy-paths.ts";

type Spec = { command: string; args?: string[]; env?: Record<string, string> };

export function behindDoor(name: string, spec: Spec, door: { url: string; token: string }, turn: { threadId: string; nodeEnv: Record<string, string> }): Spec {
  const asks = spec.args?.some((arg) => arg === SPAWNED_PROXIES.mcpGate || arg === SPAWNED_PROXIES.mcpRemote);
  const outer = asks ? spec : gateServer({ name, server: spec, threadId: turn.threadId, budget: 0, door: true, nodeEnv: turn.nodeEnv })!;
  return { ...outer, env: { ...outer.env, ...doorEnv(door, name) } };
}
