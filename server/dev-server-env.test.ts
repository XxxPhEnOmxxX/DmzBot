import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { prepareDevServerEnvironment } from "./dev-server-env.ts";

const dataDir = () => mkdtempSync(join(tmpdir(), "dmz-dev-server-env-"));

describe("pnpm dev:server", () => {
  it("refuses a run without a data folder of its own, flag or not: it always runs as a server", () => {
    for (const argv of [[], ["--server-mode"]]) {
      expect(() => prepareDevServerEnvironment({}, argv)).toThrow(/DMZ_DATA_DIR/);
    }
  });

  it("starts as a company's server whether or not it is told --server-mode, with no mail leaving", () => {
    const dir = dataDir();
    const plain = { DMZ_DATA_DIR: dir } as NodeJS.ProcessEnv;
    const flagged = { DMZ_DATA_DIR: dir } as NodeJS.ProcessEnv;
    prepareDevServerEnvironment(plain, []);
    prepareDevServerEnvironment(flagged, ["--server-mode"]);
    expect(flagged).toEqual(plain);
    expect(plain).not.toHaveProperty("DMZ_MODE");
    expect(plain).toMatchObject({ DMZ_PUBLIC_URL: "https://dmz.example.test", DMZ_SIGNIN_SMTP_URL: "smtp://127.0.0.1:9" });
  });

  it("runs with the sandbox off unless the developer asked for it", () => {
    const env = { DMZ_DATA_DIR: dataDir() } as NodeJS.ProcessEnv;
    prepareDevServerEnvironment(env, []);
    expect(env.DMZ_BOT_BOX).toBe("0");
    const asked = { DMZ_DATA_DIR: dataDir(), DMZ_BOT_BOX: "1" } as NodeJS.ProcessEnv;
    prepareDevServerEnvironment(asked, []);
    expect(asked.DMZ_BOT_BOX).toBe("1");
  });

  it("keeps an SMTP address the developer set", () => {
    const env = { DMZ_DATA_DIR: dataDir(), DMZ_SIGNIN_SMTP_URL: "smtp://127.0.0.1:2525" } as NodeJS.ProcessEnv;
    prepareDevServerEnvironment(env, []);
    expect(env.DMZ_SIGNIN_SMTP_URL).toBe("smtp://127.0.0.1:2525");
  });
});
