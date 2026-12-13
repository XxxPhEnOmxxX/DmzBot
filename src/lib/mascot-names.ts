import type { MascotColor } from "../../shared/wire";
import { t } from "@/lib/i18n";
import { en, type LocaleKey } from "@/locales";

export function colorName(color: MascotColor): string {
  const key = `mascot.color.${color}`;
  return Object.hasOwn(en, key) ? t(key as LocaleKey) : color;
}
