# ADR 0016 — Só o modo servidor: o modo local sai do produto

> **Emendada pelo passo 6 da 2026-12-14-26** (2026-12-18, [decisão](../../changes/decisions.md#sem-desktop-e-celular)): o §2 (desktop só cliente), a ponte de 11 chaves e o cliente `electron/` não seguem: o passo 6 retira o desktop inteiro, sem cliente nativo, e os passos 6a e 6b viram um só. Vale o que a ADR diz sobre o modo servidor. O texto original fica onde é história.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-14 |
| Escopo | plataforma |
| Mudança | 2026-12-14-26; absorve a 2026-12-14-22; relacionadas: 2026-12-13-05, 2026-12-13-06, 2026-12-12-09 e 2026-12-14-27 |
| Emenda | [ADR 0005](0005-identidade-e-acesso-e-cliente-servidor.md) (itens 1.7 e a seção de compatibilidade), [ADR 0010](0010-portao-de-permissoes-por-rota.md) (item 1.5 e a lista de compatibilidade do item 2), [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md) (“o modo local não muda”), [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (§3.2, “o app local continua funcionando”), [ADR 0014](0014-modelo-da-organizacao.md) (“o modo local continua com os departamentos”) e [ADR 0009](0009-release-manual-em-rascunho.md) (o instalador do Windows sem servidor) |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md), Q295 a Q336, confirmado em 2026-12-14; [spec](../../contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) |

## Contexto e problema

O produto tem dois modos. O **modo local** é o servidor sem `DMZ_MODE=server`, em três sabores: o servidor embutido que o desktop sobe, o headless com o dono no loopback e o servidor com lista de e-mails que o `deploy/` instala hoje. O **modo servidor** é a instalação de uma empresa, com identidade, permissões por pessoa, caixa e broker (ADR 0005, 0010, 0011 e 0012). As ADRs anteriores protegeram o modo local (“o modo local não muda”) e deixaram a remoção para depois.

Fatos levantados pelos inventários da mudança (só leitura, base `ddccac950e` e `4182b9e071`):

- O modo local tem cerca de 65 a 70 mil linhas de produto e outro tanto de teste, 90 a 95 mil de cada com o Cloud e o Tailscale, e cerca de 2.400 das 13.780 chaves de `en.json`.
- Do `electron/` (365 arquivos de produto, cerca de 48,6 mil linhas), um cliente só precisa de 63 arquivos e cerca de 5,1 mil linhas. Dos 227 canais de IPC, sobram cerca de 15.
- 387 arquivos de teste sobem um servidor real, e só 9 no modo servidor; 372 perdem o ramo local, e 41 só testam o modo local.
- O modo servidor só abre em Linux com a caixa (ADR 0012 §3). No Windows, onde os agentes desenvolvem, ele depende do gancho de build de teste da 05 (Tarefa 11).
- Nenhuma instalação funciona hoje: não há dado antigo a ler, converter ou migrar.

Manter os dois modos dobra cada mudança (todo plano carrega “modo local intacto”), mantém superfícies que o modo servidor recusa (loopback dono, escopos `admin` e `client`, pareamento) e deixa o desktop acoplado a um servidor que a empresa não usa.

## Decisão

### 1. Um modo só

1. O servidor é sempre o da empresa. `DMZ_MODE` sai. O que hoje vale só com `DMZ_MODE=server` passa a valer sempre: `DMZ_PUBLIC_URL` em `https:`, a caixa e o broker obrigatórios, a identidade do `identity.db`. `DMZ_DESKTOP_PARENT` e `DMZ_LOOPBACK_TRUST` recusam a partida (Q302).
2. Saem o loopback confiável, a confiança `service`, o atalho do CLI do dono, os escopos `admin` e `client` e `ownerOrAdmin`. A permissão vem só da pessoa (`may` pelo `principal`), e a catraca `admin-scope-ratchet` chega a zero (Q308).
3. Saem com o modo local: o pareamento e as sessões locais, a lista de e-mails, o servidor embutido e o lease da pasta de dados, os lugares e a movimentação, o celular inteiro (`companion/`, `server/phones/`, app, Android, telas; fica `packages/phone-protocol`), o empréstimo de computador e o MCP emprestado, o CUA do desktop, a voz e o ditado locais, a VM local, a frota, o bot-link, o backup do workspace, a extensão do Chrome, o meetbot e `deploy/podman/` (Q303, Q304, Q305, Q307). Voltar qualquer um é mudança nova.
4. Fica o código dos drivers que o broker ainda não cobre, recusado pela declaração de credencial da 05. A credencial de um provedor fica sempre no broker, nunca no processo do bot; a 2026-12-14-27 leva o broker aos provedores que faltam, com conta, modelo e modelo reserva configurados pelo Owner (Q306, Q311, Q312, Q328).
5. Os departamentos saem com a 2026-12-13-11, não aqui (Q309).

### 2. Desktop só cliente

1. O desktop não sobe servidor. Ele é um cliente do servidor da empresa: só `https:`, uma partição de sessão por servidor salvo, o `shellApi` do descritor (ADR 0005 §1.8). Só no build não empacotado aceita `http://localhost` e `http://127.0.0.1` (Q296, Q325).
2. A primeira tela e as telas de servidor indisponível, de baixar o app e de atualizar são páginas estáticas em `electron/`, com os tokens do DESIGN.md. O desktop deixa de levar o build React (Q322).
3. A ponte entregue à página tem 11 chaves: `platform`, `app.version`, `windowControls`, `windowFrame`, `setUnreadCount`, `desktopNotifications`, `applySkin`, `desktopLanguage`, `onOpenAppSettings`, `softwareRendering` e `shellApi`. A regra de duas releases do `bridge-contract.json` é trocada por “o conjunto só muda junto com o `shellApi`”, e uma catraca falha com qualquer canal de IPC fora da lista fixa (Q324).
4. Abrir ao iniciar, diagnóstico, registros e atualizações vão ao menu nativo; idioma, tema e moldura seguem a página (Q323).
5. Só o instalador do Windows é publicado, sem servidor, motor de navegador, `cloudflared`, CUA nem Speech. Saem o pacote npm e os pacotes de macOS e Linux (Q326).

### 3. Desenvolvimento e verificação

1. Testes, fixture de verificação, desenvolvimento e CI rodam o modo servidor (Q298).
2. A fixture é única: pessoas sintéticas gravadas direto no `identity.db`, token e sessão injetados nos pontos que sobem o servidor. Não há rota de login de teste nem “modo de teste” com loopback dono (Q314, Q315).
3. No `pnpm dev`, o proxy do Vite injeta a sessão semeada e os cabeçalhos de proxy reverso. O servidor não relaxa nenhuma regra. A caixa só passa a ser exigida na 2026-12-14-28 (Q329); a partir dela, no Windows, a caixa e o broker falsos vêm do gancho de build de teste da ADR 0012 §3.4, recusado em release (Q316).
4. A migração dos testes passa por um período com os dois modos e uma catraca que só diminui (Q317). Cada invariante de segurança coberta por um teste que sai tem um equivalente nomeado no modo servidor (Q318).
5. O ambiente funcional para o usuário verificar passa a ser a VM da 2026-12-12-09 (Q327).

### 4. Ordem e execução

1. Ordem da raia do servidor: 2026-12-13-05, reduzida ao que já foi feito (Q329) → 2026-12-13-06 (critérios do modo local emendados) → 2026-12-14-26 → 2026-12-14-28 (o resto da 05, sem o modo local; as trilhas de servidor e de caixa começam depois do passo 4b da 14-26, Q356) → 2026-12-14-27. A 2026-12-12-09 anda em paralelo (Q300, Q301, Q327, Q329).
2. A 2026-12-14-11 e a 2026-12-11-06 são descartadas; a 2026-12-14-22 é absorvida (Q301, Q304, Q321).
3. Remoção em dois tempos (AGENTS.md): primeiro o código, em PRs sequenciais da mesma mudança, cada um com gate inteiro, na ordem 1 (ADR e charters), 2 (fixture), 3 (testes), 4a e 4b (servidor), 6a (desktop sem servidor), 5 (CLI e `deploy/`), 6b (desktop cliente) e 7 (interface e documentação) (Q320, Q334, Q335, Q336); depois, a pedido, a limpeza dos dados antigos da máquina do usuário, com alvo nomeado e backup conferido. Nenhum código de leitura ou migração de dado antigo (Q320).

## Consequências

**Positivas**
- Cada mudança seguinte perde o ramo “modo local intacto”; o `index.ts`, o portão e as catracas encolhem.
- Some a superfície que o modo servidor só recusava: loopback dono, `service`, escopos de compatibilidade, pareamento, celular e empréstimo.
- O desktop vira um cliente pequeno, com fronteira de confiança clara (ponte de 11 chaves e lista fixa de canais).

**Negativas e riscos**
- Desenvolver no Windows passa a depender do gancho de caixa falsa quando a 2026-12-14-28 exigir a caixa; o experimento da Q313 provou o modo servidor no Windows sem caixa, no Chrome e no Electron.
- Converter cerca de 372 arquivos de teste é o maior custo; o período duplo com catraca o divide em lotes.
- Recursos que só existiam no modo local deixam de existir até mudança nova (celular nativo, empréstimo, CUA no desktop, meetbot).
- Provedores por assinatura e os demais sem broker ficam indisponíveis até a 2026-12-14-27.
- A verificação pelo usuário depende da VM da 12-09.

## Alternativas consideradas

- **Manter os dois modos e remover aos poucos:** é o que as ADRs anteriores faziam; dobra cada mudança e mantém superfícies recusadas.
- **Desktop com servidor embutido em modo servidor (uma empresa no computador):** mantém o maior bloco de código e o lease da pasta de dados, sem uso numa instalação por VM.
- **Sem desktop, só navegador (adotada pelo passo 6):** perde notificações nativas, bandeja e janela própria (Q296).
- **Modo de teste com loopback dono:** barato, mas mantém o ramo local de autenticação no código (Q314).
- **Credencial do provedor no processo do bot para os que o broker não cobre:** reverte a ADR 0012 e expõe a chave a um bot induzido por conteúdo malicioso (Q328).
