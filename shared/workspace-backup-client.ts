// Exact app-owned browser state that belongs in an encrypted full backup.
// Never include cookies, authentication tokens, connection caches or unknown keys.
export const WORKSPACE_BACKUP_CLIENT_KEYS = [
  "dmz-drafts",
  "dmz-draft-attachments",
  "dmz-draft-send-ids",
  "dmz-draft-channel-modes",
  "dmz-skin",
  "dmz-show-threads",
  "dmz-show-run-card",
  "dmz-send-key",
  "dmz-color-user-bubbles",
  "dmz-chat-width",
  "dmzbot.sidebarDensity",
  "dmzbot.sidebarToolsLayout",
  "dmzbot.sidebarCollapsedSections.v1",
  "dmzbot.sidebarSectionOrder.v1",
  "dmz-analytics-opt-out",
  "dmzbot.remote-voice.v1",
] as const;

export type WorkspaceBackupClientState = Partial<Record<(typeof WORKSPACE_BACKUP_CLIENT_KEYS)[number], string>>;
