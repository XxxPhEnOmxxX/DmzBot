import { useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { artworkFor } from "@/lib/ipe-motion/artwork";
import { useIpeCapability } from "@/state/ipe-capability";
import type { Bot } from "@/state/store";
import { avatarEntries } from "../../packages/phone-protocol/src/ipe-catalog.generated";
import { resolveAvatarId, type AvatarId } from "../../shared/ipe-avatar";
import type { AvatarPatch } from "./avatar-editing";
import { IpeAvatar } from "./IpeAvatar";
import { Select } from "./Select";

type Entry = { id: AvatarId; collection: string; family: string; variant: string };

export interface IpeGalleryProps {
  bot: Pick<Bot, "avatarId" | "avatarUrl" | "avatarCrop" | "mascotBody">;
  busy?: boolean;
  /** A bot not created yet: with no choice made, the server picks the least used avatar. */
  automatic?: boolean;
  onPatch: (patch: AvatarPatch) => void;
  entries?: readonly Entry[];
}

const unique = (values: string[]) => [...new Set(values)];

/** Arrow keys move inside a group that holds one tab stop, as in any tab list. */
function moveFocus(event: KeyboardEvent<HTMLElement>, selector: string) {
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(selector)];
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  const next = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
  if (at < 0 || next === undefined) return;
  event.preventDefault();
  items[(next + items.length) % items.length]!.focus();
}

export function IpeGallery({ bot, busy = false, automatic = false, onPatch, entries = avatarEntries }: IpeGalleryProps) {
  const supported = useIpeCapability();
  const picture = Boolean(bot.avatarUrl) && (bot.avatarCrop ?? "mascot") !== "mascot";
  const unset = automatic && !bot.avatarId;
  const current = resolveAvatarId(bot.avatarId, bot.mascotBody);
  const chosen = picture || unset ? undefined : current;
  const [shown, setShown] = useState<AvatarId>(current);
  // A choice made here or undone by the server is the one to look at again.
  const [followed, setFollowed] = useState(current);
  if (followed !== current) {
    setFollowed(current);
    setShown(current);
  }
  const entry = entries.find(({ id }) => id === shown) ?? entries[0]!;
  const collections = unique(entries.map(({ collection }) => collection));
  const within = entries.filter(({ collection }) => collection === entry.collection);
  const families = unique(within.map(({ family }) => family));
  const variants = within.filter(({ family }) => family === entry.family);
  const show = (matches: (candidate: Entry) => boolean) => {
    const found = entries.filter(matches);
    setShown((found.find(({ id }) => id === chosen) ?? found[0]!).id);
  };
  const disabled = busy || supported !== true;

  return (
    <div data-ipe-gallery>
      {collections.length > 1 && (
        <Select
          className="mb-2.5 w-full"
          aria-label={t("ipe.collection")}
          value={entry.collection}
          onChange={(event) => show(({ collection }) => collection === event.target.value)}
        >
          {collections.map((name) => <option key={name}>{name}</option>)}
        </Select>
      )}
      <div
        role="tablist"
        aria-label={t("ipe.family")}
        onKeyDown={(event) => moveFocus(event, '[role="tab"]')}
        className="flex gap-0.5 rounded-full bg-ink/[0.05] p-[3px]"
      >
        {families.map((family) => {
          const selected = family === entry.family;
          const pick = () => { if (!selected) show((candidate) => candidate.collection === entry.collection && candidate.family === family); };
          return (
            <button
              key={family}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={pick}
              onFocus={pick}
              className={cn(
                "min-w-0 flex-1 rounded-full px-3 py-1 text-[13px] touch:py-2 focus-visible:outline-2 focus-visible:outline-accent",
                selected ? "bg-ink/[0.1] font-medium text-ink" : "text-ink-secondary hover:text-ink",
              )}
            >
              {family}
            </button>
          );
        })}
      </div>
      <div data-ipe-preview={entry.id} className="flex flex-col items-center gap-1 py-3">
        <IpeAvatar art={artworkFor(entry.id)} size={112} seed={1} />
        <span className="text-[13px] font-medium text-ink" aria-live="polite">{entry.family} {entry.variant}</span>
      </div>
      <div
        role="group"
        aria-label={t("ipe.variant")}
        onKeyDown={(event) => moveFocus(event, "[data-ipe-avatar-option]")}
        className="grid grid-cols-3 gap-1.5"
      >
        {variants.map(({ id, family, variant }) => (
          <button
            key={id}
            type="button"
            data-ipe-avatar-option={id}
            disabled={disabled}
            aria-pressed={chosen === id}
            aria-label={`${family} ${variant}`}
            tabIndex={id === entry.id ? 0 : -1}
            onFocus={() => setShown(id)}
            onClick={() => onPatch({ avatarId: id, avatarCrop: "mascot" })}
            className={cn(
              "flex min-w-0 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[12px] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-accent",
              chosen === id ? "bg-ink/[0.08] text-ink inset-ring-[1.5px] inset-ring-ink/25" : "text-ink-secondary hover:bg-ink/[0.05] hover:text-ink",
            )}
          >
            <img src={artworkFor(id).preview} alt="" width={52} height={52} draggable={false} />
            <span className="max-w-full truncate">{variant}</span>
          </button>
        ))}
      </div>
      {automatic && (
        <button
          type="button"
          data-ipe-automatic
          disabled={busy}
          aria-pressed={unset && !picture}
          onClick={() => onPatch({ avatarId: undefined, avatarCrop: "mascot" })}
          className={cn(
            "mx-auto mt-2 flex rounded-full px-3 py-1 text-[13px] disabled:opacity-50",
            unset && !picture ? "bg-ink/[0.1] text-ink" : "text-ink-secondary hover:bg-ink/[0.05] hover:text-ink",
          )}
        >
          {t("ipe.automatic")}
        </button>
      )}
      {supported === false && <p role="status" className="mt-2 text-[12px] text-ink-secondary">{t("ipe.unavailable")}</p>}
    </div>
  );
}
