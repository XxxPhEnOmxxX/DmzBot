# Spec — uma interface só (2027-01-02-02)

**Situação:** aprovada pelo usuário em 2027-01-02.

Mudança [2027-01-02-02](../../../changes/registro/2027-01-02-02.md). Trilha: remoção. Decisões: Q17 e Q23 do [grilling](../../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md). Impacto visual D3.

## Só o usuário decide

Respondido em 2027-01-02: vale a recomendação de cada linha. **Citação** (2027-01-02): “Q87 isso deve ser configurável”, “Q88 como os membros fariam isso ?” e “restante todas recomendações”.

| Pergunta | Recomendação | Até a resposta |
| --- | --- | --- |
| Três opções de aparência só mudam a barra antiga: fixados em círculos, fixados universais e ferramentas em ícones. Saem junto com o modo? Fixar bot continua. | Sim; a barra sai na 08 e o desenho do simples já mostra os fixados em blocos. | As três continuam nas configurações, em "Detalhes", e valendo. |

## Objetivo e experiência

Hoje a preferência `dmz-advanced-mode` (`src/lib/interface-mode.ts`) desenha duas interfaces. O simples é o padrão em instalação nova; navegador com uso anterior nasce no avançado. A busca acha 85 arquivos de produto em `src/` que a consultam, 11 páginas de prévia e 161 arquivos de teste que a citam (192 contando os que passam `advanced` por propriedade). O grilling estimava 80 e 150.

Passa a existir uma interface, com a aparência do simples. Nada do avançado some: o que era função aparece sempre; o que era técnico fica num bloco "Detalhes", recolhido; o limite é a permissão que o servidor já exige.

## Escopo

**Entra:** todas as telas abaixo, a chave no rodapé das Configurações, o ajuste `appearance.advanced` que o bot consulta e muda, os avisos `SimpleModePrompt` e `NewLookNotice`, os textos do servidor que mandam ligar o modo avançado, prévias, `DESIGN.md`, charter e `apps/docs`.

**Fica fora:** painel único, visões e nós (03); "+" e Biblioteca (04); engrenagem (06); retirada da barra (08). Nenhum dado é apagado.

## Design

### O que cada grupo passa a mostrar

| Grupo | Sempre | Em "Detalhes" | Por permissão |
| --- | --- | --- | --- |
| Conversa, sala e composer | balões, cabeçalho e composer do simples; responder e copiar no menu da mensagem; painel da sala; metas da conversa; onde o bot trabalha, no menu do composer | nome e comando da ferramenta; modelo e tokens do subagente; filtros de atividade, inspetor e uso, no menu "⋯" | configurar IA nova no seletor (`providers.manage`) |
| Seletor de modelo | o menu simples, com a "visão completa" que já existe | — | idem |
| Painel do computador | título do simples; abas computador, navegador, dados, arquivos e rotinas; atalho das configurações do bot | ligar, parar e configurar servidor próprio | `canManageCloud`, como hoje |
| Painéis e ficha do bot | todas as linhas dos dois modos, inclusive logins salvos e sugestões "experimente pedir" | prompt completo, cache quente, uso, ferramentas isoladas, tamanho das capacidades, modelo de memória, aprender sobre mim, extras da essência e da voz | as de `use-asker.ts` (quem edita, configura, administra) |
| Studio | todos os tipos de nó e as quatro visões; recursos continuam recolhidos até abrir o bot | contagens e trilha do canal de evento | a leitura `GET /api/studio` já filtra |
| Configurações | idioma, envio, fila e avisos em "Este app" (a página "Geral" se junta a ela; o alvo antigo redireciona) | entradas hoje `advanced: true` de `settings-index.ts`, largura, fonte, indicador de uso | cada linha pela permissão de `server/config-permissions.ts`; páginas Bots (todos), Computadores (`bots.trust`) e Dados (`server.manage`) como no avançado de hoje |
| Automações, skills, cofre, MCP, servidores compatíveis, caixa de entrada | desenho do simples; caixa estreita | limite de execução, anexos, local de execução e resultados da automação; cabeçalhos HTTP e OAuth; nome técnico da skill; cofres | como hoje |
| Barra lateral | linhas e blocos do simples; recentes; "Nova conversa", "Nova conversa com o bot" e arquivados no "+"; um menu de bot com a união dos dois (conversas, principal, pastas, marcar lida, dono, apagar) ; menu completo da conversa (link, regenerar título, mover, adiar, permissões); páginas fixadas | — | como hoje |
| Boas-vindas e tour | os passos do simples (`SIMPLE_TOUR_STEPS`) | — | — |

**Canais (2027-01-01-20):** os canais passam a aparecer no mapa para todos que a leitura permite; "Conectar", "Contatos", "Renomear" e "Remover canal" ficam com quem administra o canal. O "Conectar" em Configurar > Canais e no aviso continua.

**"Detalhes":** um componente só, recolhido, sem guardar estado. Busca, link e aviso que apontam para dentro dele o abrem. Substitui `AdvancedSection` e a etiqueta "Ajuste avançado". Não existe "Detalhes" vazio.

**Árvore de conversas na barra:** continua opção (`appearance.showThreads`). Ligada, desenha a árvore com pastas; desligada, as conversas sob a linha do bot, como no simples. Quem estava no avançado sem ter escolhido a tem ligada: o boot grava `"1"` na escolha quando `dmz-advanced-mode` vale `"1"` e não há escolha.

### Preferência já salva

`dmz-advanced-mode`, `dmz-new-look`, `dmz-advanced-back` e `dmz-simple-mode-prompt` ficam no navegador e deixam de ser lidas, salvo a leitura única acima. Nada é apagado nem zerado; o bloco que zerava preferências no modo único (`ADVANCED_ONLY_PREFS`) sai sem rodar. Quem trocou do avançado para o simples volta a ver largura, fonte e páginas fixadas que tinha escolhido.

### Contratos

Saem `appearance.advanced` de `WINDOW_PREFS` e do registro de ajustes, `advanced`/`simplePath` de `shared/settings-places.ts` e `mode` de `PlaceContext` (`packages/phone-protocol/src/place-view.ts`). Aba aberta antiga que ainda relate o ajuste é ignorada. Nenhuma rota, tabela ou evento muda.

## Segurança e operação

O modo nunca foi permissão: qualquer pessoa ligava o avançado. Mostrar o conteúdo a todos não amplia leitura nem escrita. Toda escrita segue conferida no servidor (`route-permissions.ts`, `config-permissions.ts`). Linha que a pessoa não pode mudar não aparece, ou aparece só para leitura, como hoje. Volta: reverter os commits; as preferências continuam no navegador.

## Verificação

- **R1** Nenhum arquivo de produto consulta modo. → A1
- **R2** Toda função de um dos modos se alcança na interface única. → A2, A3, A4
- **R3** O técnico nasce recolhido e a busca o abre. → A5
- **R4** Escrita sem permissão é recusada no servidor e não é oferecida. → A6
- **R5** Nenhuma preferência se perde. → A7
- **R6** O bot não fala mais em modo. → A8
- **R7** Cada entrega na `main` deixa cada grupo inteiro. → A9

Aceites:

- **A1** Com o código final, o teste de guarda não acha `useAdvancedMode` nem `interface-mode`.
- **A2** Numa conversa com uso de ferramenta, a pessoa lê o rótulo humano e, ao abrir "Detalhes", o comando.
- **A3** No menu de um bot com conversas, cada item dos dois menus antigos existe.
- **A4** Membro sem permissão vê no mapa canais e recursos que a leitura traz, e nenhum botão de administrar.
- **A5** Buscar "modelo reserva" nas Configurações abre a página com "Detalhes" aberto.
- **A6** Membro não vê limites do servidor; a chamada direta recebe 403.
- **A7** Navegador no avançado, sem escolha de árvore, atualiza: a árvore continua; largura e fonte iguais.
- **A8** O bot, perguntado onde mudar um ajuste, não cita modo.
- **A9** Depois de cada entrega, as telas do grupo são iguais com a chave antiga ligada ou desligada.

Conferência: Marinho e Marfim, larga e estreita, com dados fictícios; `pnpm i18n:check`.

## Emendas

`DESIGN.md`: a seção 13 vira "Detalhes e permissão"; saem as menções a Simple e Advanced nas seções 2, 5, 6, 8, 16 e 17; a seção 18 perde "Simple shows fewer kinds of node". Charter de Interface e desktop: Studio e barra sem modos. Sem ADR.
