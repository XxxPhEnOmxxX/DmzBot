// The box's Node bridge, run as the box runs it: as a process of its own.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const BRIDGE = fileURLToPath(new URL("./box-bridge.ts", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "dmz-bridge-"));
const listening = () => new Promise<Server>((resolve) => { const server = createServer().listen(0, "127.0.0.1", () => resolve(server)); });
const portOf = (server: Server) => (server.address() as AddressInfo).port;

describe("the box bridge", () => {
  let taken: Server | null = null;
  afterEach(() => { taken?.close(); taken = null; rmSync(folder, { recursive: true, force: true }); });

  it("ends with the reason, without running the command, when one of its ports cannot be opened", async () => {
    taken = await listening();
    const free = await listening(), freePort = portOf(free);
    await new Promise((resolve) => free.close(resolve));
    const ran = join(folder, "ran");
    const child = spawn(process.execPath, [BRIDGE, `--bridge=${freePort}=${join(folder, "a.sock")}`, `--bridge=${portOf(taken)}=${join(folder, "b.sock")}`,
      "--", process.execPath, "-e", `require("node:fs").writeFileSync(${JSON.stringify(ran)}, "")`], { stdio: ["ignore", "ignore", "pipe"] });
    let said = "";
    child.stderr.on("data", (chunk) => { said += chunk; });
    const stuck = setTimeout(() => child.kill("SIGKILL"), 20_000);
    const code = await new Promise<number | null>((resolve) => child.once("exit", resolve));
    clearTimeout(stuck);
    expect({ code, said: said.includes("EADDRINUSE"), ran: existsSync(ran) }).toEqual({ code: 1, said: true, ran: false });
  }, 40_000);
});
