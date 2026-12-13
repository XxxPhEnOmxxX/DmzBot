import { ImagePlus, Loader2, Trash2 } from "lucide-react";

import type { Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { MASCOT_COLOR_LABEL, colorSwatch, MASCOT_COLOR_NAMES } from "@/lib/mascot";
import { BOT_AVATAR_CROPS } from "../../shared/bot-avatar";
import { AvatarImageGenerator } from "./AvatarImageGenerator";
import { AvatarFraming, OrganizationAvatarIcons, useAvatarImage, useResetAvatar, type AvatarPatch } from "./avatar-editing";
import { useBotEditor } from "./bot-settings/BotEditorContext";
import { IpeGallery } from "./IpeGallery";
import { t } from "@/lib/i18n";
import { colorName } from "@/lib/mascot-names";

export function BotProfileAvatarCard({
  bot,
  onPatch,
}: {
  bot: Bot;
  onPatch: (patch: AvatarPatch) => void;
}) {
  const { fileRef, crop, uploading, generating, busy, error, upload, removeImage, generate } = useAvatarImage(bot, onPatch);
  const { draft = false } = useBotEditor();
  const reset = useResetAvatar();

  return (
    <div className="overflow-hidden rounded-xl border border-hairline/40 bg-card">
      <div className="flex items-center justify-between border-b border-hairline/40 px-3 py-2.5">
        <span className="rounded-lg bg-control px-3 py-1.5 text-[14px] font-medium text-ink">{t("botIdentity.avatar")}</span>
        <button
          disabled={busy}
          onClick={() => onPatch(reset)}
          className="rounded-md px-2 py-1.5 text-[13px] text-ink-secondary hover:bg-control hover:text-ink disabled:opacity-50"
        >
          {t("botIdentity.resetMascot")}
        </button>
      </div>

      <div className="p-3">
        <OrganizationAvatarIcons busy={busy} onUpload={(file) => void upload(file)} />
        {crop !== "mascot" && bot.avatarUrl && <AvatarFraming bot={bot} disabled={busy} onPatch={onPatch} />}

        <div className="mb-2 mt-2 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
          {t("ipe.collection")}
        </div>
        <IpeGallery bot={bot} busy={busy} automatic={draft} onPatch={onPatch} />

        <div className="mt-2 flex gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="sr-only"
            onChange={(event) => void upload(event.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-50"
          >
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
            {t("botIdentity.uploadImage")}
          </button>
          {bot.avatarUrl && (
            <button
              type="button"
              onClick={removeImage}
              disabled={busy}
              aria-label={t("botIdentity.removeAvatar")}
              title={t("botIdentity.removeImage")}
              className="flex size-10 items-center justify-center rounded-lg text-ink-secondary hover:bg-control hover:text-danger disabled:opacity-50"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
        <div className="mt-1.5 text-[12px] text-ink-secondary">{t("botIdentity.imageTypes")}</div>

        {/* Circle, Rounded and Square only crop a custom photo. Keep the row for a bot already on one, so it can switch back. */}
        {(bot.avatarUrl || crop !== "mascot") && (
          <>
            <div className="mb-2 mt-4 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
              {t("botIdentity.shape")}
            </div>
            <div className="grid grid-cols-4 overflow-hidden rounded-lg border border-hairline/40">
              {BOT_AVATAR_CROPS.map((candidate, index) => (
                <button
                  key={candidate}
                  type="button"
                  disabled={busy}
                  aria-pressed={crop === candidate}
                  onClick={() => onPatch({ avatarCrop: candidate })}
                  className={cn(
                    "py-1.5 text-[13px] disabled:opacity-50",
                    index > 0 && "border-l border-hairline/40",
                    crop === candidate ? "bg-control text-ink" : "text-ink-secondary hover:bg-control/60 hover:text-ink",
                  )}
                >
                  {t(`botIdentity.crop.${candidate}` as never)}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="mb-2 mt-4 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
          {t("botIdentity.color")}
        </div>
        <div className="flex flex-wrap gap-2.5">
          {MASCOT_COLOR_NAMES.map((color) => (
            <button
              key={color}
              type="button"
              disabled={busy}
              aria-pressed={bot.color === color}
              onClick={() => onPatch({ color })}
              className={cn(
                "size-10 rounded-full border-2 border-transparent transition-transform hover:scale-110 disabled:opacity-50",
                bot.color === color && "ring-2 ring-accent-border ring-offset-2 ring-offset-card",
              )}
              style={{ background: colorSwatch(color) }}
              title={t(MASCOT_COLOR_LABEL[color])}
              aria-label={t("mascot.useColor", { color: colorName(color) })}
            />
          ))}
        </div>

        <AvatarImageGenerator
          botLabel={bot.title || bot.name}
          disabled={uploading}
          generating={generating}
          onGenerate={generate}
        />

        {error && <div role="alert" className="mt-3 text-[12px] text-danger">{error}</div>}
      </div>
    </div>
  );
}
