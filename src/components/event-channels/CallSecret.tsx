import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import type { ChannelView } from "../../../shared/event-channel-view";
import { SETTINGS_INPUT } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";

type Named = NonNullable<ChannelView["source"]["callSecret"]>;
interface CallSecretProps { channel: Pick<ChannelView, "id" | "revision" | "canChange" | "source">; onChanged: () => void }

/** The secret a channel sends to the system it asks. Nothing to show when its saved flow names none. */
export function CallSecret({ channel, onChanged }: CallSecretProps) {
  const named = channel.source.callSecret;
  // Another name or origin starts over: what was typed or given for one is not for the other.
  return channel.canChange && named ? <Asks key={`${channel.id} ${named.name} ${named.origin}`} id={channel.id} revision={channel.revision} named={named} onChanged={onChanged} /> : null;
}

function Asks({ id, revision, named: { name, origin, kept }, onChanged }: { id: string; revision: number; named: Named; onChanged: () => void }) {
  const [given, setGiven] = useState(false), [replacing, setReplacing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null), replace = useRef<HTMLButtonElement>(null), running = useRef(false), moved = useRef(false), ids = useId();
  const open = replacing || !(kept || given);
  useEffect(() => {
    if (moved.current) (open ? field : replace).current?.focus();
    moved.current = false;
  }, [open]);
  const turn = (to: boolean) => { moved.current = true; setError(null); setReplacing(to); };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (running.current) return;
    const value = field.current?.value.trim();
    if (!value) { setError(t("eventChannels.callSecret.empty")); field.current?.focus(); return; }
    running.current = true;
    setBusy(true); setError(null);
    try {
      await api(`/api/event-channels/${id}/call-secret`, { method: "PUT", body: JSON.stringify({ revision, name, value }) });
      if (field.current) field.current.value = "";
      moved.current = true;
      setGiven(true); setReplacing(false);
      onChanged();
    } catch (cause) {
      // Security: only words of this screen. The answer's own could repeat what was sent.
      const { status } = cause as { status?: number };
      setError(t(status === 400 ? "eventChannels.callSecret.refused" : status === 409 ? "eventChannels.callSecret.changed" : "eventChannels.callSecret.failed"));
      if (status === 409) onChanged();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="space-y-2 text-[13px]">
      <h3 className="font-medium text-ink">{t("eventChannels.callSecret")}</h3>
      <p className="break-words text-ink">{t("eventChannels.callSecret.goes", { name, origin })}</p>
      <p role="status" className="text-ink-secondary">{given && !open ? t("eventChannels.callSecret.saved") : t(kept || given ? "eventChannels.callSecret.kept" : "eventChannels.callSecret.missing")}</p>
      {open ? (
        <form noValidate onSubmit={(event) => void save(event)} className="space-y-2">
          <label htmlFor={ids} className="block font-medium text-ink">{t("eventChannels.callSecret.value")}</label>
          {/* Security: uncontrolled, because React writes the value of a controlled field into the page's markup. */}
          <input ref={field} id={ids} type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} readOnly={busy} aria-describedby={`${ids}-hint${error ? ` ${ids}-error` : ""}`} aria-invalid={error !== null} className={SETTINGS_INPUT} />
          <p id={`${ids}-hint`} className="text-[12px] text-ink-secondary">{t("eventChannels.callSecret.hint")}</p>
          {error && <p id={`${ids}-error`} role="alert" className="text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" aria-disabled={busy} className="ui-button ui-button-md">{t("eventChannels.callSecret.save")}</button>
            {replacing && <button type="button" disabled={busy} onClick={() => turn(false)} className="ui-button ui-button-md ui-button-ghost">{t("common.cancel")}</button>}
          </div>
        </form>
      ) : <>
        <button ref={replace} type="button" onClick={() => turn(true)} className="ui-button ui-button-md">{t("eventChannels.callSecret.replace")}</button>
        <p className="text-[12px] text-ink-secondary">{t("eventChannels.callSecret.stop")}</p>
      </>}
    </section>
  );
}
