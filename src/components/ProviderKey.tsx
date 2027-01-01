// An AI's provider address and key (change 2026-12-14-27), shown to whoever the server tells about the key (only who
// manages providers). Security: the key field is uncontrolled and emptied on every send, so a key never becomes an
// attribute in the page and nothing ever shows one back.
import { useRef, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { api, type InstanceInfo } from "@/state/store";
import { useStoreActions, useStoreSelector } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { ProviderCredentialStatus, ProviderDeclaration } from "../../shared/provider-credential";
import { InAppSignIn } from "./ClaudeSignIn";
import { ConfirmDialog } from "./ConfirmDialog";
import { KEY_FIELD } from "./keys/KeyRow";

type Copy = Record<ProviderCredentialStatus["state"] | "title" | "field" | "placeholder" | "save" | "replace" | "remove" | "removeTitle" | "removeBody", LocaleKey>;
const KEY: Copy = {
  missing: "providerKey.state.missing", configured: "providerKey.state.configured", refused: "providerKey.state.refused", expired: "providerKey.state.expired",
  title: "providerKey.title", field: "providerKey.field", placeholder: "providerKey.placeholder", save: "providerKey.save", replace: "providerKey.replace",
  remove: "providerKey.remove", removeTitle: "providerKey.removeTitle", removeBody: "providerKey.removeBody",
};
/** A Claude account takes the token of `claude setup-token`, not a provider's key. */
const TOKEN: Copy = {
  missing: "providerToken.state.missing", configured: "providerToken.state.configured", refused: "providerToken.state.refused", expired: "providerToken.state.expired",
  title: "providerToken.title", field: "providerToken.field", placeholder: "providerToken.placeholder", save: "providerToken.save", replace: "providerToken.replace",
  remove: "providerToken.remove", removeTitle: "providerToken.removeTitle", removeBody: "providerToken.removeBody",
};
/** The names an engine reads, where it fixes them or has usual ones; the server checks whatever is sent. */
const USUAL_NAMES: Record<string, { keyEnv: string; baseUrlEnv?: string }> = {
  kimiAgent: { keyEnv: "KIMI_MODEL_API_KEY", baseUrlEnv: "KIMI_MODEL_BASE_URL" },
  codex: { keyEnv: "DMZBOT_CODEX_API_KEY" },
};
const FIELD = cn(KEY_FIELD, "w-full touch:min-h-11");
const BUTTON = "ui-button ui-button-sm touch:min-h-11!";

export function ProviderKey({ instance, className }: { instance: InstanceInfo; className?: string }) {
  const { refreshInstances } = useStoreActions();
  const bots = useStoreSelector((state) => state.bots);
  const secret = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  const [confirming, setConfirming] = useState<"credential" | "declaration" | null>(null);
  const { credential, declaration } = instance;
  if (!credential) return null;
  // A Claude account takes a token and no declaration.
  const declarable = instance.driverKind !== "claudeAgent";
  const copy = declarable ? KEY : TOKEN;
  const users = bots.filter((bot) => bot.modelSelection?.instanceId === instance.instanceId).map((bot) => bot.name);

  const send = async (what: "credential" | "declaration", method: "PUT" | "DELETE", body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/${what}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      await refreshInstances();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };
  const saveKey = (event: FormEvent) => {
    event.preventDefault();
    const value = secret.current?.value.trim() ?? "";
    if (secret.current) secret.current.value = "";
    if (value && !busy) void send("credential", "PUT", { secret: value });
  };

  return (
    <div data-provider-key={instance.instanceId} className={cn("space-y-2 text-[13px]", className)}>
      <p className="flex flex-wrap items-baseline gap-x-2 text-ink">
        <span>{t(copy.title)}</span>
        <span data-provider-key-state="" className="text-ink-secondary">{t(copy[credential.state])}</span>
      </p>
            {credential.sandboxOff && <p data-provider-notice="sandbox-off" role="alert" className="text-[12px] leading-relaxed text-danger">{t("providerToken.sandboxOff")}</p>}
      {credential.loginFile && <p data-provider-notice="login-file" role="alert" className="break-words text-[12px] leading-relaxed text-danger">{t("providerToken.loginFile", { path: credential.loginFile })}</p>}
      {!declarable && <p data-terms-notice="" className="text-[12px] leading-relaxed text-ink-secondary">{t("providerTerms.sharedAccount")}</p>}
      {!declarable && !credential.sandboxOff && (signingIn
        ? <InAppSignIn instance={instance} own={false} token onDone={() => setSigningIn(false)} />
        : <button type="button" data-claude-token-sign-in="" disabled={busy} onClick={() => setSigningIn(true)} className={cn(BUTTON, credential.state !== "configured" && "ui-button-primary")}>{t("providerToken.signIn")}</button>)}
      {!declarable && <p className="text-[12px] leading-relaxed text-ink-secondary">{t("providerToken.orPaste")}</p>}
      {declaration && <p className="break-all font-mono text-[11px] text-ink-secondary">{declaration.baseUrl}</p>}
      {(declaration || !declarable) && (
        <form data-provider-key-form="" onSubmit={saveKey} className="flex flex-wrap items-center gap-2">
          <input ref={secret} type="password" autoComplete="off" maxLength={8192} disabled={credential.sandboxOff} aria-label={t(copy.field, { name: instance.displayName })}
            placeholder={t(copy.placeholder)} className={cn(FIELD, "min-w-0 flex-1 basis-48 font-mono")} />
          <button type="submit" disabled={busy || credential.sandboxOff} className={BUTTON}>
            {busy && <Loader2 size={13} className="animate-spin" />}{t(credential.state === "missing" ? copy.save : copy.replace)}
          </button>
          {credential.state !== "missing" && <button type="button" disabled={busy} onClick={() => setConfirming("credential")} className={BUTTON}>{t(copy.remove)}</button>}
        </form>
      )}
      {declarable && (
        <button type="button" aria-expanded={addressOpen} onClick={() => setAddressOpen(!addressOpen)} className={BUTTON}>{t("providerKey.address")}</button>
      )}
      {declarable && addressOpen && (
        <Declaration instance={instance} declaration={declaration} busy={busy}
          onSave={(next) => void send("declaration", "PUT", next)} onRemove={() => setConfirming("declaration")} />
      )}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
      <ConfirmDialog open={confirming !== null} pending={busy}
        title={t(confirming === "declaration" ? "providerKey.removeAddressTitle" : copy.removeTitle, { name: instance.displayName })}
        body={[t(confirming === "declaration" ? "providerKey.removeAddressBody" : copy.removeBody, { name: instance.displayName }),
          users.length ? t("providerKey.removeUsers", { bots: users.join(", ") }) : ""].filter(Boolean).join(" ")}
        confirmLabel={t("accounts.remove")} onCancel={() => setConfirming(null)} onConfirm={() => confirming && void send(confirming, "DELETE")} />
    </div>
  );
}

function Declaration({ instance, declaration, busy, onSave, onRemove }: {
  instance: InstanceInfo; declaration: ProviderDeclaration | undefined; busy: boolean; onSave: (next: ProviderDeclaration) => void; onRemove: () => void;
}) {
  const usual = USUAL_NAMES[instance.driverKind];
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (name: string) => String(form.get(name) ?? "").trim();
    const models = read("models").split(",").map((model) => model.trim()).filter(Boolean);
    onSave({
      keyEnv: read("keyEnv"), header: read("header").toLowerCase(), baseUrl: read("baseUrl"),
      ...(read("baseUrlEnv") ? { baseUrlEnv: read("baseUrlEnv") } : {}),
      ...(models.length ? { models } : {}),
      ...(form.has("internal") ? { internal: true } : {}),
    });
  };
  const field = (name: string, label: LocaleKey, value: string, required = false) => (
    <label className="flex flex-col gap-1 text-[12px] font-medium text-ink">
      {t(label)}
      <input name={name} defaultValue={value} required={required} maxLength={2000} autoComplete="off" spellCheck={false} className={cn(FIELD, "font-mono")} />
    </label>
  );
  return (
    <form data-provider-declaration="" onSubmit={submit} className="space-y-2">
      {field("baseUrl", "providerKey.baseUrl", declaration?.baseUrl ?? "", true)}
      {field("keyEnv", "providerKey.keyEnv", declaration?.keyEnv ?? usual?.keyEnv ?? "", true)}
      {field("header", "providerKey.header", declaration?.header ?? "authorization", true)}
      {field("baseUrlEnv", "providerKey.baseUrlEnv", declaration ? declaration.baseUrlEnv ?? "" : usual?.baseUrlEnv ?? "")}
      {field("models", "providerKey.models", declaration?.models?.join(", ") ?? "")}
      <label className="flex min-h-8 items-center gap-2 text-ink touch:min-h-11">
        <input type="checkbox" name="internal" defaultChecked={declaration?.internal === true} />
        {t("providerKey.internal")}
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={BUTTON}>{t("providerKey.saveAddress")}</button>
        {declaration && <button type="button" disabled={busy} onClick={onRemove} className={BUTTON}>{t("providerKey.removeAddress")}</button>}
      </div>
    </form>
  );
}
