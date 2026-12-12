import { t } from "@/lib/i18n";
import { PASSWORD_MIN } from "./identity-api";

/** The only rule a person sees up front: how many characters of the twelve they have. Length is not announced as they type. */
export function PasswordMeter({ value }: { value: string }) {
  const count = [...value.normalize("NFC")].length;
  return (
    <p className="text-[12px] text-ink-secondary" data-password-meter>
      {count >= PASSWORD_MIN ? t("identity.password.enough", { count }) : t("identity.password.count", { count, min: PASSWORD_MIN })}
    </p>
  );
}

export const passwordLongEnough = (value: string): boolean => [...value.normalize("NFC")].length >= PASSWORD_MIN;
