// What a connection or a resource is called where the server did not name it (2026-12-27-89).
import type { CapabilityId } from "../../../shared/capabilities";
import { isConnectableSkill } from "../../../shared/connections";
import { t } from "@/lib/i18n";

export const itemLabel = (item: string): string => item === "browser" || item === "computer" ? t(`studio.newBot.item.${item}`)
  : isConnectableSkill(item) ? t(`server.studio.connection.item.${item}`)
  : item.includes(":") ? item.slice(item.indexOf(":") + 1) : t(`botAccess.capabilities.${item as CapabilityId}`);
