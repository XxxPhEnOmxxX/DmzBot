import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const PORTS = fileURLToPath(new URL("./ports.ts", import.meta.url));
const children: ChildProcess[] = [];
afterEach(async () => {
  for (const child of children.splice(0)) await kill(child);
});

async function kill(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = once(child, "exit");
  child.kill("SIGKILL");
  await gone;
}

/** Another process, as another test run on this machine is, that asks for the one block of two at `base` and stays. */
async function another(base: number): Promise<{ child: ChildProcess; got: string }> {
  const code = `const { freePortBlock } = await import(${JSON.stringify(PORTS)});
    console.log(await freePortBlock([0, 1], ${base}, 1).catch(() => "taken")); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] });
  children.push(child);
  const [line] = await once(child.stdout!, "data") as [Buffer];
  return { child, got: line.toString().trim() };
}

/** Below every range a suite asks for (19,600 up), so that no other test's server is there. */
const somewhere = () => 12_000 + 2 * Math.floor(Math.random() * 3_000);

// macOS has no lock of this kind: there a port is still only probed.
describe.runIf(process.platform === "linux" || process.platform === "win32")("a port handed out", () => {
  it("is no other process's while its own lives, before any server takes it", async () => {
    const base = somewhere();
    expect((await another(base)).got).toBe(String(base));
    expect((await another(base)).got).toBe("taken");
    expect((await another(base + 1)).got, "a block that only shares its second port").toBe("taken");
    expect((await another(base + 2)).got).toBe(String(base + 2));
  });

  it("is free again as soon as its process is killed, with nothing left to clean", async () => {
    const base = somewhere(), first = await another(base);
    expect(first.got).toBe(String(base));
    await kill(first.child);
    expect((await another(base)).got).toBe(String(base));
  });

  it("keeps none of a block it could not have whole", async () => {
    const base = somewhere();
    await another(base + 1);
    expect((await another(base)).got).toBe("taken");
    expect((await another(base - 1)).got).toBe(String(base - 1));
  });
});
