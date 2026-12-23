// Dev-only: the board of an entry channel on a fixture's real routes, for scripts that mount it with preview-fixture.ts.
// ?channel=<id>, or none for a new one · skin=midnight|daylight · lang=pt-br · read=1 · test=1 · file=1 · panel=1 (&advanced=1) · editor=1 for the whole editor · tested=<JSON of a tested event> · problems=<JSON>
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import type { ChannelCatalog } from "../../shared/event-channel";
import type { ChannelDetail, ChannelTestedEvent } from "../../shared/event-channel-view";
import { FlowEditor } from "../../src/components/event-channels/FlowEditor";
import { FlowCanvas } from "../../src/components/event-channels/FlowCanvas";
import { ChannelPanel } from "../../src/components/event-channels/ChannelPanel";
import { ChannelExport } from "../../src/components/event-channels/ChannelExport";
import { ChannelImport } from "../../src/components/event-channels/ChannelImport";
import { DraftNotice } from "../../src/components/event-channels/DraftNotice";
import { FlowTest } from "../../src/components/event-channels/FlowTest";
import { NextSteps } from "../../src/components/event-channels/NextSteps";
import { stepName } from "../../src/lib/flow-words";
import { loadLocale } from "../../src/lib/i18n";
import { setTeamPeople } from "../../src/state/team-people";
import { applySkinChoice, type SkinId } from "../../src/lib/skins";
import { useFlowDraft } from "../../src/state/flow-draft";
import { api } from "../../src/state/store";
import "../../src/styles.css";

const params = new URLSearchParams(location.search), channel = params.get("channel"), given = (name: string) => JSON.parse(params.get(name) ?? "null");
const tested = given("tested"), problems = given("problems");

function Board({ catalog, saved, onReload }: { catalog: ChannelCatalog; saved: ChannelDetail | null; onReload: () => void }) {
  const draft = useFlowDraft("p_preview", channel, saved), [selected, setSelected] = useState<string | null>(params.get("step")), [outcome, setOutcome] = useState(""), [tried, setTried] = useState<ChannelTestedEvent | null>(null);
  const node = draft.content.flow.nodes.find(({ id }) => id === selected), onEdit = params.has("read") ? undefined : draft.edit;
  return (
    <div className="flex h-dvh w-full bg-app text-ink">
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-hairline px-4 py-2 text-[13px]">
          <span className="flex-1 truncate" data-preview-state="">{draft.content.flow.name} · {draft.changes} · {outcome}</span>
          <button type="button" className="ui-button ui-button-sm" onClick={draft.undo}>Undo</button>
          <button type="button" className="ui-button ui-button-sm" onClick={() => void draft.save().then(({ is }) => setOutcome(is))}>Save</button>
        </header>
        <div className="px-4 py-2 empty:hidden"><DraftNotice draft={draft} /></div>
        <div className="min-h-0 flex-1"><FlowCanvas catalog={catalog} content={draft.content} problems={problems ?? draft.problems} selected={selected} onSelect={setSelected} onEdit={onEdit} tested={tested ?? tried} person="p_preview" channel={channel ?? "new"} /></div>
      </main>
      {params.has("test") && <aside data-preview-test="" className="w-[min(360px,100vw)] shrink-0 overflow-y-auto border-s border-hairline bg-panel p-4"><FlowTest catalog={catalog} draft={draft} onTested={setTried} onOpen={setSelected} /></aside>}
      {params.has("panel") && saved && <div data-preview-panel="" className="h-full shrink-0">
        <ChannelPanel channel={saved.channel} advanced={params.has("advanced")} mayExport botName={(id) => id} onChanged={onReload} onClose={() => {}} onFlow={() => {}} />
      </div>}
      {params.has("file") && <aside data-preview-file="" className="w-[320px] shrink-0 space-y-4 border-s border-hairline bg-panel p-4">
        {saved && <ChannelExport channel={saved.channel} onChanged={onReload} />}
        {saved && <ChannelImport channel={saved.channel} botName={(id) => id} onImported={({ id }) => setOutcome(`updated ${id}`)} />}
        <ChannelImport botName={(id) => id} onImported={({ id }) => setOutcome(`made ${id}`)} />
      </aside>}
      {node && <aside className="w-[320px] shrink-0 space-y-4 border-s border-hairline bg-panel p-4">
        <h2 className="text-[17px] font-semibold">{stepName(catalog, draft.content.flow, node)}</h2>
        <NextSteps catalog={catalog} content={draft.content} node={node} onEdit={onEdit} onOpen={setSelected} />
      </aside>}
    </div>
  );
}

function Preview() {
  const [read, setRead] = useState<{ catalog: ChannelCatalog; saved: ChannelDetail | null } | null>(null);
  const load = () => void Promise.all([api<ChannelCatalog>("/api/event-channels/catalog"), channel ? api<ChannelDetail>(`/api/event-channels/${channel}`) : null]).then(([catalog, saved]) => setRead({ catalog, saved }));
  useEffect(load, []);
  return read && <Board {...read} onReload={load} />;
}

applySkinChoice((params.get("skin") ?? "midnight") as SkinId);
await loadLocale(params.get("lang") ?? "en");
if (params.has("editor")) setTeamPeople({ people: [], me: { key: "p_preview", name: "Preview", you: true } } as never);
createRoot(document.getElementById("root")!).render(params.has("editor")
  ? <div className="flex h-dvh w-full bg-app text-ink"><FlowEditor channel={channel} bots={given("bots") ?? []} teams={given("teams") ?? []} onClose={() => {}} onSaved={() => {}} /></div>
  : <Preview />);
