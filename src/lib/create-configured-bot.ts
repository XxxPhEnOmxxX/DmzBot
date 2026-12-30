import { supportsIpe } from "@/state/ipe-capability";
import { api, persistBotUpdate, persistTaskApproval, type Bot } from "@/state/store";
import type { Routine } from "./routines";
import type { BotCreationDraft } from "./bot-creation-draft";
import type { BotDefaultsProfile } from "../../shared/new-bot-defaults";
import { imageAttachmentFromFile } from "./composer-attachments";
import type { BotVisibility } from "../../shared/wire";
import { botAvatarUrlFromStoredPath } from "../../shared/bot-avatar";
import { NEW_BOT_MODEL } from "../../shared/bot-models";
import { t } from "@/lib/i18n";
import { serverDenies } from "./use-permission";

export async function preparedBotTemplate(draft: BotCreationDraft) {
  const template = draft.export();
  if (template.profile.avatarUrl?.startsWith("blob:")) {
    if (!draft.avatarFile) throw new Error(t("newBot.avatar.chooseAgain"));
    const uploaded = await imageAttachmentFromFile(draft.avatarFile);
    const avatarUrl = uploaded && botAvatarUrlFromStoredPath(uploaded.path);
    if (!avatarUrl) throw new Error(t("newBot.avatar.storeFailed"));
    template.profile.avatarUrl = avatarUrl;
  }
  return template;
}

/** The template as New bot defaults keep it: no avatar means automatic, which only an explicit null clears. */
export async function savedBotDefaults(draft: BotCreationDraft) {
  const template = await preparedBotTemplate(draft);
  const { avatarId, ...profile } = template.profile;
  return { ...template, profile: await supportsIpe() ? { ...profile, avatarId: avatarId ?? null } : profile };
}

/** Asks the person for a routine's mandate; false when they cancel. */
export type AskMandate = (id: string, name: string) => Promise<boolean>;
const askOnScreen: AskMandate = async (id, name) => (await import("@/components/mandate/MandateDialog")).askMandate(id, name);

/** Turns on the routines a new bot arrives with, one at a time: each only after the person, who answers for it, chose
 * what it may do by itself. What they cancel stays paused. Returns what could not be turned on. */
export async function turnOnRoutines(routines: ReadonlyArray<{ id: string; name: string }>, request: typeof api = api, ask: AskMandate = askOnScreen): Promise<string[]> {
  const warnings: string[] = [];
  for (const { id, name } of routines) {
    try {
      if (await ask(id, name)) await request(`/api/routines/${id}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) });
    } catch (error) {
      warnings.push(t("newBot.warning.routine", { error: error instanceof Error ? error.message : String(error) }));
    }
  }
  return warnings;
}

/** What the server makes a bot with (`settings`). Security: a bot made first and limited after is open in between, and stays
 * open when the second request never lands, so whatever is here goes in the request that makes it. */
export const MADE_WITH = {
  name: true, title: true, description: true, soul: true, notifications: true, avatarId: true, avatarUrl: true, avatarCrop: true,
  avatarZoom: true, avatarFocusX: true, avatarFocusY: true, mascotBody: true, mascotFaceColor: true, mascotBodyColor: true, mascotMaterial: true,
  voice: true, voicePlaybackRate: true, speakReplies: true, replyStyle: true, lightPeerTurns: true, color: true, mascotExpression: true,
  modelSelection: true, computer: true, cloudBackend: true, autoStartVps: true, cwd: true, approvalMode: true, alwaysAllow: true, composio: true,
  browser: true, browserProfile: true, mcpServers: true, connectorTools: true, toolScope: true, parkDirectMessages: true, voiceNotes: true, voiceNoteEveryReply: true, helperModel: true,
} satisfies Record<keyof BotDefaultsProfile, true>;

/** File setup and native consent finish before routine activation can affect other work. */
export async function createConfiguredBot(
  draft: BotCreationDraft,
  request: typeof api = api,
  update: typeof persistBotUpdate = persistBotUpdate,
  visibility?: BotVisibility,
  reportsTo?: string,
  /** The group the bot is made in; the server checks it before making anything. */
  unitId?: string,
  ask?: AskMandate,
): Promise<{ bot: Bot; warnings: string[]; paused?: true }> {
  const template = await preparedBotTemplate(draft);
  const { toolScope, modelSelection, avatarId: chosenAvatar, ...look } = template.profile;
  const canCustomize = !serverDenies("bots.manage");
  const setToolScope = canCustomize && Object.hasOwn(template.profile, "toolScope");
  const avatarId = chosenAvatar && await supportsIpe() ? chosenAvatar : undefined;
  const profile = { ...look, ...(avatarId ? { avatarId } : {}) };
  if (!profile.name?.trim()) throw new Error(t("newBot.nameRequired"));
  const { name, title, description, ...chosen } = profile;
  // Custom is never a new bot's level: it is made asking, and raised once it exists.
  const custom = chosen.approvalMode === "custom";
  const has = (key: string) => Object.hasOwn(MADE_WITH, key);
  const settings = { ...Object.fromEntries(Object.entries(chosen).filter(([key]) => has(key))),
    ...(custom ? { approvalMode: "ask" } : {}), ...(setToolScope ? { toolScope } : {}) };
  const after = { ...Object.fromEntries(Object.entries(chosen).filter(([key]) => !has(key))),
    ...(custom ? { approvalMode: "custom" as const } : {}), ...draft.consent };
  const preset = canCustomize ? draft.preset : undefined;
  const model = draft.role ?? NEW_BOT_MODEL;
  const chosenAi = modelSelection?.instanceId && modelSelection.model ? { modelSelection, requireAvailableModel: true } : {};
  const response = await request<{ bot: Bot; paused?: true }>("/api/bots", {
    method: "POST", body: JSON.stringify({ name, title, description, ...chosenAi,
      useDefaults: false, ...(visibility !== undefined ? { visibility } : {}), ...(reportsTo ? { reportsTo } : {}), ...(unitId ? { unitId } : {}),
      ...(Object.keys(settings).length ? { settings } : {}),
      ...(preset ? { preset: preset.id } : { model, ...(draft.left?.model === model ? { connections: draft.left.connections } : {}) }) }),
  });
  let bot = response.bot;
  const routines: Array<{ id: string; name: string; enabled: boolean }> = [];
  const warnings: string[] = [];
  try {
    if (Object.keys(after).length) bot = { ...bot, ...await update(bot.id, after, new AbortController().signal, request, bot) };
    if (profile.approvalMode !== undefined && bot.approvalMode !== profile.approvalMode) throw new Error(t("newBot.approvalNotGranted"));
    if (profile.approvalMode === "full" || profile.approvalMode === "custom") {
      const granted = await persistTaskApproval(bot.id, bot.threadId, {
        approvalMode: profile.approvalMode,
      }, request);
      if (granted.approvalMode !== profile.approvalMode) {
        throw new Error(t("newBot.threadApprovalNotGranted"));
      }
    }
    const botId = bot.id;
    // Memory, skills and routines are separate stores on the server: each kind is written in its own order, the three
    // side by side. Every request has answered before a failure is reported, so cleanup sees each routine that was made.
    const setup = await Promise.allSettled([
      (async () => {
        for (const [path, text] of Object.entries(template.memory)) {
          if (preset?.notes.includes(path)) continue;
          await request(`/api/bots/${botId}/memory/file`, {
            method: "PUT", body: JSON.stringify({ path, text }),
          });
        }
      })(),
      (async () => {
        for (const skill of template.skills) {
          if (preset?.skills.includes(skill.name)) continue;
          await request(`/api/bots/${botId}/skill-template`, { method: "POST", body: JSON.stringify(skill) });
        }
      })(),
      (async () => {
        for (const routine of template.routines) {
          const result = await request<{ routine: Routine }>("/api/routines", {
            method: "POST", body: JSON.stringify({ ...routine, botId, enabled: false }),
          });
          routines.push({ id: result.routine.id, name: routine.name, enabled: routine.enabled !== false });
        }
      })(),
    ]);
    const failed = setup.find((step) => step.status === "rejected");
    if (failed) throw failed.reason;
  } catch (error) {
    const cleanup: string[] = [];
    for (const routine of routines) {
      try { await request(`/api/routines/${routine.id}`, { method: "DELETE" }); }
      catch { cleanup.push(`routine ${routine.id}`); }
    }
    try { await request(`/api/bots/${bot.id}`, { method: "DELETE" }); }
    catch { cleanup.push(`bot ${bot.name} (${bot.id})`); }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(cleanup.length ? `${message}. Cleanup failed for ${cleanup.join(", ")}; remove them before retrying.` : message);
  }
  // Creation is complete: never delete a bot whose routine may have run, or invite a duplicate retry.
  warnings.push(...await turnOnRoutines(routines.filter(routine => routine.enabled), request, ask));
  return { bot, warnings, ...(response.paused ? { paused: true as const } : {}) };
}
