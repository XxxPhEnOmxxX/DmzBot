# 2027-01-02-20 — Papéis na empresa

**Situação:** aguarda aprovação do usuário. Não autoriza código.

Decisões: Q107 a Q119 do [grilling](../../../../.superpowers/sdd/2027-01-02-20-papeis-e-uso-pelo-canal/grilling.md).

## Objetivo

A administração decide o que existe, o responsável monta o setor com o que foi liberado e o membro usa. Hoje o perfil Membro nasce podendo criar bots e tokens, e quem é dono de um bot troca a IA dele.

## Escopo

**Fica fora:** o que se liga ao nó da pessoa, autonomia do responsável, só canal, links e pedidos ao responsável (2027-01-02-21); topo e barra (08).

## Papéis

| | Administração | Responsável, no setor dele | Membro |
| --- | --- | --- | --- |
| Motores, contas, chaves, segurança | sim | não | nunca |
| IA de um bot | qualquer uma conectada | entre as liberadas ao setor | não vê o seletor |
| Criar bot | sim | sim | não |
| Instruções, ferramentas liberadas, skills, pastas, pessoas | sim | sim | não |
| Cadastrar MCP | sim | só por endereço remoto (Q84) | não |
| Bot pessoal | padrão da empresa | o próprio, como membro | nome, aparência, jeito de responder, o que ele sabe sobre a pessoa, avisos |
| Apps próprios | diz quais existem | os liberados | os liberados |
| Automações pessoais e salas | sim | sim | sim; agir sozinho só com liberação |
| Tokens | sim | se o perfil der | não |

“Administração” é quem tem a permissão do assunto, não um perfil fixo. “Responsável” é o papel no setor (`respondsForBot`, `server/bot-responsibility.ts`) e vale também nos subsetores.

## Design

### Perfil Membro

- De fábrica: `rooms.create`, `routines.create`, `connections.own`. Saem `bots.create`, `tokens.create` e `mandate.own`.
- Uma migração tira as três do perfil Membro de quem já existe e registra na Auditoria. Perfis criados pela empresa não mudam. O gatilho que dá `mandate.own` a todo perfil novo sai.
- O servidor recusa ao perfil Membro `providers.manage`, `connectors.manage`, `security.manage`, `server.manage`, `agents.network` e `bots.trust`. O resto a administração amplia.
- Bot que um membro já criou continua dele e funcionando; o que muda nele passa a ser o do bot pessoal. Nada é apagado.

### Escolha da IA

Uma porta só, `mayChooseModel`, para todo caminho: padrão do bot, IA reserva, modelo auxiliar, modelo de uma conversa, padrão do setor, criação de bot e as ferramentas `propose_model`, `start_thread`, `create_bot` e `app_settings`.

- `bots.manage`: qualquer IA que a administração conectou.
- Responsável: as liberadas ao setor do bot, em `unit_models`. Desce aos subsetores, que só reduzem. Sem lista, nenhuma: vale o padrão.
- Os demais, no próprio bot inclusive: recusa. O bot segue no padrão.
- Trocar sozinho para a IA reserva quando uma falha não é escolha de ninguém e não muda.
- A web esconde o seletor e mostra só o nome da IA em “Detalhes”.

### Apps próprios

Lista da instalação, `personalApps`, com quem tem `connectors.manage`: apps, MCPs de escopo pessoal e e-mail. Nasce vazia; na atualização, recebe os que alguém já conectou. Fora da lista não se conecta nem se usa; o que estava conectado fica guardado, sem uso, até ser liberado de novo.

### O que o membro vê na web

O servidor manda `workspaceRole: "admin" | "responsible" | "member"`, calculado das permissões e do papel nos setores; serve à tela, nunca à autorização. O membro entra em Conversas, com Caixa de entrada e a conta. O mapa fica a um clique, sem “+”, arrastar nem configuração, e mostra só o que ele já pode ver. Engrenagem e Biblioteca (06 e 04) não aparecem. Web e canal usam o mesmo bot, memória, conversa e permissões.

## Segurança

- Esconder não é permitir: cada recusa é do servidor, com teste na rota e na ferramenta.
- Turno de bot usa a autoridade da pessoa por trás; automação, a do autor.

## Verificação

| Requisito | Aceite |
| --- | --- |
| R1 perfil | A1: banco da versão anterior migra; Membro fica com três permissões; perfil da empresa, igual. A2: dar uma das seis ao Membro é recusado. |
| R2 IA | A3: membro recusado em cada caminho da lista, no próprio bot inclusive. A4: responsável escolhe só a liberada, no setor dele; subsetor não amplia. |
| R3 criar bot | A5: membro recusado na rota e pelo bot pessoal; responsável cria só no setor dele. |
| R4 apps | A6: fora da lista não conecta nem usa; conectado antes da atualização continua. |
| R5 bot existente | A7: bot criado por membro segue respondendo, e ele só muda os campos do bot pessoal. |
| R6 tela | A8: membro entra em Conversas, sem seletor de IA nem botão de montar; capturas nos dois temas e no celular. |

## Emendas

ADR 0010 (perfis de fábrica e o que o Membro nunca tem) e ADR 0021 (`mandate.own` deixa de vir em todo perfil). Charter de identidade e acesso.
