/** What a call does to the world, for the gates and the automation mandate (ADR 0021). Reading has no class. */
export type ActionClass = "send-pay" | "write" | "delete" | "grant-access";

/** What a person decided a tool of their own MCP server counts as (`server/action-class.ts` `override`). */
export type ToolClass = ActionClass | "read";
export type ToolClasses = Record<string, ToolClass>;
export const TOOL_CLASSES: readonly ToolClass[] = ["read", "write", "send-pay", "grant-access", "delete"];
