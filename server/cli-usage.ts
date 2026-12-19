import { HEADLESS_VERBS } from "./headless/args.ts";

export { HEADLESS_VERBS as HEADLESS_VERB_NAMES };

/** Where a command line goes: the headless verbs to headless/main.ts, the rest to cli.ts. */
export function routeCli(argv: readonly string[]): { headless: boolean; argv: string[] } {
  return { headless: HEADLESS_VERBS.has((argv[0] === "help" ? argv[1] : argv[0]) ?? ""), argv: [...argv] };
}

export const HEADLESS_USAGE = `Drive a running workspace (scripts, CI, other agents):
  dmzbot login [SERVER]            sign this terminal in once: DmzBot shows a card to allow it (logout, whoami, use NAME, servers)
  dmzbot status                    every bot at a glance: working, waiting on you, paused, failed or idle, and its computer
  dmzbot bots delete|pause|resume|stop (BOT… | --team T | --all)   act on bots; delete asks first (--yes, --dry-run)
  dmzbot stop (BOT… | --team T | --all)   stop their work now, without pausing
  dmzbot threads list|clear|delete|archive|unarchive BOT   a bot's conversations
  dmzbot computers list|start|sleep       the bots' cloud computers
  dmzbot doctor                    check the server answers and an engine is ready
  dmzbot doctor --host             check this Linux machine can run a server (exit 7 if not)
  dmzbot doctor --data [--fix]     check (and safely repair) this computer's data folder (exit 8 if a problem is left)
  dmzbot bots | channels | models  your bots, your rooms, the engines and their models
  dmzbot run BOT "do this"         give a bot one job and wait until it and every teammate it asked are done
  dmzbot send BOT "text"           send one message and return at once
  dmzbot wait BOT                  wait on work already running
  dmzbot messages BOT              the latest messages of a conversation
  dmzbot interrupt BOT [--tree]    press Stop (--tree: and every teammate on its job)
  dmzbot export BOT --out DIR      write a job's transcripts, files and screens to DIR
  dmzbot events [--job THREAD]     the server's live events as JSON lines
  dmzbot team apply FILE           make the workspace match a team file (team export writes one)
  dmzbot engine set claude --key-env ANTHROPIC_API_KEY   give it an engine without a screen
  dmzbot connect URL --code CODE --out FILE              get a token for a workspace elsewhere
  dmzbot token create NAME --out FILE [--expires 90d]    a token for CI that ends on its date (token list, token revoke ID)
  dmzbot new-bot | new-channel | set-model | edit | mcp

  Server: --url URL (or DMZBOT_URL), --port N (or DMZ_PORT), else the one you signed in to, else this computer's.
  Token: your dmzbot login, or DMZBOT_TOKEN or --token-file FILE for scripts. --json prints one JSON document;
  progress goes to stderr (--quiet drops it). Exit: 0 done, 1 failed, 2 usage, 4 needs login, 5 not allowed,
  6 busy, 7 not found. dmzbot help VERB for the details.`;

/** The usage text, its commands written the way this CLI was started (`pnpm dmz …`). */
export function usage(prefix = "dmzbot"): string {
  return USAGE.split("\n").map((line) => line.replace(/^(\s+)dmzbot(?= )/, `$1${prefix}`)).join("\n");
}

export const USAGE = `dmzbot — your team of AI bots

  dmzbot serve [--port 8799] [--data-dir DIR] [--label NAME] [--public-url https://host]
  dmzbot browser install [--with-deps] | status
  dmzbot sentinel [--data-dir DIR] [--out DIR] [--once] [--json]   (read-only health scan; see --help)
  dmzbot owner create --email ADDRESS | owner recover
  dmzbot identity audit verify
  dmzbot identity sessions revoke --all                 (after a restore)
  dmzbot config backups | restore NAME    (dated copies of the settings file; see --help)
  dmzbot --version

serve   starts the server. It needs the https address people use, from --public-url or DMZ_PUBLIC_URL,
        with your own proxy or tunnel in front of it.
browser install: the bots' browser engine (agent-browser, pinned) into the
        data dir, and Chrome for Testing into the user's browser cache.
        --with-deps also installs
        the Linux libraries Chrome needs (run as root once). Then run
        browser install as the user running serve, from that user's home.
        status: what the current user and data directory have.

${HEADLESS_USAGE}

Run it from a checkout with \`pnpm dmz\`, or in the Docker or Podman image with \`dmzbot\`. Node 24+ is required.
`;
