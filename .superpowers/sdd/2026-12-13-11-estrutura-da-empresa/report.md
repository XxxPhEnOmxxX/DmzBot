# 2026-12-13-11 — report (rascunho, 26/12)

A mudança **não está concluída**: falta o resto da retirada (ledger) e a F10. Este rascunho vai até a `main` com o PR #609.
"Entrou" quer dizer juntado na `main`; a prova de cada fatia é a que o PR dela declara. **Gate completo, suíte inteira e prova no ambiente funcional não rodaram.** Telas das fatias da retirada não foram vistas num navegador.

## Critério → teste (decisões D1–D9)

Testes existentes na `main`; não foram rodados de novo para este rascunho.

| Decisão | Teste |
| --- | --- |
| D1 pastas pessoais | `server/identity/sidebar-folders.e2e.test.ts`, `src/components/Sidebar.my-folders.dom.test.ts` |
| D2/D3 importar modelo | `server/identity/group-template.e2e.test.ts`, `src/components/ImportDialog.test.ts` |
| D4 coordenador herda o Chefe | `server/unit-chief.test.ts`, `server/identity/coordinator-tools.e2e.test.ts` (um caso de rota por poder), `server/coordinator-prompt.test.ts`, `server/chief-substitutes.test.ts` |
| D5 "também responsável por" | ainda não saiu (R6) |
| D6 `@Grupo` | `server/room-group-mention.test.ts`, `shared/department-mention.test.ts` |
| D7 grupo não copia conectores | `server/unit-defaults.test.ts`, `server/identity/org-defaults.e2e.test.ts` |
| D8 filtros e arquivos | `src/lib/group-filter.test.ts`, `src/components/automations/automations.test.ts` |
| D9 backup de time | `server/identity/org-backup.e2e.test.ts`, `server/team-backup-structure.test.ts` |

## O que muda para quem usa

**Pessoas e contexto**
- Sai "Manage people" do departamento. O bot em grupo diz quem é do grupo (responsável marcado) e quem responde pelos outros que alcança. O cargo vai para o texto do contexto; quem nunca escolheu um nome fica fora; só entra quem tem conta.
- Departamento não tem mais instruções próprias: bot em grupo lê o contexto dos grupos, bot sem grupo lê as instruções General (Ajustes › Grupos › "Sem grupo", só `bots.manage`). Texto já gravado num departamento deixa de ser lido e não tem tela. Um Lead não escreve mais instruções de departamento.
- `@Departamento` não avisa mais as pessoas da lista; `@Grupo` avisa as do grupo.

**Herança (departamento sem grupo perde)**
- Padrões de bot novo, habilidades, memória, computador e pausa de departamento; o substituto é o grupo. Conectores como padrão não têm equivalente. Bot acrescentado depois a uma equipe não entra numa pausa `--team`. Uso já gravado com departamento aparece como "Sem grupo".

**Salas e telas**
- Sai o criador de sala entre departamentos e a sala de departamento (as que existem viram salas comuns, com histórico e membros). A sala do grupo e "Everyone" ficam.
- Automações e "Meu trabalho" filtram só por grupo, com "Sem grupo". Sem nenhum grupo não há filtro. As etiquetas de departamento nas linhas seguem.
- Arquivos da equipe: sai o seletor de departamento; `departments/<nome>` é pasta comum, sem mudar arquivo nem acesso.
- A pasta pessoal ganha "Marcar tudo como lido"; a página do grupo ganha "Ajustes para todos os bots" (aprovação e modelo).

**Coordenador**
- Herda no próprio grupo e nos de baixo: ferramentas de gestão, incidentes, nível delegado, automações. Cria bot só no próprio grupo. Onde o motor não adia ferramentas, fica sem `create_bot`, `manage_room` e `list_team_library` (Q909 = C).
- Onde não há Chefe: fecha conversas abertas entre colegas do ramo, lidera a meta da sala sem responsável, entra em "Todos" com mais de 8 bots, recebe o `@everyone` do mapa (senão o DmzBot de quem escreveu); a rotina do dia passa ao DmzBot do dono do servidor.
- Conduz a sala do grupo e herda as do anterior, só onde ninguém escolheu quem responde. Compartilha como modelo os bots do próprio grupo.
- Entre dois bots comuns, a autoridade pede o mesmo grupo (ou os dois sem grupo), além da regra de departamento.

**Importar, exportar, backup e linha de comando**
- Modelo importado vira grupo para quem tem `org.manage`, com o brief e o coordenador confirmados; sem isso, bots soltos. Atualização de modelo instalado não grava contexto.
- A vaga de um canal aceita bots ou um grupo (`{team}` saiu). O modelo de um grupo leva coordenador e contexto, mostrado antes de publicar, nunca pessoas.
- `team apply` e `team export` usam grupos; o formato não tem hierarquia.
- O backup de time leva grupos para quem tem `org.manage`, sem pessoas; quem restaura vira responsável.

**Textos das ferramentas**
- Falam de quem você cuida, não de Chefe nem de departamento (−35 bytes no bot comum, −271 no Chefe).

## Limites e não conferidos

- Sem prova no ambiente funcional, sem gate completo, sem capturas das telas da retirada.
- Restauração de departamentos pelo backup e exportação por departamento continuam até a R7/R8 (decisão da sessão Chefe).
