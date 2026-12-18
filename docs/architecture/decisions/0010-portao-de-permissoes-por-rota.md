# ADR 0010 — Portão de permissões por tabela central e divisão da autorização em três entregas

> **Emendada pela [ADR 0016](0016-somente-modo-servidor.md)** (2026-12-14, mudança 2026-12-14-26): o item 1.5 da decisão (“o modo local não muda”) e a seção “2. Compatibilidade com as checagens de admin que ainda existem”. O texto original fica onde é história: as demais menções ao modo local, ao servidor embutido e à confiança `service` descrevem o que valia antes dessa ADR.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-13 |
| Escopo | plataforma |
| Mudanças | 2026-12-12-08, 2026-12-13-04, 2026-12-13-05 e 2026-12-13-06 |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-12-08-autorizacao/grilling.md), Q66 a Q77 |
| Complementa | [ADR 0005](0005-identidade-e-acesso-e-cliente-servidor.md), itens 3 e 5 da decisão |

## Contexto e problema

A ADR 0005 decidiu que cada rota declara a permissão que exige e que a regra padrão é negar. Faltava decidir **onde** a declaração vive. Fatos, levantados em 2026-12-13:

- Há cerca de 450 caminhos de rota: 73 escritos direto em `server/index.ts` e os demais em mais de 100 módulos.
- O portão atual conhece dois escopos, `admin` e `client`, com uma lista de exceções.
- Outras 118 checagens de “é admin?” estão espalhadas por cerca de 50 arquivos.

A feature 2026-12-12-08 também ficou grande demais para um PR: perfis e portão, dados por pessoa e limites dos agentes são três conjuntos de código quase separados, com riscos diferentes.

## Decisão

### 1. Tabela central de permissões por rota

1. No modo servidor, uma tabela única em `server/identity/` liga cada par de método e caminho a **uma regra**:

   | Regra | Quem passa |
   | --- | --- |
   | `public` | qualquer um, sem sessão |
   | `account` | a sessão de uma pessoa no navegador ou no app; nunca um token de script |
   | `base` | qualquer pessoa autenticada |
   | uma permissão, ou “qualquer uma destas” | quem tem a permissão no perfil |
   | `service` | a confiança `service` e o token de capacidade do turno, até a 2026-12-13-05 |
   | `off` | ninguém: a rota não existe no modo servidor e responde 404 |

2. **O que não está na tabela é negado**, também para o owner. Um teste-catraca falha quando o código tem uma rota `/api` sem regra.
3. O portão roda antes de qualquer handler. A tabela diz o **mínimo** para entrar, e o handler pode exigir mais conforme o recurso ou o campo alterado. Nunca pode exigir menos. Emenda (2026-12-17-09): uma linha pode admitir também o dono do recurso do caminho, conferido pelo portão de recurso.
   Emenda (2026-12-17-42, [decisão](../../changes/decisions.md#team-no-servidor)): existe uma terceira credencial, a de **operador**, distinta do token de script. Ela nasce do comando `dmzbot team apply|export --as EMAIL` dentro do contêiner, dura 10 minutos, vale uma execução do comando (é encerrada no fim dele), fica só como hash no `identity.db` e carrega as permissões da pessoa no instante do uso, administrativas incluídas. Só vale no canal local do contêiner, pela origem real da conexão, e nunca pelo que o proxy encaminha. Não cria token, não passa em rota que exige reautenticação recente e não aparece em "Minha conta". O token de script segue sem permissão administrativa.
4. Handlers perguntam pela permissão com uma função única, `may(auth, permissão)`. Código novo não consulta o escopo `admin`.
5. **Não há modo local.** Emenda de 2026-12-14 ([ADR 0016](0016-somente-modo-servidor.md), §1.2): o modo local, `requiredScope()`, os escopos `admin` e `client` e a confiança `service` saem pela 2026-12-14-26, e `may()` responde só pelas permissões da pessoa. (Antes: o modo local continuava com `requiredScope()` e os dois escopos.)

### 2. Compatibilidade com as checagens de admin que ainda existem

No modo servidor, uma sessão só recebe o escopo `admin` quando o perfil tem **todas** as permissões administrativas. Uma checagem ainda não convertida pode, portanto, negar a quem deveria passar, mas nunca liberar a quem não deveria. Uma lista fechada, que só pode diminuir, registra os arquivos que ainda consultam o escopo. Emenda de 2026-12-14 ([ADR 0016](0016-somente-modo-servidor.md), §1.2): a lista chega a zero e a catraca `admin-scope-ratchet` sai com o passo 4b.4 da 2026-12-14-26; cada checagem vira `may(auth, "<permissão>")`, e o escopo `admin` deixa de existir.

### 3. Comandos no servidor

Definir um programa que roda na máquina do servidor (executável de provedor, servidor MCP por comando) exige também a permissão “Liberar acesso total e computadores aos bots”. Sem isso, quem só gerencia provedores ou conectores poderia ler o `identity.db`.

### 4. Três entregas no lugar de uma

1. **2026-12-12-08:** perfis, permissões, portão das rotas e as páginas Pessoas, Perfis e Auditoria.
2. **2026-12-13-04:** dados separados por pessoa, sem `CLOUD_TEAM`.
3. **2026-12-13-05:** autoridade dos agentes, fim da confiança `service`, sandbox obrigatório, limites por pessoa e rede dos agentes.

A ordem da ADR 0005 passa a ser 07, estas três e 09. Nenhuma instalação vai à internet antes de todas. O código que só serve ao Cloud, recusado ao iniciar desde a 2026-12-09-10, sai depois, na 2026-12-13-06.

## Alternativas

- **Cada módulo declara a permissão das próprias rotas.** A regra ficaria ao lado do código, mas a mudança mexeria em mais de 100 módulos e não cobriria as 73 rotas de `server/index.ts`. Também conflitaria com as mudanças em andamento.
- **Ampliar `CLIENT_ALLOW`.** É a menor mudança, mas continua com duas categorias e não comporta perfis selecionáveis.
- **Uma entrega só.** Um PR com portão, dados e agentes seria difícil de revisar, e o portão precisa existir antes dos outros dois.

## Consequências

- **Benefícios:** um lugar só para revisar quem acessa o quê, negação por padrão e perfis com qualquer combinação de permissões.
- **Custos:** rota nova exige uma linha na tabela, longe do handler; a catraca avisa quando ela falta.
- **Riscos:**
  - Até a 2026-12-13-04, quem tem todas as permissões administrativas ainda vê as conversas de todos.
  - Até a 2026-12-13-05, o shell dos bots continua com a confiança `service`.
  - Nenhum dos dois alcança um cliente, porque a instalação só vai à internet depois das três.
- **Contextos afetados:** Servidor e conversas (rotas e checagens), Provedores e ferramentas (comandos no servidor) e Interface e desktop (páginas e o que cada pessoa vê).

## Migração e verificação

- O `identity.db` passa à versão 2, de forma aditiva. A versão anterior não abre o arquivo novo, exceção registrada em [decisões](../../changes/decisions.md).
- **Evidências:** a catraca de rota sem regra, o teste de cada regra contra cada perfil e a lista decrescente de checagens por escopo, no relatório da 2026-12-12-08.
- O charter de Identidade e acesso é atualizado na entrega da 2026-12-12-08.
