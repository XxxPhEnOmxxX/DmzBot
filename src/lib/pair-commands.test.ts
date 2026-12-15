import { expect, it } from "vitest";
import { PAIR_COMMANDS } from "./pair-commands";

it("the commands that make a pairing code on the server: from a checkout, and in the Docker or Podman image", () => {
  expect(PAIR_COMMANDS.full).toEqual({ checkout: "pnpm dmz pair", image: "docker compose exec dmz dmzbot pair" });
  expect(PAIR_COMMANDS.client).toEqual({ checkout: "pnpm dmz pair --client", image: "docker compose exec dmz dmzbot pair --client" });
});
