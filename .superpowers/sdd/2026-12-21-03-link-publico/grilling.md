# Grilling — link público de páginas (2026-12-24)

**Pedido:** "Deixar uma mudança aberta para em breve publicar com link público pelo próprio servidor" ([origem](../../../docs/changes/decisions.md#pendencias-de-21-12), [registro](../../../docs/changes/registro/2026-12-21-03.md)).

**Mudanças relacionadas:** 2026-12-24-27 (a página "só para você" é só de quem a publicou), 2026-12-14-28 (mandato das automações, ADR 0021, no PR #341), 2026-12-13-13 (conteúdo de fora, ADR 0022), 2026-12-13-14 (ligações entre agentes, ADR 0023), 2026-12-13-11 (grupos), 2026-12-19-01 (guarda da página do bot).

**Recomendações:** todas aceitas em 2026-12-24; Q730 e Q731 valem na forma revista pelo mandato.

## Fatos levantados

Levantamento de leitura sobre a `main` em `b62961a020`, mais a 2026-12-24-27 lida na branch local de correções. Nenhum teste rodou.

- A página publicada hoje é só da pessoa: fica no servidor e abre com o login dela (`server/pages/owner-links.ts`). A 2026-12-24-27 passou a guardar quem publicou e a responder 404 aos demais.
- O código do link "público" envia a um Worker externo que nenhum servidor tem (`server/pages/client.ts`; `server/index.ts` cria o serviço sem `access`). As duas rotas de publicar recusam "public".
- Sem o campo de visibilidade, o publicador assume "public" (`server/pages/publisher.ts`).
- A página publicada é documento isolado (`sandbox` sem `allow-same-origin`): não lê sessão nem dados do app.
- `GET` fora de `/api/` cai no app antes das páginas (`server/index.ts`, linha do `serveStatic`). O WAF da borda bloqueia fora de `/api/` e só registra dentro (`deploy/caddy/Caddyfile.template`).
- Publicar e despublicar não gravam nada na Auditoria (`shared/identity/audit-events.ts`).
- `publish.create` é, de fábrica, de Dono e Administrador (`server/identity/db.ts`).

## Decisões

A numeração Q728 a Q737 segue a ordem das perguntas do levantamento.

| Q | Decisão |
| --- | --- |
| Q728 | A primeira entrega é só leitura: relatório e página de status. O formulário vem depois, em outra mudança. |
| Q729 | A organização tem uma chave geral de links públicos, desligada por padrão. |
| Q730 | Quem torna a página pública: uma pessoa confirma num cartão (o bot só pede, e o servidor decide, também em acesso total) **ou**, na automação, o mandato dá a permissão de publicar e atualizar uma página específica (forma revista). Usa a permissão `publish.create` que já existe. |
| Q731 | Atualizar uma página já pública pede nova confirmação, salvo se ela foi aprovada como "ao vivo" ou se o mandato da automação autoriza aquela página (forma revista). |
| Q732 | O link vale 30 dias por padrão, com opções de 7, 90 ou sem validade. |
| Q733 | "Despublicar" mata o link; há "trocar link", uma lista central para admin, e apagar o bot derruba os links dele. Se quem aprovou perde a permissão, o link fica, visível na lista. |
| Q734 | A proteção é o endereço impossível de adivinhar; sem senha nem lista de e-mails por enquanto. |
| Q735 | Mesmo domínio, em prefixo próprio, com a página isolada; domínio separado pode vir depois, como opção. |
| Q736 | A Auditoria registra quem aprovou, qual bot, qual página, validade, atualização, revogação, troca e expiração. Visitas são só contagem e última data, sem IP. |
| Q737 | Os limites de hoje valem: 5 MB, 200 arquivos, no máximo uma republicação por minuto. |

## Fora do escopo

- Formulário ou qualquer entrada de dados de quem abre o link.
- Senha por link, convidado por e-mail, domínio separado.
- Ferramentas ou dados do bot acessíveis por uma página pública.
- Modelos de página por ramo de negócio.
- Retirar o código do Worker externo (`server/pages/client.ts`, `access.ts`): é remoção e pede o sim do usuário.

## Confirmação

Usuário, 2026-12-24: "Prossiga com as recomendações", transmitida pelo Chefe. A spec e o plano ainda voltam ao usuário antes do código.
