import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { CREDENTIAL_VAULT_FOLDER, type ProviderDeclaration } from "./credential-declaration.ts";
import { createProviderCredentialStore } from "./provider-credential-store.ts";

const declaration: ProviderDeclaration = { keyEnv: "ACME_API_KEY", header: "authorization", baseUrlEnv: "ACME_BASE_URL", baseUrl: "https://llm.acme.test/v1" };
const SECRET = "fake-provider-key-0123456789";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function store() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-provider-credentials-"));
  dirs.push(dataDir);
  return { dataDir, vault: join(dataDir, CREDENTIAL_VAULT_FOLDER), credentials: createProviderCredentialStore(dataDir) };
}

describe("the provider credential store", () => {
  it("keeps the key in the vault, in a file and a folder only the server reads", async () => {
    const { vault, credentials } = store();
    expect(credentials.state("acme", declaration)).toBe("missing");
    expect(await credentials.current("acme", declaration)).toBeNull();
    credentials.set("acme", SECRET, declaration);
    expect(credentials.state("acme", declaration)).toBe("configured");
    expect(await credentials.current("acme", declaration)).toBe(SECRET);
    const files = readdirSync(vault);
    expect(files).toEqual(["acme.json"]);
    expect(readFileSync(join(vault, "acme.json"), "utf8")).toContain(SECRET);
    if (process.platform !== "win32") {
      expect(statSync(join(vault, "acme.json")).mode & 0o777).toBe(0o600);
      expect(statSync(vault).mode & 0o777).toBe(0o700);
    }
  });

  it("replaces the file whole, with its mode, and leaves nothing beside it", async () => {
    const { vault, credentials } = store();
    credentials.set("acme", SECRET, declaration);
    if (process.platform !== "win32") chmodSync(join(vault, "acme.json"), 0o644);
    credentials.set("acme", "fake-second-key", declaration);
    expect(await credentials.current("acme", declaration)).toBe("fake-second-key");
    expect(readdirSync(vault)).toEqual(["acme.json"]);
    if (process.platform !== "win32") expect(statSync(join(vault, "acme.json")).mode & 0o777).toBe(0o600);
  });

  it("answers null at the next call once the key is removed", async () => {
    const { credentials } = store();
    credentials.set("acme", SECRET, declaration);
    expect(credentials.remove("acme")).toBe(true);
    expect(await credentials.current("acme", declaration)).toBeNull();
    expect(credentials.state("acme", declaration)).toBe("missing");
    expect(credentials.remove("acme")).toBe(false);
  });

  it("gives the key only to the destination it was saved for", async () => {
    const { credentials } = store();
    credentials.set("acme", SECRET, declaration);
    for (const changed of [{ baseUrl: "https://evil.acme.test/v1" }, { header: "x-api-key" }, { internal: true }, { keyEnv: "OTHER_API_KEY" }]) {
      expect(await credentials.current("acme", { ...declaration, ...changed }), JSON.stringify(changed)).toBeNull();
      expect(credentials.state("acme", { ...declaration, ...changed })).toBe("missing");
    }
    expect(await credentials.current("acme", { ...declaration, baseUrlEnv: "OTHER_BASE_URL" })).toBe(SECRET);
    expect(credentials.state("acme", undefined)).toBe("missing");
  });

  it("is missing for a file that is not one of its own, and for a name that leaves the vault", async () => {
    const { vault, credentials } = store();
    credentials.set("acme", SECRET, declaration);
    writeFileSync(join(vault, "acme.json"), "not json");
    expect(await credentials.current("acme", declaration)).toBeNull();
    for (const name of ["../x", "a/b", ""]) expect(() => credentials.set(name, SECRET, declaration), name).toThrow();
  });
});
