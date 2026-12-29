import type { NewBotDefaults } from "../../shared/new-bot-defaults";
import { api, type Action, type Bot, type ModelSelection } from "@/state/store";
import { teamChats } from "@/state/team-chats";
import { currentTeamPeople, commonOwner, type TeamPeople } from "@/state/team-people";
import { openBot } from "@/state/thread-navigation";
import type { BotSource } from "./analytics-allowlist";
import { BotCreationDraft } from "./bot-creation-draft";
import { serverDenies } from "./use-permission";
import { isBotLimitRefusal, showCreatedPaused } from "./bot-limit";
import { createConfiguredBot, turnOnRoutines } from "./create-configured-bot";
import { t } from "./i18n";
import type { LessSettings } from "./new-bot-limits";
import { botCreated } from "./product-events";

export interface BotDefaultsAnswer { defaults: NewBotDefaults; modelSelection: ModelSelection; suggestedName: string }

/** The saved New bot defaults, with the workspace's default AI when they name none; `named` also gives the bot a name. */
export function startingTemplate(answer: BotDefaultsAnswer, named: boolean): NewBotDefaults {
  const template = structuredClone(answer.defaults);
  const selection = template.profile.modelSelection;
  if (!selection || (selection.instanceId === "" && selection.model === "")) template.profile.modelSelection = answer.modelSelection;
  if (named) template.profile.name = template.profile.name?.trim() || answer.suggestedName;
  return template;
}

/** `name`, or the first "name 2", "name 3"… that no bot here has. */
export function freeName(name: string, bots: ReadonlyArray<Pick<Bot, "name">>): string {
  const taken = new Set(bots.map((bot) => bot.name.trim().toLowerCase()));
  if (!taken.has(name.trim().toLowerCase())) return name;
  for (let next = 2; ; next++) if (!taken.has(`${name} ${next}`.toLowerCase())) return `${name} ${next}`;
}

/** Who a new team bot reports to: the person chosen, else whoever every bot shown reports to, else this
 * person. */
export function reportsToFor(chosen: string | null, bots: readonly Bot[], team: TeamPeople): string | null {
  if (chosen) return chosen;
  return commonOwner(bots.filter((bot) => !bot.hidden), team)?.email ?? team.me?.email ?? null;
}

/** A bot just made joins the sidebar and, unless the caller keeps its own place, its chat opens: on a team's Cloud the
 * creator's own conversation, never the main chat every member reads. One that starts paused offers to swap it in. */
export function announceNewBot(dispatch: (action: Action) => void, bot: Bot, warnings: readonly string[],
  { preserveSelection = false, showThreads, source, role, paused }: { preserveSelection?: boolean; showThreads: boolean; source: BotSource; role?: string; paused?: boolean }) {
  botCreated(source, role);
  dispatch({ type: "botAdded", bot, preserveSelection });
  if (!preserveSelection && teamChats()) openBot(dispatch, bot, showThreads);
  if (warnings.length) dispatch({ type: "error", message: warnings.join("\n") });
  if (paused) showCreatedPaused(bot.id);
}

/** Who a new team bot is for: everyone in the team, or only the person making it. */
export type NewBotAudience = "everyone" | "me";
export interface NewBotAnswer { name: string; audience: NewBotAudience }

let nameAsker: (() => Promise<NewBotAnswer | null>) | null = null;
/** Where New bot asks for the bot's name and who can use it on a team (the dialog mounted with the app); null takes it
 * away. */
export function setNewBotNameAsker(ask: (() => Promise<NewBotAnswer | null>) | null): void { nameAsker = ask; }

/** Makes the bot with the limits chosen; throws why it was not made. */
export type MakeLimitedBot = (chosen: { name: string; settings: LessSettings }) => Promise<void>;
let limitsAsker: ((create: MakeLimitedBot) => Promise<void>) | null = null;
/** Where "New bot with limits…" asks for them (the dialog mounted with the app), until it is made or given up. */
export function setNewBotLimitsAsker(ask: typeof limitsAsker): void { limitsAsker = ask; }

type Placement = { visibility?: "everyone" };

/** What a "Who can use it" choice asks the create request for. */
export function audiencePlacement(audience: NewBotAudience): Placement {
  return audience === "me" ? {} : { visibility: "everyone" };
}

/** A team's User makes a bot of their own, which takes the server's own defaults: its group, whom it answers to
 * and what it may do are an admin's. A choice of Everyone is applied by the routes they may use,
 * after the bot exists. A person without server.manage in server mode may not read the host's New
 * bot defaults: the host applies them to an empty request. Auto on this computer needs the person's own OK, so a bot whose defaults ask for it starts on Ask.
 * `name`: the person's own choice, in place of a suggested one. */
/** A bot made with the server's own defaults: the routines it arrives with are turned on only once their mandates are chosen. */
async function postBot(body: Record<string, unknown>, request: typeof api) {
  const made = await request<{ bot: Bot; paused?: true; routinesToTurnOn?: Array<{ id: string; name: string }> }>("/api/bots", { method: "POST", body: JSON.stringify(body) });
  return { ...made, warnings: await turnOnRoutines(made.routinesToTurnOn ?? [], request) };
}

async function createNewBot(bots: readonly Bot[], team: TeamPeople | null, request: typeof api,
  { name, chosen, template: read }: { name?: string; chosen?: Placement; template?: NewBotDefaults } = {}) {
  if (serverDenies("bots.manage")) {
    const { bot, paused, warnings } = await postBot(name ? { name } : {}, request);
    return { bot, warnings, startsOnAsk: false, ...(paused ? { paused } : {}) };
  }
  if (team?.admin === false) {
    const made = await postBot(name ? { name } : {}, request);
    let bot = made.bot;
    const warnings = made.warnings;
    try {
      if (chosen?.visibility === "everyone") bot = (await request<{ bot?: Bot }>(`/api/bots/${bot.id}/access`, { method: "PUT", body: JSON.stringify({ everyone: "chat", people: {} }) })).bot ?? bot;
    } catch (cause) {
      warnings.push(cause instanceof Error ? cause.message : String(cause));
    }
    return { bot, warnings, startsOnAsk: false, ...(made.paused ? { paused: made.paused } : {}) };
  }
  const placed = chosen ?? {};
  if (!readsDefaults()) {
    const { bot, paused, warnings } = await postBot({ ...placed, ...(name ? { name } : {}) }, request);
    return { bot, warnings, startsOnAsk: false, ...(paused ? { paused } : {}) };
  }
  const template = read ?? await defaultsTemplate(request);
  template.profile.name = name ?? freeName(template.profile.name!, bots);
  const draft = new BotCreationDraft(template, () => {}, request);
  const startsOnAsk = draft.bot.approvalMode === "auto" && draft.bot.computer === "local";
  if (startsOnAsk) draft.patch({ approvalMode: "ask" });
  const reportsTo = team ? reportsToFor(null, bots, team) ?? undefined : undefined;
  try {
    return { ...await createConfiguredBot(draft, request, undefined, placed.visibility, reportsTo), startsOnAsk };
  } finally {
    draft.dispose();
  }
}

const readsDefaults = () => !serverDenies("server.manage");

const defaultsTemplate = async (request: typeof api) => startingTemplate(await request<BotDefaultsAnswer>("/api/bot-defaults"), true);

const failed = (action: Extract<Action, { type: "newBot" }>, dispatch: (action: Action) => void, cause: unknown) => {
  if (isBotLimitRefusal(cause)) return;
  const message = t("newBot.failed", { error: cause instanceof Error ? cause.message : String(cause) });
  if (action.onError) action.onError(message);
  else dispatch({ type: "error", message });
};

/** New bot: a bot made at once from the New bot defaults, with its chat open and ready for the first message. On a team
 * the person names it first, since everyone it is shared with reads that name, and says who can use it: a bot shared
 * with others opens on the Team side, in the chat they all read. */
export async function makeNewBot(action: Extract<Action, { type: "newBot" }>, bots: readonly Bot[], dispatch: (action: Action) => void,
  showThreads: boolean, request: typeof api = api): Promise<void> {
  if (action.limits) {
    dispatch({ type: "botCreationPending", on: false });
    // With nowhere to choose them, no bot: never one without the limits asked for.
    return limitsAsker?.(async (chosen) => {
      const made = await postBot(chosen, request).catch((cause: unknown) => { if (isBotLimitRefusal(cause)) return null; throw cause; });
      if (!made) return;
      announceNewBot(dispatch, made.bot, made.warnings, { preserveSelection: action.preserveSelection, showThreads, source: "blank", paused: made.paused });
      action.onCreated?.(made.bot);
    });
  }
  // A team's Cloud asks who the bot is for; in server mode it is its maker's.
  const people = currentTeamPeople(), team = people?.perPerson ? null : people;
  let asked: { name: string; chosen: Placement; template?: NewBotDefaults; shared: boolean } | undefined;
  if (team && nameAsker) {
    dispatch({ type: "botCreationPending", on: false });
    let template: NewBotDefaults | undefined;
    try {
      if (team.admin !== false && readsDefaults()) template = await defaultsTemplate(request);
    } catch (cause) {
      failed(action, dispatch, cause);
      return;
    }
    const answer = await nameAsker();
    if (answer === null) return;
    asked = { name: answer.name, chosen: audiencePlacement(answer.audience), template, shared: answer.audience !== "me" };
    dispatch({ type: "botCreationPending", on: true });
  }
  let made: Awaited<ReturnType<typeof createNewBot>>;
  try {
    made = await createNewBot(bots, team, request, asked ?? {});
  } catch (cause) {
    failed(action, dispatch, cause);
    return;
  }
  announceNewBot(dispatch, made.bot, made.warnings, { preserveSelection: action.preserveSelection, showThreads, source: "blank", paused: made.paused });
  if (made.startsOnAsk) dispatch({ type: "notice", notice: { kind: "note", botName: null, text: t("newBot.startsOnAsk", { name: made.bot.name }) } });
  action.onCreated?.(made.bot);
}
