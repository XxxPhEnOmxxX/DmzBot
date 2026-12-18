/** The system prompt part for a bot with the agents tools: no server joins meetings, so it says so to a meeting link. */
export function meetingsUnavailablePrompt({ agentsTools }: { agentsTools: boolean }): string {
  if (!agentsTools) return "";
  return " You have no meeting tools here, so you can't join meetings to take notes. When the person asks you to join one or sends a meeting link, tell them in one line: Meeting notes aren't available on this server.";
}
