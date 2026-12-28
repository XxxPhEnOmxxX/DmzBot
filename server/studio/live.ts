// When the Studio's reading changed (2026-12-27-85). The writes say it (`studioChanged`), not the routes, so a change
// made by a bot's tool or by another way in is told like one made on a screen. A leaf module: anything may import it.
import type { BotRecord } from "../store.ts";

const WAIT_MS = 50;
const listeners = new Set<() => void>();

/** Called right after a write of something the reading shows. Safe inside a transaction: it is heard after it. */
export function studioChanged(): void {
  for (const listener of listeners) listener();
}

/** What the reading shows of a bot or decides who sees it by. A bot is saved many times while it works. */
const OF_BOT = [
  "name", "hidden", "unitId", "access", "visibility", "createdBy", "reportsTo", "defaultBot",
  "mcpServers", "connectorTools", "connectorScopes", "composio", "assignedSkills", "cwd", "memoryEnabled", "computer", "cloudBackend",
] as const satisfies readonly (keyof BotRecord)[];
const OF_AUTOMATION = ["name", "enabled", "botId", "groupId", "createdBy"] as const;
const AUTOMATIONS: Record<string, string> = { routine: "routine", webhook: "webhook", "app-trigger": "trigger" };

const digest = (fields: readonly string[], of: object): string => JSON.stringify(fields.map((field) => (of as Record<string, unknown>)[field] ?? null));

export interface StudioLiveDeps {
  announce(): void;
  bots(): readonly BotRecord[];
}

export function createStudioLive({ announce, bots }: StudioLiveDeps) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed = (): void => {
    timer ??= setTimeout(() => { timer = undefined; announce(); }, WAIT_MS);
    timer.unref();
  };
  const known = new Map(bots().map((bot) => [bot.id, digest(OF_BOT, bot)]));
  const automations = new Map<string, string>();
  listeners.add(changed);

  return {
    changed,
    /** A bot was saved, made or deleted. */
    bot(id: string): void {
      const bot = bots().find((one) => one.id === id), now = bot && digest(OF_BOT, bot);
      if (now === known.get(id)) return;
      if (now === undefined) known.delete(id);
      else known.set(id, now);
      changed();
    },
    /** A frame of the routines, the webhooks or the app events, sent as each is saved: also once per run. */
    automation(frame: Record<string, unknown>): void {
      const kind = String(frame.kind);
      if (kind.endsWith(".deleted")) return changed();
      const field = AUTOMATIONS[kind], one = field && (frame[field] as { id: string } | undefined);
      if (!one) return;
      const key = `${kind}:${one.id}`, now = digest(OF_AUTOMATION, one);
      if (automations.get(key) === now) return;
      automations.set(key, now);
      changed();
    },
    close(): void { listeners.delete(changed); clearTimeout(timer); timer = undefined; },
  };
}
