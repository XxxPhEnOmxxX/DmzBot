// The sections the bot settings window had, with the words its search knew: what the search of the Studio still has to
// find, and where a link to each still has to land.
export const OLD_BOT_SECTIONS = [
  { id: "overview", keywords: ["summary", "status", "what it does", "won't", "prompt", "what the model sees"] },
  { id: "identity", keywords: ["name", "title", "avatar", "blurb", "instructions"] },
  { id: "soul", keywords: ["standing instructions", "instructions", "persona", "rules", "soul.md"] },
  { id: "skills", keywords: ["skills", "learned", "procedures", "teach"] },
  { id: "memory", keywords: ["memory", "notes", "remember", "topics"] },
  { id: "library", keywords: ["library", "made", "pages", "apps", "files", "published"] },
  { id: "routines", keywords: ["schedule", "routines", "cron", "tasks"] },
  { id: "access", keywords: ["works on", "computer", "vm", "cloud", "vps", "folder", "workspace", "browser", "connected apps", "composio", "webhooks", "always allow", "grants", "tool selection", "tools", "capabilities", "research", "mcp", "allow", "exclude"] },
  { id: "links", keywords: ["links", "agents", "who can ask", "ligações", "pedir"] },
  { id: "vault", keywords: ["vault", "password", "passwords", "login", "logins", "secret", "secrets", "api key", "credential", "cofre", "senha"] },
  { id: "model", keywords: ["engine", "model", "provider", "cli", "effort", "check before done", "checker", "second opinion", "light model", "teammates"] },
  { id: "permissions", keywords: ["auto mode", "approve", "auto approve", "review", "routine approvals"] },
  { id: "voice", keywords: ["voice", "alerts", "notifications", "speak"] },
  { id: "visibility", keywords: ["visibility", "who can see", "private", "people", "admins", "members", "access", "hide"] },
  { id: "operators", keywords: ["operators", "who guides", "supervise", "operadores", "supervisionar"] },
  { id: "history", keywords: ["history", "changes", "undo", "rollback", "log"] },
  { id: "usage", keywords: ["tokens", "cost", "billing"] },
] as const;
