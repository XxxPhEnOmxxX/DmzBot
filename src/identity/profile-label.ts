// How a profile is named on a screen: a factory profile is translated by its kind, a company profile has its own name.
import { t } from "@/lib/i18n";
import type { ProfileRef } from "../../shared/identity/types";

export const profileLabel = (profile: ProfileRef | null): string =>
  !profile ? t("identity.profile.none") : profile.kind === "custom" ? profile.name : t(`identity.role.${profile.kind}` as "identity.role.owner");
