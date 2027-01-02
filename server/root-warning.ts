/** Said once at start, never a reason to stop it (change 2027-01-01-03): Claude Code refuses full access to root. */
export function warnIfRunningAsRoot(uid: number | undefined = process.getuid?.(), warn: (line: string) => void = console.warn): void {
  if (uid !== 0) return;
  warn("WARNING: the DmzBot server is running as root. Do not run it as root: Claude Code refuses full access to root, so turns of Claude bots with full access fail. Run the server as a normal (non-root) user.");
}
