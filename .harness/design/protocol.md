# Protocolo de Design Engineering

Consulte para D3, D4, lacuna ou auditoria especializada aprovada. A classificação está em [impacto visual](classification.md). Siga o [AGENTS.md](../../AGENTS.md) e a trilha. A execução continua inline. Nenhuma skill concede autonomia, instala ferramentas ou autoriza subagentes.

## Antes de prototipar

1. Identifique o contexto, a jornada e a decisão pendente. Vincule o trabalho à mudança registrada.
2. Confira o contrato vigente, componentes, testes e alternativas já avaliadas. O grilling é só do planejamento, antes do plano aprovado, em feature, remoção ou a pedido. Registre o nível, a lacuna, a parte bloqueada e o critério de aceite.
3. A exploração escrita pode ocorrer no planejamento. Antes de alterar arquivos, obtenha aprovação do plano que cobre a prototipagem, incluindo limites, ferramentas, destino e verificações. Em feature ou remoção, mantenha spec aprovada e plano em arquivo. Se a exploração for necessária para fechar a spec, apresente alternativas no chat ou conduza um incremento de prototipagem com seu próprio escopo, spec e plano aprovados.

## Exploração e aprovação

Selecione apenas as [capacidades](capabilities.md) previstas no plano. Use dados fictícios. Para exemplos executáveis, siga TDD e isole o protótipo do código entregue. Compare alternativas quando úteis e mostre estados críticos, inclusive espera, falha, recuperação, teclado e movimento reduzido. Registre a opção, evidência e aprovação explícita do usuário antes de implementar a decisão nova. Se recusada, revise dentro do escopo aprovado. Aprovação visual não amplia o plano.

## Entrega ao executor

Consolide o padrão no [DESIGN.md](../../DESIGN.md) seguindo os [guias de design](../../docs/design/_templates/design-system.md). Identifique a referência aprovada, tokens, variantes, comportamento, critérios de teste e componente a criar ou reutilizar. Decisões duradouras ou transversais exigem ADR. Atualize o charter quando o estado atual mudar. Resolva divergências documentais antes de implementar.

O executor recebe referências precisas no plano e implementa com TDD sem carregar skills de exploração. Verifique se outro agente consegue reproduzir a decisão apenas com o contrato e o código compartilhado. Confira regressões, acessibilidade e os estados afetados conforme [revisão visual](../../docs/design/_templates/visual-review.md). Respeite os testes e o gate da trilha.

## Lacuna durante execução

Pare a parte dependente, comunique a evidência e proponha a menor extensão. Registre no arquivo da mudança ou no ledger, reclassifique e, se for desvio relevante do plano, leve ao usuário em pergunta direta com recomendação, sem nova rodada de grilling. Só prossiga em partes independentes já autorizadas. Uma falha de implementação de padrão conhecido segue debugging e testes. Não abra nova exploração para corrigir um desvio já especificado.
