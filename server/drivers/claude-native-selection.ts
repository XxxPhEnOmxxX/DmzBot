import type { ToolScope } from "../../shared/tool-scope.ts";

// `--tools` reads a list split at commas and spaces, and `default` there means every built-in.
const PLAIN_NAME = /^[A-Za-z0-9_-]+$/;

const nativeNames = (selectors: readonly string[] = []) => selectors.flatMap((selector) => selector.startsWith("native:") ? [selector.slice("native:".length)] : []);

// Claude Code's loader of deferred MCP tools: without it every MCP definition rides each model call. It is kept unless
// the selection excludes it by name, and the lists this only narrows may leave it out.
const LOADER = "ToolSearch";

/** A bot's tool selection as Claude Code's own flags: `tools` is what `--tools` lists, `denied` what joins
 * `--disallowedTools`. It only narrows: `listed` (a guest's or the account's list) is never added to. */
export function claudeNativeSelection(scope: ToolScope | undefined, listed: readonly string[] | undefined): { tools: string[] | undefined; denied: string[] } {
  const excluded = nativeNames(scope?.deny);
  const denied = excluded.filter((name) => name !== "*");
  const allowed = excluded.includes("*") ? []
    : scope?.allow === undefined || scope.allow.includes("native:*") ? undefined
      : nativeNames(scope.allow).filter((name) => PLAIN_NAME.test(name) && name.toLowerCase() !== "default");
  if (allowed === undefined) return { tools: listed && [...listed], denied };
  return { tools: [...new Set([...allowed, LOADER])].filter((name) => !denied.includes(name) && (!listed || listed.includes("default") || listed.includes(name))), denied };
}
