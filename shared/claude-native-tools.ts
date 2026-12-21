import type { ToolScope } from "./tool-scope.ts";

// Claude Code 2.1.353's built-in tool names, `Task` and `Agent` being one tool. Which of them a CLI offers depends on how
// it runs, so a name outside this list is only warned about, never refused.
const CLAUDE_NATIVE_TOOLS = new Set([
  "Agent", "AskUserQuestion", "Bash", "BashOutput", "CronCreate", "CronDelete", "CronList", "Edit", "EnterPlanMode",
  "EnterWorktree", "ExitPlanMode", "ExitWorktree", "Glob", "Grep", "KillBash", "KillShell", "ListAgents",
  "ListMcpResourcesTool", "LSP", "Monitor", "MultiEdit", "NotebookEdit", "NotebookRead", "PowerShell", "PushNotification",
  "Read", "ReadMcpResourceTool", "RemoteTrigger", "ReportFindings", "ScheduleWakeup", "SendMessage", "SendUserFile",
  "Skill", "Task", "TaskCreate", "TaskGet", "TaskList", "TaskOutput", "TaskStop", "TaskUpdate", "TeamCreate",
  "TeamDelete", "TodoWrite", "ToolSearch", "WebFetch", "WebSearch", "Workflow", "Write",
]);

/** The native names of a selection that Claude Code has no tool for. */
export function unknownClaudeNativeTools(scope: ToolScope | undefined): string[] {
  const names = [...(scope?.allow ?? []), ...(scope?.deny ?? [])]
    .flatMap((selector) => selector.startsWith("native:") ? [selector.slice("native:".length)] : []);
  return [...new Set(names)].filter((name) => name !== "*" && !CLAUDE_NATIVE_TOOLS.has(name));
}
