// What a bot's tool selection and the capabilities it has off take out of its system prompt, so it is never told to use
// a tool it does not have. Each stretch of harness text is tied to the tools it teaches. A person's own words are never
// rewritten, and with no selection and nothing off every byte stays as it was.
import type { CapabilityId } from "../shared/capabilities.ts";
import { allowsTool, canUseMcpServer, type ToolScope } from "../shared/tool-scope.ts";
import { availableTools, catalogProfileFromEnv } from "./drivers/agents-catalog.ts";
import { toolCues } from "./drivers/agents-tool-cues.ts";
import { AGENTS_TOOLS, COMPUTER_TOOLS, toolsOffNames } from "./drivers/agents-tool-groups.ts";
import { HANDOFF_BROWSER_NOTE } from "./host/handoff-browser.ts";
import { PROVENANCE_PROMPT } from "./provenance-label.ts";
import { RECENT_WORK_INTRO } from "./recent-work.ts";
import { computerSelectionPrompt, OWN_SHELL_STILL_WORKS } from "./surface.ts";
import {
  AUTOMATION_COMPLETION_PROMPT, CREDENTIAL_PROMPT, LEARN_PROMPT, LEARN_RULES_PROMPT, PROFILE_PROMPT, ROOM_CLOSE_PROMPT,
  TEAM_MEMORY_PROMPT, TRIGGER_PROMPT, triggerPrompt, WIDGET_CARDS_PROMPT, type PromptPart,
} from "./system-prompt.ts";
import { SCOPE_RULES } from "./thread-notes.ts";
import { SESSION_SEARCH_SYSTEM_PROMPT, TOPIC_LOOKUP } from "./workspace.ts";

/** Stretches that make no sense without all of their tools: they leave whole. */
const STRETCHES: ReadonlyArray<{ text(): string; needs: readonly string[] }> = [
  { text: () => CREDENTIAL_PROMPT, needs: ["request_credential"] },
  { text: () => TRIGGER_PROMPT, needs: ["trigger"] },
  { text: () => triggerPrompt(false), needs: ["trigger"] },
  { text: () => AUTOMATION_COMPLETION_PROMPT, needs: ["trigger", "trigger_info"] },
  { text: () => WIDGET_CARDS_PROMPT, needs: ["show_widget"] },
  { text: () => PROFILE_PROMPT, needs: ["propose_profile"] },
  // LEARN_PROMPT first: it starts with the rules alone.
  { text: () => LEARN_PROMPT, needs: ["skill_manage"] },
  { text: () => LEARN_RULES_PROMPT, needs: ["skill_manage"] },
  { text: () => TEAM_MEMORY_PROMPT, needs: ["propose_team_memory"] },
  { text: () => SESSION_SEARCH_SYSTEM_PROMPT, needs: ["session_search"] },
  { text: () => ROOM_CLOSE_PROMPT, needs: ["close_thread"] },
  { text: computerSelectionPrompt, needs: ["select_computer"] },
  { text: () => HANDOFF_BROWSER_NOTE, needs: ["select_computer"] },
];

/** Every built-in tool whose name can only mean the tool. The one-word names are ordinary words in a sentence. */
const NAMED_TOOLS = AGENTS_TOOLS.filter((name) => name.includes("_"));
const ONE_WORD_CALLS: ReadonlyArray<[tool: string, call: RegExp]> = [["trigger", /trigger action=/], ["burst", /use burst\b/]];

/** Parts that are all harness text, where a sentence naming a denied tool can leave on its own. */
const SENTENCE_PARTS = new Set(["setup", "files", "shell", "computer", "computer-selection", "plan", "composio", "browser", "data",
  "meetings", "assignment", "credential", "recall", "routine", "routine-execution", "profile", "learn", "images",
  "mcp", "memory-rules", "automation-reply"]);
/** The harness text inside parts that also carry the person's notes and past messages, which stay as they are. */
const INTROS: Readonly<Record<string, string>> = { recent: RECENT_WORK_INTRO, memory: SCOPE_RULES };
/** Parts about working with other bots, empty for one that cannot hand work on. */
const TEAM_PARTS = new Set(["roster", "availability", "mentions"]);
/** What only a bot with a terminal and files of its own can follow: where they are, long commands. */
const FILE_PARTS = new Set(["files", "shell"]);
const SERVER_PARTS: Readonly<Record<string, string>> = { composio: "composio", browser: "browser", data: "data" };

export function toolScopePrompt(scope: ToolScope | undefined, off: readonly CapabilityId[] = [], noComputer = false) {
  const offNames = toolsOffNames(off), untouched = scope === undefined && off.length === 0 && !noComputer;
  const allows = (name: string) => !offNames.has(name) && !(noComputer && COMPUTER_TOOLS.has(name)) && allowsTool(scope, { kind: "mcp", server: "agents", name });
  const opensFiles = !off.includes("files");
  const uses = (server: string) => canUseMcpServer(scope, server);
  const denied = untouched ? [] : [
    ...NAMED_TOOLS.filter((name) => !allows(name)).map((name) => new RegExp(`\\b${name}\\b`)),
    ...ONE_WORD_CALLS.filter(([name]) => !allows(name)).map(([, call]) => call),
    // Connected apps' own tools, which a setup turn names.
    ...(uses("composio") ? [] : [/\bCOMPOSIO_/]),
  ];
  const namesDenied = (text: string) => denied.some((call) => call.test(text));
  const whole = (text: string) => untouched ? text : STRETCHES.reduce((out, { text: stretch, needs }) =>
    needs.every(allows) ? out : out.replaceAll(stretch(), "").replaceAll(stretch().trim(), ""), opensFiles ? text : text.replaceAll(OWN_SHELL_STILL_WORKS, ""));
  /** Harness text as this selection leaves it. */
  const say = (text: string) => whole(text).split(/(?<=[.!?;])(?=\s)/).filter((sentence) => !namesDenied(sentence)).join("");

  const partText = ({ id, text }: PromptPart): string => {
    if (!opensFiles && FILE_PARTS.has(id)) return "";
    if (SERVER_PARTS[id] && !uses(SERVER_PARTS[id])) return "";
    if (TEAM_PARTS.has(id) && !allows("coordinate_bots")) return "";
    if (id === "coordination") {
      if (!allows("coordinate_bots")) return text.includes(PROVENANCE_PROMPT) ? PROVENANCE_PROMPT : "";
      // One rule per line.
      return text.split("\n").filter((line) => !namesDenied(line)).join("\n");
    }
    // Previews of the person's own automations: never rewritten, only left out.
    if (id === "active-routines") return allows("trigger_info") ? text : "";
    // The team's own notes ride in front of the rule about saving to them.
    if (id === "team-memory") return whole(text);
    const intro = INTROS[id];
    if (intro) {
      const kept = text.replace(intro, () => say(intro));
      return allows("session_search") ? kept : kept.replace(`; ${TOPIC_LOOKUP}`, "");
    }
    return SENTENCE_PARTS.has(id) ? say(text) : text;
  };

  return {
    off,
    /** Whether the bot keeps the terminal and file tools its AI has. */
    opensFiles,
    allows,
    uses,
    say,
    /** The bot's own skills index: by path where its AI has a work `folder` to read them in, by name where it can only load
     * them with skill_read, and nothing where it can do neither. */
    skillsIndex: (folder: boolean, agents: boolean, index: (opensFiles: boolean) => string): string =>
      folder && opensFiles ? index(true) : agents && allows("skill_read") ? index(false) : "",
    parts: (parts: PromptPart[]): PromptPart[] => untouched ? parts : parts.map((part) => ({ ...part, text: partText(part) })),
    /** "When to use tools", cueing only what is left. */
    cues: (env: NodeJS.ProcessEnv) => toolCues(availableTools(catalogProfileFromEnv(env)).filter((tool) => allows(tool.name))),
    memory: <T extends object>(opts: T): T & { noWrites?: true; fileTools?: boolean } =>
      ({ ...opts, ...(opensFiles ? {} : { fileTools: false }), ...(allows("memory_update") ? {} : { noWrites: true as const }) }),
  };
}
