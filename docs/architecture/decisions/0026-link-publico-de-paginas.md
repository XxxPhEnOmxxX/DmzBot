# ADR 0026 — Link público: uma segunda porta, só de leitura, autorizada antes

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Aprovação | 2026-12-24, usuário: “Aprovo as cinco”, sobre os PRs #343 a #347 (transmitida pelo Chefe) |
| Data | 2026-12-24 |
| Escopo | plataforma (Integrações e serviços auxiliares, Identidade e acesso, Provedores e ferramentas) |
| Mudança | [2026-12-21-03](../../changes/registro/2026-12-21-03.md) |
| Complementa | [ADR 0010](0010-portao-de-permissoes-por-rota.md) (abre uma leitura anônima), [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md) e [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md); complemento nomeado da [ADR 0021](0021-mandato-das-automacoes.md): permissão por página no mandato (item 5) |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-21-03-link-publico/grilling.md) · [spec](../../contexts/integracoes-e-servicos/specs/2026-12-24-link-publico-de-paginas.md) |

## Contexto e problema

Um agente produz relatório, página de status, proposta ou catálogo, e quem precisa ler muitas vezes não tem conta no servidor. Hoje a página publicada só abre com o login de quem a publicou, e o código do link público depende de um serviço externo que nenhum servidor tem. Abrir conteúdo a anônimos é uma superfície nova, e quem a pede pode ser um agente que leu texto de fora ou uma automação que roda sem ninguém olhando.

## Decisão

1. **Segunda porta.** O link público é um atributo de uma página que continua sendo da pessoa. Tem endereço próprio (`/p/<token>/`), token separado do identificador da página, validade e revogação. Ligar, trocar ou tirar o link não muda o acesso da própria pessoa.
2. **Serve a versão aprovada.** O link entrega uma cópia congelada dos arquivos autorizados. Mudar a página só muda o link com nova autorização, salvo "ao vivo" aprovado ou permissão de mandato. Emenda de 2026-12-25 (Q837): o "ao vivo" acompanha só a publicação de turno com pessoa (em conversa marcada, a ADR 0022) ou feita pela própria pessoa; turno sem pessoa exige a página no mandato; publicação sem turno identificável não renova.
3. **Só leitura.** Sem sessão, cookie, formulário que envie, ferramenta ou dado do bot; a página roda isolada e não é indexada.
4. **Autorização no servidor, antes.** Só há link público com a chave da organização ligada e uma destas: (a) uma pessoa com `publish.create`, dona da página, confirma; (b) o mandato da automação autoriza **aquela** página. Acesso total, nível do bot e a classe "Enviar e pagar" sozinha não bastam. Visibilidade ausente é "só para você".
5. **Complemento à ADR 0021: permissão por página no mandato.** O mandato ganha (campo `publicPages`) uma lista de páginas públicas, cada uma identificada por bot e pasta (ou arquivo) de origem, com validade. A decisão é do mesmo módulo (`server/host/mandate.ts`), por uma pergunta própria (`askPage`), e segue as regras do mandato: quem pode marcar classes e tem `publish.create` é quem pode dá-la; automação não a amplia; repasse não a aumenta; fora dela recusa, registra e avisa, ou espera aprovação se a automação escolheu.
6. **Registro.** Criação, atualização, troca, mudança de validade, revogação, expiração e a chave vão para a Auditoria, sem o token nem o endereço. Visitas são contagem e última data.

## Alternativas

- **Trocar a visibilidade da própria página:** um campo só decidiria quem abre, e todo caminho de publicação poderia torná-la pública. Rejeitada.
- **O bot publica sozinho se quem pediu tem a permissão:** um texto de fora que engane o bot sai para a internet sem ninguém ver.
- **Só a classe "Enviar e pagar" do mandato:** autorizaria publicar qualquer conteúdo como página aberta.
- **Domínio separado obrigatório:** isola a reputação, mas exige segundo nome e certificado em toda instalação.
- **Serviço externo de páginas:** nenhum servidor próprio o tem e prende o motor a um fornecedor.

## Consequências

- **Benefícios:** serve a qualquer negócio sem código por ramo; o que sai para a internet tem autor, prazo e freio central.
- **Custos:** uma rota anônima, cópia em disco por link, uma linha na tela e na ferramenta.
- **Riscos:** quem recebe o endereço pode repassá-lo; uma página enganosa escrita por um bot apareceria no domínio da empresa; com permissão de mandato, o que a automação grava naquela pasta sai para fora sem olhar humano, mesmo que venha de texto lido de fora; o conteúdo não é varrido em busca de segredo ou dado pessoal.
- **Contratos:** registro do link em Integrações; `askPage` e o campo de páginas no mandato; eventos `WorkEvent` da ADR 0021.

## Migração e verificação

Sem migração: não há instalação em produção. Evidências: testes por fatia do [plano](../../contexts/integracoes-e-servicos/plans/2026-12-24-link-publico-de-paginas.md) e prova ponta a ponta em servidor isolado com motor falso. Entregue, atualiza o `context.md` de Integrações e serviços auxiliares e o de Identidade e acesso.
