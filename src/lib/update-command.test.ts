import { expect, it } from "vitest";
import { updateCommand } from "./update-command";

it("the update command fits how the server was installed", () => {
  expect(updateCommand("docker")).toBe("git pull && ./update.sh");
  expect(updateCommand("source")).toBe("git pull && pnpm install");
  expect(updateCommand("podman-service")).toBe("~/.local/share/dmzbot/update.sh");
});

it.each(["npx", "global", null] as const)("a server installed %s has no command to copy", (install) => {
  expect(updateCommand(install)).toBeNull();
});
