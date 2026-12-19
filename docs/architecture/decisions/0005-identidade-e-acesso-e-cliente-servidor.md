# ADR 0005 — Contexto Identidade e acesso e arquitetura cliente-servidor por empresa

> **Emendada pelo passo 6 da 2026-12-14-26** (2026-12-18, [decisão](../../changes/decisions.md#sem-desktop-e-celular)): não há cliente desktop nem Electron; o produto é o servidor com a interface web. Valem como história o item 1.7, o acoplamento do desktop ao servidor local e o app desktop Electron do contexto. O texto original fica onde é história.

> **Emendada pela [ADR 0016](0016-somente-modo-servidor.md)** (2026-12-14, mudança 2026-12-14-26): o item 1.7 (cliente desktop) e a seção “Migração e verificação”, em “Compatibilidade”. O texto original fica onde é história: as demais menções ao modo local, ao servidor embutido e à confiança `service` descrevem o que valia antes dessa ADR.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-12 |
| Escopo | plataforma |
| Mudanças | 2026-12-12-07, 2026-12-12-08 e 2026-12-12-09; relacionada: 2026-12-12-06 |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md), decisões Q1 a Q65 |

## Contexto e problema

O DmzBot passa a ser oferecido a empresas (B2B), para colocar um motor de agentes no negócio de cada uma. Cada empresa tem a própria instalação, acessada pela web e por um app desktop Electron (o app desktop saiu no passo 6 da 2026-12-14-26). A base adotada foi feita para um dono por instalação, e isso esbarra no uso por equipes. Fatos, levantados no código em 2026-12-12:

- **Dono único, identidade espalhada.** O servidor confia no loopback como dono ou como serviço (`server/request-auth.ts`). Sessões pareadas guardam só o sha256 do token num arquivo JSON (`server/sessions.ts`). O login é por código de e-mail via SMTP (`server/sign-in-*.ts`), e admins e membros ficam em `config.json`. Não há senha, perfis nem permissões por rota: `requiredScope()` só distingue `admin` de `client`. O código está dividido entre Servidor e conversas (sessões, autenticação, pareamento e auditoria), Integrações e serviços auxiliares (`server/sign-*`) e Distribuição e operação (`server/cli-*`, `server/workspace-*`).
- **Multipessoa preso ao Cloud.** O isolamento por pessoa (salas, compartilhamento de conversas, níveis de acesso a bots) só liga com `CLOUD_TEAM` (`server/index.ts:695`), que vem do Cloud hospedado retirado na 2026-12-10-07.
- **Risco aberto.** O shell de um bot é chamador de loopback `service` e alcança `SERVICE_ALLOW`, que permite ler mensagens de qualquer thread e postar pela rota `guarded` (`server/request-auth.ts:53-57`).
- **Servidor em contêiner pronto em parte.** O estágio `server` do `Dockerfile` e o par `caddy` + `dmz` ligados por socket unix (`deploy/docker-compose.yml`) existem. A imagem é a do projeto de origem, o instalador assume uma instalação por host e o `--no-sandbox` desliga o sandbox dos bots.
- **Desktop acoplado ao servidor local.** O Electron sempre sobe um servidor filho. Ele já abre servidores remotos com `loadURL(remote.origin)`, mas entrega a páginas remotas APIs locais como `lendComputer` e `appUpdate` (`electron/preload.cjs:118`) e aceita `http:` (`electron/environments.cjs:44`).

O `AGENTS.md` exige ADR e contexto novo antes de código de feature fora dos contextos do roadmap, e ADR para decisões transversais.

## Decisão

### 1. Topologia: uma instalação por empresa

1. Cada empresa cliente tem **uma instalação**, e o servidor **não é multiempresa**. Nenhum banco guarda dados de duas empresas.
2. A instalação é formada por duas imagens: a imagem do servidor (`dmz`) e a imagem própria do Caddy (`caddy`, com o WAF Coraza e o rate limit) ligadas por socket unix, com limites de memória, CPU e pids e o volume `data`.
3. **Uma VM por empresa**, com o próprio Caddy. Cada host tem uma instalação só, e o instalador pode assumir isso (alterado em 2026-12-13, conforme a [decisão](../../changes/decisions.md) “Mudança 2026-12-12-10 descartada”).
4. A instalação é pública em HTTPS, com certificado Let's Encrypt. A lista de IPs permitidos é parâmetro opcional do provisionamento, aplicada no Caddy, e não existe na aplicação.
5. As imagens são construídas pelo CI, assinadas e publicadas no GHCR privado do repositório, e a VM as fixa por digest.
6. **Cliente web:** o próprio contêiner serve o build React, na mesma origem da API.
7. **Cliente desktop:** um build genérico em **modo cliente**. Ele não sobe o servidor embutido. Emenda de 2026-12-14 ([ADR 0016](0016-somente-modo-servidor.md), §2.1): o código do servidor embutido sai do produto pela 2026-12-14-26, e o desktop é só cliente. A primeira tela pede o endereço da empresa, e o app guarda vários servidores com sessões separadas. Ele só aceita `https:`, com a exceção de `http://localhost` e `http://127.0.0.1` num build não empacotado (ADR 0016, §2.1). Páginas remotas recebem um conjunto mínimo de APIs da shell, e o processo principal recusa as capacidades locais.
8. **Contrato de versão.** O descritor `/.well-known/dmzbot/environment` publica `shellApi`, com a versão mínima e a versão mínima de segurança da shell. A shell aceita servidores mais antigos dentro de uma janela definida na spec da 09.

### 2. Contexto novo: Identidade e acesso

**Propósito:** responder quem está fazendo a requisição, como provou isso e o que pode fazer.

**Possui:**
- pessoas e contas;
- fatores de autenticação (senha e código por e-mail);
- convites e recuperação;
- sessões, dispositivos e tokens de script;
- o catálogo de permissões, os perfis e a atribuição de perfil;
- o portão de autorização das rotas;
- a política de MFA e a de rede dos agentes;
- a configuração de SMTP do login;
- a auditoria de identidade e acesso.

**Fronteira:**
- **Fica em Servidor e conversas:** o acesso a cada recurso (visibilidade de bot, compartilhamento de conversa, pedidos de acesso). Esse contexto consulta Identidade e acesso para saber quem é a pessoa e o que o perfil dela permite.
- **Fica em Interface e desktop:** as telas, numa pasta própria (`src/identity/`), que consomem os contratos de `shared/identity/`.
- **Fica em Distribuição e operação:** o provisionamento, as imagens e o `deploy/`.
- **Fica em Provedores e ferramentas:** o sandbox dos bots (`server/bot-box/`). Identidade e acesso define a regra da rede dos agentes; o egress-gate do sandbox a aplica.

**Unidades transferidas.** Um arquivo listado no charter novo vence o prefixo de outra área.

| Unidade | Área de origem |
| --- | --- |
| `server/identity/` e `shared/identity/` | novas |
| `server/sessions.ts`, `server/session-ends.ts`, `server/request-auth.ts`, `server/account-signin.ts`, `server/person-key.ts`, `server/admin-activity.ts`, `server/admin-audit-plan.ts`, `server/pairing-base.ts`, `server/pairing-request.ts` e os testes deles | Servidor e conversas |
| `shared/pairing-code.ts`, `shared/pairing-link.ts`, `shared/passkey-wall.ts`, `shared/session-device.ts` e `shared/session-end.ts` | Servidor e conversas |
| prefixo `server/sign-*` | Integrações e serviços auxiliares |

**Ficam onde estão:**
- `server/team-people.ts` e o prefixo `server/team-*` (Servidor e conversas);
- `server/cli-pairing.ts` e o prefixo `server/cli-*` (Distribuição e operação);
- `server/workspace-people.ts` e o prefixo `server/workspace-*` (Distribuição e operação).

A 08 decide, na spec dela, se essas unidades são absorvidas ou retiradas.

### 3. Contratos

- **Catálogo de permissões:** fixo no código, em `shared/identity/`. Perfis combinam itens do catálogo, cada pessoa tem um perfil só, e o perfil owner é fixo.
- **Portão de autorização:** cada rota declara a permissão que exige ou se declara pública, e a regra padrão é negar. Um teste-catraca falha com rota `/api` sem declaração e com GET que altera estado. O handler recebe o **principal** da requisição: pessoa, perfil, permissões, tipo de credencial e, no caso de um agente, o turno.
- **Persistência:** banco SQLite próprio, `identity.db`, versionado por `PRAGMA user_version`. Vale a regra de dados do projeto: o que a versão N grava, a versão N-1 lê. A primeira versão importa, de forma aditiva e idempotente, a lista de login do `config.json`, o `team-people.json` e o arquivo de sessões, e mantém os arquivos originais intactos.
- **Eventos.** O contexto não cria barramento.
  - *Produtor:* cada mudança de identidade (pessoa convidada, ativada, desativada; perfil alterado; sessão aberta ou revogada; MFA; recuperação; política alterada) grava uma linha na auditoria na mesma operação que a causa.
  - Emenda (2026-12-17-42, [decisão](../../changes/decisions.md#team-no-servidor)): `team.applied` e `team.exported` entram na auditoria quando `team apply` e `team export` rodam no contêiner, com a pessoa, "via contêiner" e as contagens de criados, alterados e apagados; nunca o conteúdo, as chaves nem a credencial de operador.
  - *Consumidores:* os clientes conectados recebem o aviso pelo `broadcast` que já existe, só com o necessário para recarregar.
  - *Garantias:* a auditoria é só de acréscimo, em cadeia de hash. A repetição da mesma operação não duplica o efeito (convite e recuperação usam tokens de uso único). A ordem que vale é a da gravação no `identity.db`.

### 4. Modelo de confiança

1. **Sem confiança por loopback no modo servidor**, nem o nível `service`. O shell dos bots chama o servidor com um token de capacidade ligado a pessoa, bot e thread, e um teste-catraca cobre isso.
2. **Autoridade dos agentes:** um turno age com a **interseção** entre as permissões de quem mandou a mensagem e as do bot. Agentes nunca gerenciam pessoas, perfis, credenciais nem SMTP, e uma ação administrativa pedida a um agente é recusada.
3. **Privacidade entre pessoas:** nenhuma permissão dá acesso a conversas privadas ou conectores pessoais de outra pessoa.
4. **MFA:** o e-mail é um **fator fraco**, porque quem controla a caixa recebe os dois fatores. Por isso:
   - o MFA é obrigatório para todo perfil com permissão administrativa;
   - quem tem esse perfil não recupera a senha só pelo e-mail;
   - TOTP é o próximo fator a acrescentar.
5. **Sandbox obrigatório no modo servidor:** o servidor não sobe sem ele. O `identity.db`, as sessões, as credenciais e os backups ficam fora de qualquer caminho visível para os bots.
6. **Operador:** a infraestrutura da MegaDmz tem acesso técnico aos dados de cada instalação. Isso é declarado ao cliente, os acessos por SSH e `docker exec` ficam registrados no host, e a MegaDmz só entra na aplicação por convite do cliente.

### 5. Ordem

As features seguem a ordem 07 Identidade, 08 Autorização e multipessoa, 09 Cliente-servidor. **Nenhuma instalação fica exposta à internet antes da entrega das três.**

## Alternativas

- **Manter a identidade dentro de Servidor e conversas.** Sem contexto novo, ela continuaria dividida em três áreas, sem dono para o portão de autorização e para o modelo de confiança.
- **Servidor multiempresa.** É o mais eficiente em recursos, mas exigiria reescrever uma base feita para uma organização por instalação, e o isolamento entre clientes passaria a depender só do código.
- **Contêineres por empresa em hosts compartilhados.** Os bots executam código gerado por IA, e o sandbox exige perfis seccomp e AppArmor mais permissivos sobre um kernel compartilhado. O instalador também precisaria das seis adaptações levantadas. Rejeitada: a 2026-12-12-10, que a previa com Kata, foi descartada em 2026-12-13.
- **Papéis fixos (owner, admin, member).** O usuário escolheu perfis com permissões selecionáveis.
- **OIDC ou LDAP agora.** Nenhum provedor corporativo foi definido, e cada cliente teria um diferente. O modelo de fatores fica aberto para isso depois.
- **URL do servidor gravada no build do desktop.** Exigiria um build por cliente.
- **Nginx na borda.** O Caddy já está no repositório, renova o Let's Encrypt sozinho e, com Coraza e caddy-ratelimit, dá o WAF e o rate limit.

## Consequências

- **Benefícios:**
  - um dono claro para identidade e autorização;
  - isolamento físico entre empresas;
  - o desktop deixa de executar o servidor;
  - o risco aberto do loopback é fechado.
- **Custos:**
  - três features grandes antes de qualquer cliente em produção;
  - uma VM e um Caddy por cliente;
  - a atualização manual do desktop até a 06;
  - dependências novas que cada spec submete à aprovação: Coraza, caddy-ratelimit e xcaddy, cosign, Renovate e scanner de imagem, `age` no host e o certificado Authenticode.
- **Riscos:**
  - o e-mail como 2º fator;
  - a dependência de SMTP para MFA, convites e recuperação (sem SMTP, o MFA não pode ser ligado);
  - o acesso técnico do operador;
  - desktops desatualizados até a 06, contidos pela versão mínima de segurança.
- **Contextos afetados:**
  - Servidor e conversas: perde unidades e passa a consultar o principal;
  - Integrações e serviços auxiliares: perde `server/sign-*`;
  - Interface e desktop: telas em `src/identity/` e o modo cliente;
  - Distribuição e operação: imagens, provisionamento e backup;
  - Provedores e ferramentas: o egress-gate aplica a política de rede dos agentes e a capacidade do shell.

## Migração e verificação

- **Ao aceitar esta ADR**, na mesma mudança (2026-12-12-07), são feitos:
  - o charter `docs/contexts/identidade-e-acesso/context.md`, com o comentário `unidades`;
  - a linha 6 do `ROADMAP.md`;
  - a tabela de `docs/contexts/README.md`;
  - a lista deste diretório;
  - a retirada das unidades transferidas dos charters de Servidor e conversas e de Integrações e serviços auxiliares.

  Até a 07 ser entregue, o charter novo descreve o código que já existe.
- **Compatibilidade:**
  - Emenda de 2026-12-14 ([ADR 0016](0016-somente-modo-servidor.md), §1.3): o modo local do desktop e a `PairPage` não continuam: saem pela 2026-12-14-26, e o modo servidor passa a ser o único;
  - as regras novas de confiança, sandbox obrigatório e fluxo de login valem no **modo servidor**, o único modo pela [ADR 0016](0016-somente-modo-servidor.md), §1.1;
  - os arquivos JSON importados não são apagados (remoção de dados é mudança separada).
- **Evidências, nos relatórios das mudanças:**
  - os testes-catraca de rota (permissão declarada, GET sem efeito e loopback sem confiança);
  - o teste de caminhos invisíveis para o sandbox;
  - os testes do import do `identity.db`;
  - a checklist ASVS nível 2 preenchida;
  - o e2e de instalação numa VM limpa.
