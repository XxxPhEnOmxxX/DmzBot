// Dev-only: a drawing of the two screens of 2026-12-27-97 at /starts-preview.html, seen before any product code: what bots
// started on a channel, and the automation's authorisation to write first. Nothing of the app imports it, no server is
// asked, and the words written here are proposals. ?scene=<one of SCENES> &skin=midnight|daylight
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";

import { LoadFailed } from "./components/LoadFailed";
import { NodeModal } from "./components/studio/open/NodeModal";
import { NodeRow } from "./components/studio/open/NodeRow";
import { TextField } from "./components/TextField";
import { loadLocale, setLocale, t } from "./lib/i18n";
import { applySkinChoice, SKIN_IDS } from "./lib/skins";
import "./styles.css";

export const SCENES = ["canal", "inicios", "inicios-vazio", "inicios-erro", "mandato-desligado", "mandato-ligado", "mandato-aplicativo", "mandato-recusado"] as const;
export type Scene = (typeof SCENES)[number];

const TITLE = "Conversas que os bots começaram";
const EMPTY = "Nenhum bot começou uma conversa neste canal.";
const FORGOTTEN = "Sem registro do resultado";
const nothing = () => {};

/** As the list's rows: who started, by which way, to what kind of person, and what became of it. */
const STARTS: readonly { id: string; bot: string; at: string; way: string; to?: string; fresh?: boolean; state: string; tone?: "danger" }[] = [
  { id: "1", bot: "Zelador", at: "hoje, 14:02", way: "A pedido de Marina Lopes", to: "para uma pessoa de fora", fresh: true, state: "Na fila. Tenta de novo hoje, 14:40" },
  { id: "2", bot: "Zelador", at: "hoje, 11:15", way: "Por automação", to: "para uma pessoa de fora", state: "Saiu em texto livre" },
  { id: "3", bot: "Recepção", at: "ontem, 17:30", way: "Por automação", to: "para uma pessoa de fora", fresh: true, state: "Saiu por modelo aprovado" },
  { id: "4", bot: "Recepção", at: "ontem, 09:00", way: "Por conta própria", to: "para quem usa o bot", state: "Saiu" },
  { id: "5", bot: "Um bot", at: "28 dez, 16:48", way: "A pedido de Carlos Nunes", to: "para uma pessoa de fora", state: "Não saiu: a pessoa pediu para parar", tone: "danger" },
  { id: "6", bot: "Zelador", at: "27 dez, 22:10", way: "Por automação", to: "para uma pessoa de fora", fresh: true, state: "Não saiu: fora do horário permitido", tone: "danger" },
  { id: "7", bot: "Zelador", at: "20 nov, 10:00", way: "Por automação", state: FORGOTTEN },
];

function Starts({ scene }: { scene: Scene }) {
  const body = scene === "inicios-erro" ? <LoadFailed onRetry={nothing} />
    : scene === "inicios-vazio" ? <p className="text-[13px] text-ink-secondary">{EMPTY}</p>
      : <>
        <ul className="-mx-5 divide-y divide-hairline">{STARTS.map((one) => <li key={one.id} className="px-5 py-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="min-w-0 truncate text-[13px] leading-[18px]"><bdi>{one.bot}</bdi></span>
            <span className="text-[12px] leading-4 text-ink-tertiary">{one.at}</span>
          </div>
          <p className="text-[12px] leading-4 text-ink-secondary">{[one.way, one.to, one.fresh ? "nunca tinha escrito" : undefined].filter(Boolean).join(" · ")}</p>
          <p className={`mt-0.5 text-[13px] leading-[18px] ${one.tone === "danger" ? "text-danger" : "text-ink"}`}>{one.state}</p>
        </li>)}</ul>
        <div className="pt-3"><button type="button" className="ui-button ui-button-sm touch:min-h-11">Ver mais</button></div>
      </>;
  return <NodeModal onClose={nothing} steps={[{ title: TITLE, body }]} />;
}

/** The open node of a channel, for whoever manages it: the list opens from a button beside Contacts. */
function Channel() {
  return <section className="w-[320px] self-start overflow-hidden rounded-xl border border-hairline bg-menu shadow-lg max-sm:w-full max-sm:rounded-none max-sm:border-0">
    <p className="px-3 py-2 text-[13px] leading-[18px]">{t("studio.channels.state.on")}</p>
    <ul className="divide-y divide-hairline border-t border-hairline"><NodeRow name="Zelador" note={t("studio.channels.default")} onOpen={nothing} /></ul>
    <div className="flex flex-wrap gap-2 border-t border-hairline p-3">
      <button type="button" className="ui-button ui-button-sm touch:min-h-11">{t("studio.channels.connect")}</button>
      <button type="button" className="ui-button ui-button-sm touch:min-h-11">{t("studio.channels.contacts")}</button>
      <button type="button" className="ui-button ui-button-sm touch:min-h-11">{TITLE}</button>
    </div>
  </section>;
}

const HEADING = "mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary";
const ROW = "flex items-start gap-2 text-[13px] text-ink";

/** The automation's authorisation, the new part at its end. The rest is today's dialog, shortened. */
function Mandate({ scene }: { scene: Scene }) {
  const [on, setOn] = useState(scene !== "mandato-desligado");
  const [kind, setKind] = useState(scene === "mandato-aplicativo" ? "tool" : "event");
  const filled = scene !== "mandato-desligado";
  const [to, setTo] = useState(filled ? "Pacientes com consulta amanhã" : "");
  const [reason, setReason] = useState(filled ? "Marcaram a consulta e pediram o lembrete." : "");
  const [field, setField] = useState(filled ? "telefone" : "");
  const [perDay, setPerDay] = useState(filled ? "20" : "");
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
    <div role="dialog" aria-modal="true" aria-label="Autorização" className="flex max-h-[90vh] w-full max-w-[520px] flex-col overflow-hidden rounded-2xl border border-hairline/60 bg-panel shadow-2xl">
      <div className="flex items-start justify-between gap-3 border-b border-hairline/40 px-5 py-4">
        <div>
          <h2 className="text-[16px] font-semibold text-ink">{t("automations.mandate.title", { name: "Lembrete de consulta" })}</h2>
          <p className="mt-1 text-[12px] text-ink-secondary">{t("automations.mandate.intro")}</p>
        </div>
        <button type="button" aria-label={t("automations.panel.close")} className="rounded-full p-1.5 text-ink-secondary"><X size={16} aria-hidden /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <fieldset className="space-y-2">
          <legend className={HEADING}>{t("automations.mandate.outside")}</legend>
          <label className={ROW}><input type="radio" name="outside" defaultChecked className="mt-0.5" />{t("automations.mandate.refuse")}</label>
          <label className={ROW}><input type="radio" name="outside" className="mt-0.5" />{t("automations.mandate.wait")}</label>
        </fieldset>
        <fieldset data-write-outside className="space-y-2">
          <legend className={HEADING}>Escrever primeiro a pessoas de fora</legend>
          <label className={ROW}>
            <input type="checkbox" checked={on} onChange={(event) => setOn(event.target.checked)} className="mt-0.5" />
            <span>Deixar esta automação escrever primeiro<span className="block text-[12px] text-ink-secondary">Ela escreve sem ninguém olhando, só a quem você descrever aqui e dentro do limite.</span></span>
          </label>
          {on && <div className="flex flex-col gap-3 pt-1">
            <TextField label="A quem ela escreve" value={to} onChange={setTo} autoComplete="off" />
            <TextField label="Por que a pessoa espera a mensagem" value={reason} onChange={setReason} autoComplete="off" />
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-[13px] text-ink">De onde vem o número</legend>
              <label className={ROW}><input type="radio" name="source" checked={kind === "event"} onChange={() => setKind("event")} className="mt-0.5" />De um campo do evento que chega</label>
              <label className={ROW}><input type="radio" name="source" checked={kind === "tool"} onChange={() => setKind("tool")} className="mt-0.5" />De uma consulta a um aplicativo conectado</label>
            </fieldset>
            <TextField label={kind === "event" ? "Nome do campo" : "Nome da ferramenta"} value={kind === "event" ? field : "agenda.consultas_do_dia"} onChange={setField} autoComplete="off" />
            <TextField label="Pessoas novas por dia" help="De 1 a 1.000." value={perDay} onChange={setPerDay} autoComplete="off" />
          </div>}
        </fieldset>
        {scene === "mandato-recusado" && <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-[12px] text-danger">Por enquanto, só um canal de entrada pode escrever primeiro a pessoas de fora: rotinas, webhooks e eventos de aplicativo não guardam o evento em que o número chegou.</p>}
      </div>
      <div className="flex justify-end gap-2 border-t border-hairline/40 px-5 py-3.5">
        <button type="button" className="rounded-xl px-4 py-2 text-[13px] text-ink-secondary">{t("automations.newBox.cancel")}</button>
        <button type="button" className="rounded-xl bg-accent px-4 py-2 text-[13px] font-medium text-accent-ink">{t("automations.mandate.save")}</button>
      </div>
    </div>
  </div>;
}

export function StartsPreview({ scene }: { scene: Scene }) {
  if (scene === "canal") return <Channel />;
  return scene.startsWith("inicios") ? <Starts key={scene} scene={scene} /> : <Mandate key={scene} scene={scene} />;
}

const host = document.getElementById("root");
if (host) {
  const params = new URLSearchParams(location.search);
  applySkinChoice(SKIN_IDS.find((value) => value === params.get("skin")) ?? "midnight");
  void loadLocale("pt-br").then(() => {
    setLocale("pt-br");
    createRoot(host).render(<main className="flex min-h-dvh justify-center bg-app p-4 text-ink max-sm:p-0">
      <StartsPreview scene={SCENES.find((value) => value === params.get("scene")) ?? "inicios"} />
    </main>);
  });
}
