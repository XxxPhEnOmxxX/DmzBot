# ADR 0025 — Catálogo de recursos e endereços internos liberados

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Aprovação | 2026-12-24, usuário, 2026-12-24: “Aprovo as cinco”, em resposta aos PRs #343 a #347 (transmitida pelo Chefe) |
| Data | 2026-12-24 |
| Escopo | plataforma |
| Mudanças | 2026-12-13-12; 2026-12-23-06 (finalidade de dados na mesma lista) |
| Complementa | [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (itens 1 e 5), [ADR 0014](0014-modelo-da-organizacao.md) (grupos) e [ADR 0021](0021-mandato-das-automacoes.md) (classe “Dar acesso”) |

Substitui o número 0015, reservado no grilling de 2026-12-14 e nunca escrito. A implementação está em andamento; o que já entrou está no registro da [2026-12-13-12](../../changes/registro/2026-12-13-12.md).

## Contexto e problema

O que a empresa conecta vale hoje para todos os bots: sem lista `mcpServers`, o bot recebe todos os servidores MCP, e apps sem lista valem por inteiro. Quem edita o bot muda essas listas. Num motor que se pluga em qualquer processo, os recursos são sistemas que cobram, gravam e enviam. No sentido contrário, o sistema do cliente costuma estar num endereço interno, que o modo servidor fecha, com liberação só para o Postiz e o navegador.

## Decisão

1. **Recurso da empresa** é servidor MCP da empresa (o Postiz é um) e app conectado da empresa. Cada um continua guardado onde está; a concessão o cita por uma chave `tipo:id`, no `identity.db`, com Auditoria.
2. **Nada vale sem concessão.** O alvo é “todos os bots” ou um bot; um grupo, na segunda fase, valendo para os grupos de baixo. Não há alvo por perfil de pessoa.
3. O bot recebe **concessão ∩ configuração do bot ∩ perfil de capacidades**. Configuração, perfil e ligação entre agentes (ADR 0023) só recortam.
4. **Uma função única** responde se o bot pode usar o recurso, e todo caminho que monta ou chama o recurso passa por ela. Falha de leitura é não.
5. Só `connectors.manage` concede. Pela conversa e em automação vale a classe “Dar acesso” (ADR 0021).
6. Ficam fora: recursos pessoais (ADR 0011), que seguem a pessoa, e o cofre, que já concede por bot.
7. **Endereço interno** é liberado numa lista única, por endereço exato e **finalidade**, por quem tem `agents.network`, e nunca por automação. Uma finalidade não vale para outra. Finalidades: `apps`, `browser`, `mcp`, `poll`, `data` e `provider` (emenda de 2026-12-25, Q802: o provedor de IA declarado como interno também passa por esta lista). A regra de porta é por finalidade: as de banco de dados só se liberam na de dados (2026-12-23-06); a API do Docker, a do Caddy, as portas do DmzBot e os metadados nunca.
8. **Conectores de rede** não fazem parte do catálogo. Voltam, por mudança própria, só se houver cliente com o DmzBot fora da rede dele.

## Alternativas

- **Liberado para todos até o administrador tirar (hoje):** um bot novo, ou de um membro, alcança tudo.
- **Negado e liberado depois, em outra tela:** o primeiro uso falha sem motivo aparente num time pequeno. Por isso a escolha sai no mesmo passo da conexão.
- **Concessão a perfil de pessoa:** trabalho sem pessoa (canal, webhook) ficaria sem o recurso.
- **Religar os conectores de rede para alcançar o sistema interno:** pede programa instalado no cliente; só é necessário quando o DmzBot está fora da rede dele.

## Consequências

- **Benefícios:** um lugar diz o que cada bot alcança; sistema interno se pluga sem programa no cliente.
- **Custos:** uma tabela, um filtro em todos os caminhos de MCP e de apps, telas e ações na ferramenta do agente.
- **Riscos:** um caminho novo que monte recurso sem a função única fura a regra (pede teste); a concessão não protege a chave do bot que a recebe (MCP por comando leva variáveis ao processo); liberar endereço interno amplia o que um bot alcança na rede do cliente.
- **Contextos afetados:** Identidade e acesso (concessões, permissão, Auditoria), Provedores e ferramentas (montagem e rede), Integrações e serviços auxiliares (apps), Interface e desktop (telas).

## Migração e verificação

Sem instalação em produção: nenhuma migração; recursos já conectados num ambiente de teste ficam sem concessão. Evidências: recurso novo não aparece em nenhum bot; retirar vale no próximo uso; varredura dos caminhos de montagem; endereço liberado abre só aquele host, porta e finalidade. Na entrega, atualiza os `context.md` afetados.
