# ADR 0028 — Atualização puxada pela instalação, canal público e aviso mínimo

| Campo | Valor |
| --- | --- |
| Estado | proposed |
| Data | 2026-12-25 |
| Escopo | Distribuição e operação |
| Mudança | 2026-12-12-06 |
| Emenda | [ADR 0009](0009-release-manual-em-rascunho.md), itens 4 e 5 |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-12-06-atualizacao-automatica/grilling.md), Q806 a Q821 · [spec](../../contexts/distribuicao-e-operacao/specs/2026-12-25-atualizacao-automatica.md) |

## Contexto e problema

Cada empresa tem uma VM. A ADR 0009 deixou a origem de atualização em `none` e o servidor atualizado à mão. O atualizador da VM existe, mas ninguém o aciona sozinho e o servidor não sabe onde procurar versão. As imagens são privadas; a instalação não aceita acesso de entrada do fornecedor.

## Decisão

1. **A instalação puxa.** Nada entra na VM a partir do fornecedor.
2. **Canal público, imagens privadas.** O que é público é um arquivo por canal (antecipado e estável) com a versão e a assinatura. Imagens e scripts continuam privados, baixados com o token da VM e usados só depois da assinatura conferida.
3. **Quem decide a hora é o servidor; quem executa é a VM.** O servidor lê o canal, respeita a janela e os ajustes e espera os turnos. O pedido à VM segue sem carregar versão, imagem, endereço ou opção: a VM lê o canal por conta própria e confere tudo de novo.
4. **Volta só na checagem de saúde.** A cópia dos dados tirada antes é a volta; não há migração reversa.
5. **Aviso mínimo ao fornecedor:** um envio de saída com uma lista fechada de campos (spec), desligável sem afetar a atualização. Não é telemetria nem gerência de frota: não há resposta com comandos.

## O que muda nas ADRs anteriores

- **ADR 0009, item 4:** a origem deixa de ser `none` para a instalação do instalador.
- **ADR 0009, item 5:** continua `linux/amd64`. A condição para publicar imagem, hoje no `docker.yml`, é o pacote ser privado (2026-12-12-09, E13), não o repositório; o texto do item 5 está atrás disso.
- **ADR 0009, consequências:** o `promote-stable.yml` e o registro `stable.json` com imagem e `arm64` são substituídos pelo canal desta ADR.
- **ADR 0016:** não muda. Há um modo só, e o aviso não recria frota nem workspace hospedado (`DMZ_ADMIN_*` segue recusado).

## Consequências

**Positivas:** correção chega sem ação em cada VM; o fornecedor segura uma versão num lugar só; nenhuma porta nova na VM.

**Negativas e riscos:** o fornecedor passa a guardar uma chave de assinatura (se a Q841 for A); token vencido para as atualizações daquela VM; o servidor fica fora durante a troca; publicar versão continua dependendo do GitHub Actions, hoje desligado.

## Alternativas

- **O fornecedor empurra (SSH em cada VM):** exige acesso de entrada e credencial de cada cliente.
- **Atualizador novo (Watchtower ou agente próprio):** duplica o que o `update.sh` já faz e perde a cópia, a volta e a conferência de assinatura.
- **Imagens públicas:** expõe o produto.

## Migração e verificação

Sem migração de dados. Verificação nos testes do plano, com Docker, GitHub e registro falsos; a publicação assinada real só se prova com o Actions ligado.
