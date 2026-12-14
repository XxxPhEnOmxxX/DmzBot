/** The commands that make a pairing code, run on the server itself: from a checkout, and in the Docker or Podman image.
 *  DmzBot is not on npm, so there is no `npx` way; every screen that says how to pair reads these. */
export const PAIR_COMMANDS = {
  full: { checkout: "pnpm dmz pair", image: "docker compose exec dmz dmzbot pair" },
  client: { checkout: "pnpm dmz pair --client", image: "docker compose exec dmz dmzbot pair --client" },
} as const;
