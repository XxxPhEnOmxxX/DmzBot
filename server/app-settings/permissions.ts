// Which permission each setting of the app_settings tool takes in server mode (ADR 0012, Q189): that of the area its value
// belongs to, the same the Settings window's own routes ask for. A setting not listed is the server's, which is where the
// looks, the window, the paired ways in and the server's own profile belong.
import type { Permission } from "../../shared/identity/permissions.ts";
import type { ConfigPatch } from "../config.ts";
import { configPatchPermissions } from "../config-permissions.ts";
import { botFieldsNeedTrust } from "../identity/trust-fields.ts";

const of = (permission: Permission, ids: readonly string[]) => ids.map((id) => [id, permission] as const);
const AREAS = new Map<string, Permission>([
  ...of("bots.manage", ["bots.order", "bots.pinned", "bots.approvalModes", "bots.name", "bots.color", "bots.model", "bots.archived",
    "bots.tools", "bots.settings", "bots.picture", "bots.skills", "sidebar.showHelper"]),
  ...of("providers.manage", ["engines", "bots.defaultModel", "bots.keepWarm", "ai.backupModel", "ai.routing", "ai.images", "voice.baseUrl",
    "providers.anthropic.url", "providers.xai.url", "providers.groq.url", "providers.meta.url", "providers.openaiCompat.url", "providers.openaiCompat.model",
    ...["xaiApiKey", "opencodeGoApiKey", "ttsKey", "geminiTtsKey", "fishAudioKey", "openaiImageApiKey", "openaiApiKey", "anthropicApiKey", "openrouterApiKey", "mistralApiKey",
      "minimaxApiKey", "cerebrasApiKey", "groqApiKey", "greenferenceApiKey", "modelgoApiKey", "metaApiKey", "deepseekApiKey"].map((key) => `keys.${key}`)]),
  ...of("agents.network", ["agents.network.mode", "agents.network.destinations", "agents.network.reached", "bots.network"]),
  ...of("connectors.manage", ["mcp.callTimeoutMinutes", "keys.composioApiKey"]),
  ...of("org.manage", ["org.botReach"]),
]);

/** The rows the owner of a bot also sets by asking it, about their own bots and without `server.manage` (2026-12-17-32);
 * which fields of a bot is request-auth.ts's one list, checked at the write (owner-scope.ts). */
export const OWNER_SETTINGS: ReadonlySet<string> = new Set(["bots.order", "bots.pinned", "bots.name", "bots.color", "bots.model", "bots.archived",
  "bots.tools", "bots.settings", "bots.picture", "bots.skills"]);

/** The rows each person sets about themself by asking, in their own private conversation, with no permission beyond being
 * signed in (2026-12-18-07, item 11): the screen asks nothing more for the same change. The address is the account's and
 * is only read; it is listed so that the refusal says so, not that a permission is missing. */
export const SELF_SETTINGS: ReadonlySet<string> = new Set(["profile.name", "profile.email", "profile.aboutMe", "profile.photo", "profile.quietHours",
  "profile.preferredChannel", "sidebar.folders"]);

/** The agents' internet access, asked like a key: by the person themself in their own private conversation, with
 * `agents.network` and no `server.manage` (2026-12-14-28). */
export const NETWORK_SETTINGS: ReadonlySet<string> = new Set(["agents.network.mode", "agents.network.destinations", "agents.network.reached", "bots.network"]);

/** The rows asked like the agents' internet access: by the person themself in their own private conversation, with their
 * area's permission and no `server.manage`; the screen asks no more for the same change. */
export const AREA_SETTINGS: ReadonlySet<string> = new Set([...NETWORK_SETTINGS, "org.botReach"]);

export const settingPermission = (id: string): Permission => AREAS.get(id) ?? "server.manage";

/** What giving a setting this value takes: its area, and `bots.trust` when the value lets a bot reach further. */
export function settingNeeds(id: string, value?: unknown): Permission[] {
  const area = settingPermission(id);
  const fields = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  // A key put back on the always-allowed list is a tool that stops asking, as the screen holds it (2026-12-27-91).
  const allows = Array.isArray(fields.alwaysAllow) && fields.alwaysAllow.length > 0;
  const further = id === "bots.newBotTemplate" ? configPatchPermissions({ newBotDefaults: fields } as Partial<ConfigPatch>).includes("bots.trust")
    : id.startsWith("bots.") && (allows || botFieldsNeedTrust({ ...fields, approvalMode: fields.mode }) !== null);
  return [area, ...(further ? ["bots.trust" as const] : [])];
}
