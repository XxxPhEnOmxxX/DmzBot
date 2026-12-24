# Relatório 2026-12-16-03, catálogo de capacidades

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-16-03.md) · [medida de qualidade](../../../docs/changes/decisions/2026-12-23-qualidade-dos-perfis.md)

## O que a pessoa ganha

- Uma lista do que o bot faz, com chave, uso de 30 dias e o que se perde ao desligar. Desligar tira junto as ferramentas, o texto que as ensina e as skills que dependem delas.
- Um perfil pronto, Atendimento, que se aplica a um bot ou a vários de uma vez, se ajusta e se desfaz.
- A conversa aberta guarda a sua lista; a mudança vale em conversa nova.

## Bytes do primeiro pedido, no Claude

| Perfil | Tudo ligado → com o perfil |
| --- | --- |
| Atendimento, com `files` e `subagents` desligados | 73.111 → 45.015 (−38,4%) |
| Analista, não oferecido | 73.112 → 64.357 (−12,0%) |
| Chefe, não oferecido | 78.501 → 71.649 (−8,7%) |

Com nada desligado, o prompt e a lista de ferramentas são os de antes, byte a byte. O aviso do que está desligado custa 304 bytes no Atendimento.

## Qualidade, com modelo real

US$ 16,09 em Claude Sonnet 5.5, com dados sintéticos. O Atendimento cumpriu o critério da spec; Analista e Chefe, não, e por isso não aparecem na tela. Os números e as ressalvas estão na medida.

## Verificação da entrega

- **Na tela, com motor falso e servidor isolado:** a busca das Configurações acha a seção; ela oferece só o Atendimento. Pelo teclado, o perfil foi aplicado a um bot e desfeito, com o foco de volta em “Escolher bots”. O ajuste diz o que se perde sem Terminal e arquivos e sem Subagentes. Visto em inglês, no tema escuro, em 1280 px; tema claro e 390 px não foram repetidos nesta entrega.
- **Testes da entrega:** 53 arquivos, 681 testes, entre os que citam os perfis, as guardas da tela, os seis do motor adiantado e a referência de qualidade. Typecheck e lint sem erro.
- **Bateria completa:** fica com o CI do PR #303.

## Fora desta entrega

- As pendências nomeadas do registro: `perfil-com-mcp`, `analista-painel`, `chefe-cadeia` e `skills-em-motor-sem-pasta`.
- Criar perfis além dos três (Q532) e perfil por equipe ou departamento, na segunda fase.
- O consumo real no ambiente funcional (Q388) não foi medido.
