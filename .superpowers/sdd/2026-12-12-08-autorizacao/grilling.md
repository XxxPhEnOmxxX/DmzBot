# Grilling — Autorização por perfis (2026-12-13)

Pedido do usuário, repassado pela sessão orquestradora: “Planeje a mudança 2026-12-12-08 (feature, contexto Identidade e acesso): autorização por perfis com permissões selecionáveis, dados separados por pessoa sem depender do `CLOUD_TEAM`, e limites à autoridade e à rede dos agentes.” Mudanças relacionadas: 2026-12-12-07 (Identidade), 2026-12-12-09 (Cliente-servidor), 2026-12-13-04, 2026-12-13-05 e 2026-12-13-06 (abertas por este grilling). As decisões Q1 a Q65 estão no [grilling da 07](../2026-12-12-07-iam-identidade/grilling.md) e continuam valendo; este registro só trata das lacunas que elas deixaram, com a mesma numeração. O usuário aceitou todas as recomendações.

## Fatos levantados

Leitura direta do código na `main` em `cf9dcd1eb5`. Nenhum teste foi executado.

- **Entrega da 07:** `identity.db` na versão 1, com os papéis provisórios `owner`, `admin` e `member` (`server/identity/people.ts`). Os escopos `admin` e `client` são calculados a partir do papel a cada requisição (`server/identity/sessions.ts`).
- **Rotas:** nenhuma declara permissão. `requiredScope()` conhece só `admin` e `client`, com a lista `CLIENT_ALLOW` e o padrão `admin` (`server/request-auth.ts:348-626`). São cerca de 450 caminhos distintos, 73 deles escritos direto em `server/index.ts`.
- **Checagens espalhadas:** 118 usos de `scopes.includes("admin")` ou `ownerOrAdmin(`, em cerca de 50 arquivos.
- **`CLOUD_TEAM`:** cerca de 130 usos em `server/index.ts`. Ele liga todo o código de separação por pessoa, que fica desligado no modo servidor. O servidor recusa o modo Cloud ao iniciar desde a 2026-12-09-10, então esse código não roda em nenhum modo.
- **Visibilidade:** fora do modo de equipe, um admin vê as conversas de todos (`server/host/visibility-host.ts:29`).
- **Chave da pessoa:** é um hash do e-mail (`server/person-key.ts`). Quem troca de e-mail perderia as próprias conversas, e quem recebesse o endereço antigo as herdaria.
- **Desativar uma pessoa:** encerra sessões e tokens, mas não alcança rotinas, webhooks nem bots. O código herdado do Cloud que trata a saída de alguém apaga os dados da pessoa (`server/host/team-member-left.ts`).
- **Webhooks:** não registram quem os criou (`server/routes/webhooks.ts`). As rotinas registram.
- **Sandbox:** o modo servidor inicia sem ele, ao contrário do que a ADR 0005 exige.
- **Limites de consumo:** existem por servidor e por bot, nenhum por pessoa (`server/usage-caps.ts`).
- **Comandos no servidor:** o caminho do executável de um provedor e um servidor MCP por comando definem programas que rodam na máquina do servidor (`server/routes/instances.ts`, `server/mcp-app-connections.ts`).
- **Sobreposição com a 2026-12-12-19:** cerca de 65 linhas em `server/index.ts`, `server/request-auth.ts`, `server/config.ts`, `server/routes/config.ts`, `server/routes/status.ts` e `src/state/store.tsx`.

## Decisões

| Q | Decisão |
| --- | --- |
| Q66 | Uma pessoa só concede permissões que ela mesma tem e só age sobre quem não tem nenhuma permissão a mais que ela. O owner fica livre dessa regra. |
| Q67 | O catálogo tem 19 permissões; conversar é a base de todos. **Administrativas** (exigem código por e-mail): Gerenciar pessoas, Gerenciar perfis, Segurança do servidor e SMTP, Ver auditoria, Gerenciar a rede dos agentes, Provedores de IA e chaves, Conectores da organização, Consumo e limites, Configurações e backup do servidor, Gerenciar bots de todos, Liberar acesso total e computadores aos bots. **De uso:** Criar bots, Compartilhar bots e conversas, Criar salas, Criar rotinas, Conectar apps pessoais, Criar tokens de script, Criar webhooks e API de bot, Publicar páginas e apps. O Administrador nasce com todas; o Membro, com as de uso, menos as duas últimas. |
| Q68 | “Gerenciar bots de todos” mostra os bots privados e a configuração deles, nunca as conversas nem a memória pessoal. |
| Q69 | Uma rotina ou um webhook roda com a autoridade de quem criou. Se essa pessoa perde a permissão ou é desativada, ele pausa e avisa. O webhook passa a registrar quem o criou. |
| Q70 | As “permissões do bot” da Q56 são as permissões atuais do dono do bot, limitadas ao que a configuração do bot permite. Um bot sem dono fica só com as de uso. |
| Q71 | Desativar uma pessoa não apaga nada: as conversas ficam guardadas e invisíveis, as rotinas e os webhooks pausam, e os bots compartilhados continuam. Reativar devolve tudo. A exclusão definitiva é outra mudança. |
| Q72 | O sandbox obrigatório e os limites por pessoa de gasto com IA, turnos, upload e conexões ficam na parte da 08; a cota de disco fica na 09. |
| Q73 | A 08 se divide em três entregas, cada uma com spec, plano e PR, nesta ordem: 2026-12-12-08 (perfis, permissões, portão das rotas e páginas Pessoas, Perfis e Auditoria), 2026-12-13-04 (dados separados por pessoa, sem `CLOUD_TEAM`) e 2026-12-13-05 (autoridade dos agentes, fim da confiança `service`, sandbox obrigatório, limites e rede). A 09 espera as três. |
| Q74 | A versão anterior não precisa abrir o `identity.db` novo: exceção registrada como na mudança 14, porque não há instalação em funcionamento. A migração continua aditiva. |
| Q75 | O portão usa uma tabela central que liga método e caminho à permissão e nega o que não está nela. Rejeitadas: a declaração em cada módulo de rota e a ampliação da lista `CLIENT_ALLOW`. |
| Q76 | A ADR 0010 registra o portão e a divisão em três. |
| Q77 | Destino dos módulos que a ADR 0005 deixou para a 08: `team-people.ts` é substituído pelo `identity.db` e retirado na 2026-12-13-04; `workspace-people.ts` é absorvido na 2026-12-13-04; `cli-pairing.ts` fica só no modo local; os `workspace-*` de backup e banner ficam; os `team-*` de biblioteca, backup, memória, menções e presença ficam e passam a usar a pessoa na 2026-12-13-04; os `team-*` que só servem ao Cloud saem na 2026-12-13-06. |

## Fora do escopo

- A separação dos dados por pessoa, que é da 2026-12-13-04.
- A autoridade dos agentes, o fim do `service`, o sandbox obrigatório, os limites por pessoa e a rede, que são da 2026-12-13-05.
- A remoção do código que só serve ao Cloud, que é da 2026-12-13-06.
- A exclusão definitiva de uma pessoa e dos dados dela.
- A cota de disco, que é da 2026-12-12-09.
- Mais de um perfil por pessoa (Q8.3).

## Confirmação

2026-12-13. Às perguntas Q66 a Q74, o usuário respondeu: “Todas as recomendações”. À proposta de escopo, arquivos, decisões (Q75 a Q77), validações e efeitos externos, respondeu: “Aprovo”.

À [spec](../../../docs/contexts/identidade-e-acesso/specs/2026-12-13-autorizacao.md), com as sete decisões além do grilling, aos mockups e à [ADR 0010](../../../docs/architecture/decisions/0010-portao-de-permissoes-por-rota.md), respondeu: “Aprovo”.

Ao [plano](../../../docs/contexts/identidade-e-acesso/plans/2026-12-13-autorizacao.md), com os cinco detalhes que ele fixa, respondeu: “Aprovo”. A implementação só começa com a 2026-12-12-19 na `main` e uma autorização própria.
