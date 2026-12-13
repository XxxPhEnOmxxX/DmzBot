import { isAvatarId, type AvatarId } from "../shared/ipe-avatar.ts";

// The default avatar sits beside newBotDefaults in config.json, because a release without the collection refuses a
// profile field it does not know.

type Defaults = { profile: { avatarId?: AvatarId | null; modelSelection?: unknown } };

export function readDefaultAvatar<T extends { newBotDefaults?: Defaults; newBotDefaultAvatarId?: string }>({ newBotDefaultAvatarId, ...config }: T) {
  if (config.newBotDefaults && isAvatarId(newBotDefaultAvatarId)) config.newBotDefaults.profile.avatarId = newBotDefaultAvatarId;
  return config;
}

export function writeNewBotDefaults(disk: Record<string, unknown>, defaults: Defaults): void {
  const { avatarId, ...profile } = defaults.profile;
  if (avatarId) disk.newBotDefaultAvatarId = avatarId;
  else if (Object.hasOwn(defaults.profile, "avatarId")) delete disk.newBotDefaultAvatarId;
  disk.newBotDefaults = { ...defaults, profile };
  if (profile.modelSelection) disk.defaultModelSelection = profile.modelSelection;
  else delete disk.defaultModelSelection;
}
