// Dev-only: made-up insides for the nodes that open in place, on /studio-preview.html.
import { useState } from "react";
import type { StudioItem, StudioView } from "../shared/studio";
import { CODES, type OpenPlace } from "./lib/studio/config/open-tree";
import { ItemRow } from "./components/studio/open/ItemRow";
import { NodeModal, type ModalStep } from "./components/studio/open/NodeModal";
import { ReadingCard } from "./components/studio/open/ReadingCard";
import { draftField, type StudioConfig } from "./components/studio/open/studio-config";
import { useItemChanges } from "./components/studio/open/use-item-changes";

const still = () => () => {};
const TEXT = "Prazos do contrato 114: entrega em 12 de janeiro, conferência em duas etapas e aviso ao responsável três dias antes.";

function Items({ view, place, config }: { view: StudioView; place: OpenPlace; config: StudioConfig }) {
  const changes = useItemChanges({ hold: still }), [read, setRead] = useState<StudioItem | null>(null), [edited, setEdited] = useState<StudioItem | null>(null), [asked, setAsked] = useState(false);
  const codes = place.what === "card" ? [] : CODES[place.what], items = view.items.filter(({ holder, family }) => holder === place.bot && codes.includes(family));
  const field = edited && draftField(place.what, edited.name), close = () => { setEdited(null); setAsked(false); };
  const steps: ModalStep[] = edited && field ? [
    { title: edited.name, body: <textarea aria-label={edited.name} className="h-64 w-full rounded-lg border border-hairline bg-inset p-3 text-[14px]" defaultValue={config.drafts.get(place.bot, field)?.text ?? TEXT} onChange={(event) => config.drafts.set(place.bot, field, { text: event.target.value })} />,
      foot: <><button type="button" className="ui-button" onClick={() => setAsked(true)}>Apagar</button><button type="button" className="ui-button ui-button-primary" onClick={() => { config.drafts.clear(place.bot, field); close(); }}>Salvar</button></> },
    ...(asked ? [{ title: `Apagar ${edited.name}?`, body: <p>O arquivo sai deste bot.</p>, foot: <button type="button" className="ui-button ui-button-primary" onClick={close}>Apagar</button> }] : []),
  ] : [];
  return <>
    {items.length ? <ul className="divide-y divide-hairline">{items.map((item) => <ItemRow key={item.id} item={item} from={view.nodes.find(({ id }) => id === item.origin.from)?.name} onOpen={() => setRead(item)} {...changes(item)} />)}</ul> : <p className="p-3 text-[13px] text-ink-secondary">Nada aqui ainda.</p>}
    {read && <ReadingCard key={read.id} title={read.name} onEdit={() => setEdited(read)} onClose={() => setRead((now) => (now === read ? null : now))}>{Array.from({ length: 12 }, (_, at) => <p key={at} className="mb-2">{TEXT}</p>)}</ReadingCard>}
    {edited && <NodeModal steps={steps} onBack={() => setAsked(false)} onClose={close} />}
  </>;
}

function Card({ place, config }: { place: OpenPlace; config: StudioConfig }) {
  const field = draftField("card", "about");
  return <div className="space-y-3 p-3 text-[13px]">
    <label className="block text-ink-secondary">Descrição
      <textarea className="mt-1 h-24 w-full rounded-lg border border-hairline bg-inset p-2 text-ink" defaultValue={config.drafts.get(place.bot, field)?.text ?? "Confere os títulos do dia."} onChange={(event) => config.drafts.set(place.bot, field, { text: event.target.value })} />
    </label>
    {["Como trabalha", "Onde trabalha", "O que pode fazer sozinho", "Voz e avisos", "Quem usa", "De fora para dentro", "O que fez"].map((block) => <section key={block}><h3 className="font-semibold">{block}</h3><p className="mt-1 text-ink-secondary">{TEXT}</p></section>)}
  </div>;
}

export const previewOpen = (view: StudioView, config: StudioConfig) => (place: OpenPlace) => {
  if (place.what === "links") throw new Error("a node that fails");
  return place.what === "card" ? <Card place={place} config={config} /> : <Items view={view} place={place} config={config} />;
};
