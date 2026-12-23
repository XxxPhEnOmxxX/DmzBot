# Ledger 2026-12-23-19, lista dos canais de entrada

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F8](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [grilling](../2026-12-22-15-canal-de-entrada/grilling.md) · [registro](../../../docs/changes/registro/2026-12-23-19.md)

Estado: na branch de integração do canal, `dev/2026-12-22-15-canal-integracao`. O CI completo roda uma vez, no PR dela.

Executora `exec-canaldoc`, orquestrada pelo CHEFE. Este arquivo foi escrito depois da entrega; por isso não traz o teste que falhou primeiro em cada tarefa.

| Tarefa | Onde |
| --- | --- |
| Seção “Canais de entrada” na página de Automações | `ChannelsSection.tsx`, `TriggersPage.tsx` |
| Painel do canal, com endereço, avisos e ações | `ChannelPanel.tsx`, `ChannelAddress.tsx`, `use-channel-change.ts` |
| Registro do que aconteceu, no Avançado | `ChannelTrail.tsx` |
| Leitura dos canais e textos | `src/state/event-channels.ts`, `src/lib/event-channels.ts` |
