// Security: the folders a conversation's data is loaded from and exported to. Its tables are its audience's alone (layer.ts),
// so the bot's common folder, which every conversation reaches, is neither.
export interface DataFoldersAt {
  /** The folder the conversation is pinned to or would take; none when it takes no folder of its own. */
  work: string | null | undefined;
  /** `task-workspaces/<bot>/<conversation>`. */
  own: string;
  /** The bot's common folder. */
  common: string;
  /** `workspaces/<layer>`, which the conversation's turns are lent. */
  layer: string;
  room: boolean;
}

export interface DataFolders {
  /** What a relative path starts from: where the bot works. */
  cwd: string;
  load: string[];
  exportTo: string;
}

export function dataFolders({ work, own, common, layer, room }: DataFoldersAt): DataFolders {
  const configured = work && work !== own && work !== common ? work : null;
  if (configured) return { cwd: configured, load: [configured, layer], exportTo: layer };
  return room ? { cwd: common, load: [layer], exportTo: layer } : { cwd: own, load: [own], exportTo: own };
}
