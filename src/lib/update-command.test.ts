import { expect, it } from "vitest";
import { updateCommand } from "./update-command";

it("the update command fits how the server was installed", () => {
  expect(updateCommand("docker")).toBe("git pull && ./update.sh");
  expect(updateCommand("source")).toBe("git pull && pnpm install");
});

it.each(["other", null] as const)("a server installed %s has no command to copy", (install) => {
  expect(updateCommand(install)).toBeNull();
});
