# Grilling — Retirar o modo local (2026-12-14)

**Pedido do usuário:** "Eu quero retirar a possibilidade de modo local desse projeto".

**Mudanças relacionadas:** 2026-12-14-22 (desktop cliente, rodada 1 suspensa), 2026-12-13-05 (restrição “modo local intacto”), 2026-12-14-11 (Tailscale), 2026-12-13-06 (Cloud), ADR 0005.

Rodada 1: o usuário aceitou todas as recomendações e, na Q297, escolheu pausar todas as mudanças em execução. Rodada 2: todas as recomendações, menos a Q306. Rodada 3: todas as recomendações, menos a Q311 e a Q312.

## Fatos levantados

- O produto tem dois modos: o local (servidor sem `DMZ_MODE=server`, inclusive o embutido no desktop) e o servidor da empresa. A ADR 0005 mantém o modo local e a `PairPage` (`docs/architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md:144`).
- Na abertura, a 2026-12-13-05 estava nas tarefas 4 (trilha A) e 15 (trilha C), com a restrição “modo local intacto”, e a 2026-12-14-21 estava no CI do PR.
- Inventários só de leitura (scratch): geral do #7 (~65 a 70 mil linhas de produto e outro tanto de teste só no modo local; 369 dos 400 e2e no modo local), testes e desenvolvimento do #3 (372 arquivos de teste perdem o ramo local; o `pnpm dev` não passa pela origem e pelo cookie do modo servidor) e desktop do #5 (de `electron/` saem 292 de 365 arquivos; a ponte fica com 11 chaves).
- O modo servidor só roda em Linux com a caixa (ADR 0012 §3); no Windows depende do gancho de caixa falsa da Tarefa 11 da 05.

## Decisões

| Q | Decisão |
| --- | --- |
| Q295 | Trilha remoção: grilling, ADR nova que revê a ADR 0005, spec e plano em arquivo, TDD e gate inteiro; sem migração nem dados antigos. |
| Q296 | O desktop vira só cliente do servidor da empresa, sem servidor embutido; a 2026-12-14-22 é replanejada como esse cliente único. |
| Q297 | **Escolha do usuário:** todas as mudanças em execução pausam para o foco na 14-26 (a recomendação era a 05 seguir até o merge). O que a 05 e as demais fazem depois é decidido na rodada 2. |
| Q298 | Desenvolvimento, fixture de verificação, e2e e CI passam a rodar o modo servidor, com pessoas sintéticas e login de teste; o custo volta na rodada 2 se for grande. |
| Q299 | Nenhuma mudança aberta começa durante o grilling; com a Q297, também as do modo servidor esperam. A rodada 2 decide o que some, encolhe ou é absorvido. |
| Q300 | A 05 é retomada já, como está (com o “modo local intacto”), enquanto a 14-26 é planejada; a 14-26 apaga depois os ramos do modo local que a 05 deixar. A pausa da Q297 continua para as demais. |
| Q301 | A 2026-12-14-11 é descartada e absorvida pela 14-26. A 2026-12-13-06 tem os critérios do modo local emendados e executa logo depois da 05, antes da 14-26: a ordem é 05 → 13-06 → 14-26. |
| Q302 | `DMZ_MODE` sai: o servidor é sempre o da empresa; `DMZ_PUBLIC_URL` `https:` e a recusa de `DMZ_LOOPBACK_TRUST` valem sempre; `DMZ_DESKTOP_PARENT` e `DMZ_LOOPBACK_TRUST` recusam a partida. |
| Q303 | O celular sai todo (`companion/`, `server/phones/`, app, Android, telas); fica `packages/phone-protocol`; o celular usa a web `https:` da empresa. |
| Q304 | `deploy/podman/` sai; a 2026-12-11-06 é descartada. |
| Q305 | Saem meetbot, empréstimo e MCP emprestado, VM local, frota, bot-link, backup do workspace e extensão do Chrome; voltar é mudança nova; nenhuma linha do meetbot por ora. |
| Q306 | **Escolha do usuário:** o modo servidor deve suportar todos os provedores normalmente, inclusive logins por assinatura, Grok Build, Qwen, Hermes, ACP personalizado, Bedrock/Vertex e modelo local (a recomendação era manter o código recusado até o broker cobrir). Como, vai à rodada 3 (Q311). |
| Q307 | Sai o CUA do desktop, controle de tela, voz e ditado locais e as rotas `local-computer`; ficam a tela virtual do servidor, os computadores VPS e o controle sobre eles; o plano confere que `server/computer-*` não depende do desktop. |
| Q308 | Os escopos `admin` e `client` saem; a permissão é só pela pessoa; a catraca `admin-scope-ratchet` chega a zero. |
| Q309 | Os departamentos saem na 2026-12-13-11, não na 14-26. |
| Q310 | Seguem depois sem mudar escopo: 13-10, 13-12, 13-13, 13-14, 14-15, 14-16, 14-20, 14-24, 14-25. Encolhem ao replanejar: 14-02, 14-17, 14-18, 14-13, 13-11, 12-06. Sobe de prioridade: 14-23. A 14-21 tem o merge liberado (ADR 0006, com APROVADO do #8). |
| Q311 | **Escolha do usuário:** “o Owner que define o modelo de LLM com possibilidade de modelo de fallback”. O modelo e o modelo reserva de cada provedor são definidos pelo Owner do servidor (a recomendação era a forma técnica: o broker cobrir cada provedor numa mudança nova). Onde a credencial fica e como chega ao provedor vai à Q328. |
| Q312 | **Escolha do usuário:** “o Owner que configura a conta e não precisa definir de que é a conta pois a conta pode ser da DMZBot ou do cliente”. Uma conta por provedor, configurada pelo Owner, serve o servidor; o produto não registra de quem é a conta (a recomendação era cada pessoa conectar a própria assinatura). Risco registrado: os termos de alguns provedores de assinatura restringem o uso compartilhado de uma conta pessoal. |
| Q313 | Um experimento sem código de produto, a partir da branch da trilha C da 05, prova antes da spec: o servidor de desenvolvimento no modo servidor com pessoa sintética, o proxy do Vite logado (Chrome e Electron), a rota de teste `internal-capability`, o job da caixa real no modo servidor e o gancho de caixa falsa no Windows; começa quando uma das duas vagas de teste ficar livre. |
| Q314 | Os 372 arquivos de teste que sobem servidor se autenticam por uma fixture única no modo servidor, com pessoa sintética e token injetados nos quatro pontos de subida; sem “modo de teste” com loopback dono. |
| Q315 | Pessoas de teste gravadas direto no `identity.db`; o fluxo real com e-mail falso só na receita de identidade; nenhuma rota de login de teste no servidor. |
| Q316 | No `pnpm dev`, o proxy do Vite injeta a sessão semeada e os cabeçalhos de proxy reverso; o servidor não relaxa nada; no Windows, o gancho de caixa falsa da 05, só fora de release. |
| Q317 | Período duplo: a fixture com os dois modos, os testes migram em lotes, e uma catraca dos que ainda estão no modo local só diminui. |
| Q318 | Os 41 testes só do modo local saem com o código de cada módulo; o ledger nomeia, para cada invariante de segurança, o teste equivalente do modo servidor. |
| Q319 | O passo Compose/Caddy do CI prova só o que se prova sem sessão (descritor, 401/403, redirecionamento, `/configurar`); a perda do stream autenticado fica registrada; e-mail falso no runner é mudança futura. |
| Q320 | Tempo 1, código, em PRs sequenciais da mesma mudança, cada um com gate: (1) ADR e charters; (2) experimento e fixture nos dois modos; (3) migração dos testes em lotes; (4) servidor; (5) CLI e `deploy/`; (6a) desktop, remoção; (6b) desktop cliente; (7) interface, catálogos e documentação. Tempo 2: limpeza dos dados antigos da máquina do usuário, a pedido, com backup conferido. |
| Q321 | A 2026-12-14-22 é absorvida pela 14-26 (passos 6a e 6b); os smokes do Electron entram no 6b. |
| Q322 | A primeira tela e as telas de erro e de atualização são páginas estáticas em `electron/`, com os tokens do DESIGN.md e Impeccable; o desktop deixa de levar o build React (inverte a recomendação da Q285). |
| Q323 | Idioma, tema e moldura seguem a página do servidor; abrir ao iniciar, diagnóstico, registros e atualizações vão ao menu nativo. |
| Q324 | A ponte fica com 11 chaves (`platform`, `app.version`, `windowControls`, `windowFrame`, `setUnreadCount`, `desktopNotifications`, `applySkin`, `desktopLanguage`, `onOpenAppSettings`, `softwareRendering`, `shellApi`); a regra de duas releases vira “o conjunto só muda com o `shellApi`”; downloads pelo tratamento padrão; catraca de canais IPC. |
| Q325 | `http://localhost` e `http://127.0.0.1` só fora do build empacotado, com teste de que o empacotado recusa. |
| Q326 | Só o instalador do Windows, sem servidor; saem o pacote npm, os pacotes de macOS e Linux e os ramos deles no atualizador. |
| Q327 | A 2026-12-12-09 volta na raia da distribuição logo depois da 05, em paralelo à 13-06, e entrega a VM de teste antes do passo 6; o usuário testa o desktop cliente contra ela. |
| Q328 | A credencial que o Owner configura fica sempre no broker; ele passa a cobrir cada provedor que falta, assinaturas incluídas, na nova 2026-12-14-27, logo depois da 05; até lá, esses provedores seguem recusados no modo servidor (ADR 0012 mantida). |
| Q329 | A 2026-12-13-05 é dividida: ela entrega o que já está feito (trilha A até a Tarefa 4 e trilha C até a 15, com os módulos da caixa sem efeito até a ligação) num PR pela ADR 0006; o resto (tarefas 5 a 10, 16, 17, 20 a 23 e as telas da trilha B) vira a nova 2026-12-14-28, replanejada sem o modo local. Ordem: 05 → 13-06 → 14-26 → 14-28; a 2026-12-14-27 e o inventário dela vêm depois; a 12-09 segue em paralelo. Revê a Q300 e a Q301 só na ordem. |
| Q332 | Sem segundo Code Review: o #8 segue como o único. |
| Q333 | O `compose.yaml` da raiz e o `deploy/local/` saem no passo 5; o `deploy/fly/` só perde a menção ao Cloud; o `deploy/box/` fica. |
| Q334 | As telas de `src/` que importam módulos do desktop que saem (trilho e lugares, empréstimo, organização e backups, instalação de servidores) saem no passo 6a; o passo 7 fica com o resto da interface, os catálogos e a documentação. Revê a Q320 só nisso. |
| Q335 | Aceita a janela sem desktop entre o passo 4 e o 6a, sem release nela; os testes de CI que sobem o servidor embutido saem no passo 4; o 6a vem logo depois do 4, antes do passo 5. |
| Q336 | A 2026-12-12-09 tem prioridade em `deploy/`: o passo 5 vem depois das tarefas de `deploy/` dela, e o 6b espera a Tarefa 6 dela (`shellApi`); os passos 2, 3, 4 e 6a não dependem dela. |
| Q337 | O passo 2 da 14-26 (fixture e desenvolvimento) começa logo depois do merge da 2026-12-13-05, em paralelo com a 2026-12-13-06; a 2026-12-12-09 começa quando o passo 2 terminar. Os demais passos seguem depois da 13-06. Revê a Q327 e a Q329 só nisso. |
| Q338 | Cada verificação na VM da 2026-12-12-09 usa uma release de teste publicada pelo fluxo de rascunho da ADR 0009, sem canal novo; a VM tem domínio real com certificado válido; a 12-09 ganha a tarefa “VM de teste” com o que o usuário providencia. |
| Q339 | O destino de “Baixar o app” é decidido no passo 6b.5, com o mockup da tela. |
| Q340 | O passo 4a.8 (lista de e-mails e `access add`) só entra depois do merge da 2026-12-12-09; se ela atrasar, o 4a.8 passa ao 4b, para a `main` ficar verde. |
| Q351 | O resumo da manhã (dispensar linha, abrir o resumo do dia pela presença) passa a pedir `server.manage` no 4b.4. |
| Q352 | O login do GitHub do servidor passa a pedir `server.manage` no 4b.4; vira `connections.own` quando a 2026-12-13-12 trouxer o login por pessoa. |
| Q353 | A 2026-12-14-30 vira feature (sinal opcional no contrato do bot), com grilling no passo 7. |
| Q354 | O 4b.4 aplica a Q119 e a Q113 às checagens `admin` da Tarefa 7 da 05; a Tarefa 7 sai da 2026-12-14-28. |
| Q355 | O código da chave “age como o dono” sai no 4b.4; o campo gravado é ignorado. |
| Q356 | As trilhas A (servidor) e C (caixa e CI) da 2026-12-14-28 começam depois do merge do 4b, em paralelo com o 6a, o 5 e o 6b; a trilha B (telas) e a documentação esperam o passo 7. Revê a Q329 só nisso. |
| Q357 | Entre a 2026-12-14-28 e a 2026-12-14-27, as instâncias por assinatura ficam recusadas no servidor (falha fechada). |
| Q358 | A 2026-12-14-28 é verificada pelo usuário na VM da 2026-12-12-09, com release de teste (Q338). |
| Q359 | Mudar um app salvo por outra pessoa (`local-apps.ts:55`) pede `bots.manage`, ainda barrado pela conversa de onde o app saiu. |
| Q360 | O cartão de configuração de equipe pede `bots.manage`, e também `bots.trust` quando toca campo de confiança; o cartão de MCP fica em `connectors.manage`. Revê a Q119 só no cartão de equipe. |

## Fora do escopo

- A cobertura do broker para os provedores que ele não cobre: 2026-12-14-27 (Q328).
- Os departamentos: saem na 2026-12-13-11 (Q309).
- A volta de recursos recusados (meetbot, empréstimo, frota, bot-link, extensão do Chrome): mudança nova, se pedida (Q305).
- Mover `packages/phone-protocol` para `shared/` (Q303).
- Fluxo completo com e-mail falso no CI (Q319).
- Leitura, conversão ou migração de dados antigos: não há instalação funcionando.

## Confirmação

2026-12-14, ao resumo do entendimento (ordem, desktop só cliente, o que sai, o que fica recusado até a 14-27, testes e desenvolvimento, entrega em PRs sequenciais): "Confirmo". Depois da confirmação, a Q329 ("Sim gostei da recomendação") mudou só a ordem e a divisão da 05.
