# Spec — topo e retirada da barra lateral (2027-01-02-08)

**Situação:** proposta, espera a aprovação do usuário.

Mudança [2027-01-02-08](../../../changes/registro/2027-01-02-08.md). Trilha: remoção. Decisões: Q12 a Q14 do [grilling](../../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md). Impacto visual D4. Depende da 02, da 03 (painel do nó) e da 06 (engrenagem).

Nenhuma pergunta nova ao usuário. Resolvido pelo que ele já decidiu:

- **“Quem só conversa” (Q13)** é quem a leitura do Studio não deixa mudar nada além do próprio bot. Os demais abrem no mapa.
- **O painel de conversas não se fixa ao lado:** fixo, seria a barra de volta (Q12).
- **Skill burgers e páginas fixadas** não estavam no grilling: as primeiras vão ao nó da empresa, as segundas ao fim do painel de conversas. Dito a ele na aprovação.

## Objetivo e experiência

Hoje há uma coluna de ícones de 56 px (`studio/StudioRail.tsx`) e, ao lado, a lista que ela abre (`Sidebar.tsx`, fechada por padrão, `lib/studio/bot-list-open.ts`). As duas saem. Fica um **topo** em todas as telas: nome da empresa (volta ao mapa), busca, Conversas, Caixa de entrada, engrenagem (da 06, só com permissão) e a foto.

**Conversas** abre um painel sobre o conteúdo com a mesma lista de hoje; escolher fecha. No celular ele ocupa a tela.

## Onde fica cada coisa

| Hoje | Lugar novo |
| --- | --- |
| Coluna: mapa | nome da empresa no topo |
| Coluna: abrir a lista, com ponto de espera e não lido | botão Conversas, com o mesmo ponto |
| Coluna e menu da foto: Automações, com ponto "pede você" | nó da empresa (todas) e nó do bot (as dele); linha na Caixa de entrada, que soma no contador; busca |
| Coluna: Apps | nó da empresa; ficha do bot (conexões), como hoje; busca |
| Coluna e menu: Arquivos do time, Publicados | nó da empresa; ficha do bot (biblioteca), como hoje; busca |
| Coluna: chamada em andamento, aviso de armazenamento | ícones no topo |
| Coluna: foto e seu menu (conta, atualização, dispositivos, ajuda, novidades, atalhos, comentários, sobre, comunicados, sair, pontos) | foto no topo, mesmos itens e pontos; sem os atalhos de lugares |
| Menu da foto: Configurações | continua (tudo o que a pessoa já abre); a engrenagem leva às da instalação |
| Busca da lista (bots, conversas, pastas, mensagens) | dentro do painel; a busca do topo abre a paleta (⌘K), que ganha páginas e nós do mapa |
| Caixa de entrada (botão, linha e lista de ativas sem caixa) | botão Caixa de entrada, com contador |
| "+": nova conversa, nova com o bot, novo bot (e com limites), sala, biblioteca de modelos, importar, arquivados | "+" do painel, igual |
| Precisa de você; Pessoas e caixa por pessoa; grupo de todos; bot pessoal em destaque | painel |
| Fixados (área, blocos, círculos), conversas fixadas, arrastar para fixar | painel |
| Recentes, salas internas, conversas entre bots, Bots, Não lidas | seções do painel |
| Pastas pessoais: criar, renomear, mover, apagar, marcar lido | painel, mesmo menu de seção |
| Árvore de grupos (`SidebarGroups`) | painel |
| Árvore de conversas, pastas de conversas do bot | painel |
| Menu de contexto do bot, da sala e da conversa | painel, sem mudança |
| Linha do bot: estados, chamada, pausa, prévia, modelo, função; contadores de seção e fila | painel |
| Arrastar para ordenar; Alt+↑/↓ | painel |
| Arquivados (conversas e bots, com contagem) | painel; rodapé com a contagem |
| Páginas fixadas (web) | fim do painel |
| Skill burgers | nó da empresa; busca |
| Conectar apps (rodapé) | nó da empresa |
| Aviso com desfazer do arquivamento e diálogos que a barra hospeda | mesmos componentes; saem do canto da coluna |
| Alça de largura e modo só ícones | deixam de existir: só ajustavam a coluna |
| Celular: botão do canto e gaveta | botão Conversas no topo; voltar de uma conversa mostra a lista |
| Celular: barra de baixo (ferramentas e busca) | nós, "+" e topo |

**Nós.** As ações do nó da empresa aparecem a quem hoje alcança a página, mesmo sem poder administrar. Cada página continua como é e volta de onde veio.

**Atalhos.** ⌘\ abre e fecha o painel; Esc fecha. ⌘1–9 e ⌘⇧[ ] seguem a ordem do painel, que fica montado e escondido, como hoje. ⌘K, ⌘N, ⌘⇧N, Ctrl+Tab, ⌘F, ⌘L e os demais não mudam.

## Tela inicial

Em ordem: link de conversa ou aviso; o que a aba já mostrava (`lib/studio/place.ts`); no celular, o painel de conversas, para todos; no computador, quem só conversa abre na última conversa deste navegador (`readLastConversation`), senão no bot pessoal; os demais, no mapa.

## Rotas

Não há URL por tela e nenhuma muda: `/`, `/?thread=&bot=`, `/convite`, `/redefinir`, `/desbloquear`, `/confirmar`, `/configurar`, `/pair`, `/desktop-viewer`, `/local-app?id=`, `?desktop-settings`.

## Escopo e design

**Entra:** o topo, o painel, as entradas nos nós e na paleta, a tela inicial, a retirada. **Fora:** conteúdo das páginas, "+" do mapa (04), engrenagem (06). O componente da lista é reaproveitado: muda o contêiner, não as linhas. `--rail-beside` sai; avisos voltam à margem. Sem rota, tabela, evento ou dado novo. `dmzbot.botListOpen` e as chaves de largura e densidade deixam de ser lidas e não são apagadas. Teclado: o painel prende o foco enquanto sobrepõe e o devolve ao botão.

## Segurança e operação

Cada entrada usa a condição de hoje (`config.team`, `useCan`, chave de recurso); o servidor segue recusando. A paleta só acha o que a leitura do Studio trouxe. Volta: reverter os commits.

## Verificação

- **R1** Cada linha da tabela tem lugar antes de a coluna sair. → A1
- **R2** Do topo se chega a conversas, caixa, busca e conta em qualquer tela. → A2
- **R3** A tela inicial segue a ordem acima. → A3, A4
- **R4** Atalhos e contadores continuam. → A5
- **R5** Ninguém ganha entrada que não tinha. → A6

Aceites: **A1** o teste de paridade abre cada item pelo lugar novo. **A2** numa automação, abre a caixa e volta. **A3** no celular, abre na lista, entra e volta a ela. **A4** quem só conversa recarrega sem lugar salvo e vê a última conversa; com `?thread=`, vê aquela. **A5** com o painel fechado, ⌘2 abre o segundo bot da lista, e mensagem nova acende o botão. **A6** membro sem permissão não vê engrenagem nem Arquivos sem time.

Conferência em Marinho e Marfim, larga e estreita, dados fictícios.

## Emendas

`DESIGN.md` §2 e §6 (coluna de 56 px e lista) e §18; charter de Interface e desktop (itens "Sidebar" e "Studio"). Revê a Q3 de 27/12, já reaberta pela Q1. Sem ADR.
