# Grilling — Autoridade e rede dos agentes no modo servidor (2026-12-13-05)

Grilling conduzido pela sessão orquestradora durante a execução da 2026-12-13-04, como manda a [ordem aprovada](../../../docs/changes/decisions.md#ordem-depois-da-04). A numeração continua a do grilling da 08 e da 04 (a última usada foi Q102). As decisões Q1 a Q65 do [grilling da 07](../2026-12-12-07-iam-identidade/grilling.md) e Q66 a Q102 do [grilling da 08](../2026-12-12-08-autorizacao/grilling.md) continuam valendo.

## Fatos levantados

Pesquisa só de leitura, feita por agentes na `main` em `8ccdd19f7a`; nenhum teste rodado.

- [Inventário](inventario.md): confiança `service` e loopback, autoridade do turno, rede e sandbox, limites e entradas da catraca do escopo `admin`. As perguntas da seção 7 do inventário são só a proposta do agente; a numeração que vale é a desta página.
- [Confirmações](confirmacoes.md):
  - a chave da API que "age como o dono" está disponível num modo servidor recém-instalado, porque `oneOwner` lê só `config.signIn`, que o `identity.db` não atualiza;
  - nenhum caminho oficial de instalação liga o modo servidor hoje; a 2026-12-12-09 reaproveita o `deploy/install.sh` com a caixa obrigatória.
- [Broker](broker.md):
  - o broker de credenciais da caixa (`server/bot-box/broker.ts`) existe e só liga com a caixa;
  - ele cobre as chaves da Anthropic, da OpenAI e do Gemini, os cabeçalhos de MCP por URL e o GitHub;
  - não cobre as chaves de provedores sem endereço base nem `DMZBOT_CODEX_API_KEY`;
  - os logins por assinatura ficam montados e legíveis na caixa;
  - ele não conhece pessoa nem mede gasto.

## Já decidido no grilling da 07 (sem pergunta nova)

- **Q62:** no modo servidor o servidor não sobe sem o sandbox e `--no-sandbox` é recusado. `identity.db`, sessões, credenciais e backups ficam fora de qualquer caminho montado na caixa, com teste. As chaves de LLM passam só pelo broker. **Consequência registrada aqui:** o modo servidor fica só em Linux com a caixa. Windows, macOS, Node sem caixa e Podman sem caixa não sobem no modo servidor.
- **Q63:**
  - bloqueios fixos para rede interna, privada e metadados, também nas URLs que o servidor busca;
  - a política "Acesso à internet dos agentes" fica em Configurações → Segurança, com a permissão `agents.network`;
  - modo Livre (padrão, com registro dos destinos) ou "Só destinos permitidos";
  - a lista por bot só restringe;
  - mudanças e negações vão para a Auditoria.
- **C1:** nenhum loopback confiável no modo servidor, nem `service`; o shell dos bots chama o servidor só por token de capacidade ligado a pessoa, bot e conversa, com teste-catraca.

## Decisões da rodada 1

O usuário aceitou todas as recomendações ("Sim, todas as recomendações", 2026-12-14).

| Q | Decisão |
| --- | --- |
| Q103 | Os limites por pessoa (gasto, tokens, turnos, upload e conexões; Q72 da 08, Q62 e M6 da 07) saem da 05 para uma mudança nova, a 2026-12-14-02, executada logo depois da 05 na raia do servidor. A 05 fica com autoridade do turno, fim do `service`, sandbox, broker e rede. |
| Q104 | Um turno age com a interseção entre as permissões de quem pediu, as permissões atuais do dono do bot (Q70) e o que a configuração do bot permite. Na rotina e no webhook, quem pediu é o autor (Q69). No repasse entre bots vale a autoridade do turno de origem. Um bot sem dono só tem as permissões de uso. |
| Q105 | Quando falta a permissão, o agente recusa. Ele e a pessoa recebem o motivo e a permissão que faltou. Não há cartão para terceiros. |
| Q108 | Os provedores por API, que rodam no processo do servidor, ficam como estão. Um teste prova que todo processo de bot no modo servidor passa pela caixa. |
| Q110 | Webhooks e rotinas ganham `createdBy` (id da pessoa) no modo servidor e pausam quando o autor perde a permissão ou é desativado. O catálogo de gatilhos continua na 12; a reativação das rotinas da equipe, na 10. |
| Q111 | O "assistente que responde pela pessoa" continua desligado na 05 (D3 da 04). Volta numa mudança própria depois da 13. |
| Q112 | No modo servidor, o atalho do token de dono do CLI em `/api/auth/pairing` é cortado. O comando do dono continua sendo `dmzbot owner …`. |
| Q113 | A chave da API que "age como o dono" fica desligada no modo servidor. As chaves já marcadas perdem o efeito, e a rota recusa marcar. O modo local fica como está. |
| Q114 | No modo servidor, o servidor recusa usar as instâncias de provedor cuja chave o broker não cobre (sem endereço base, e a chave do endpoint do Codex). A configuração mostra o motivo, e o servidor sobe sem elas. Cada provedor volta quando o broker passar a cobri-lo. |
| Q115 | O modo servidor usa só chave de API pelo broker. O login por assinatura (Claude, Codex e outros) fica só no modo local. |
| Q116 | Um teste-catraca falha se algum processo de bot no modo servidor receber, no ambiente ou num arquivo montado, uma credencial que não seja token do broker. Ele cobre também `identity.db`, sessões, `config.json` e backups. |

As perguntas Q106, Q107 e Q109 da rodada 1 foram retiradas: a Q62, a Q63 e a C1 da 07 já as respondiam.

## Próxima rodada

Ficam para a rodada 2:

- onde mora a autoridade do turno e a catraca das rotas internas;
- as quatro entradas da catraca do escopo `admin` que passam à 05;
- a leitura de outras conversas pelo agente;
- os chamadores do loopback sem sessão (scripts de atualização e o conector DmzBot);
- webhooks e rotinas sem autor.
