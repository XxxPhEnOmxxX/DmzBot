# Impacto visual por demanda

Classifique junto da trilha, antes de fechar o escopo. Considere comportamento, conteúdo, acessibilidade e layout, inclusive quando a origem da mudança é um serviço. Para partes independentes, classifique cada uma. A trilha, a fase e as aprovações do projeto continuam valendo.

O agente propõe o nível junto da trilha e o escreve no registro da mudança. Na dúvida entre D2 e D3, é D3. O [DESIGN.md](../../DESIGN.md) vale em todos os níveis, e toda mudança de tela mantém a conferência em Midnight e Daylight, em tela larga e estreita, e os roteiros de tela.

No DmzBot, a skill visual é o Impeccable: D0 a D2 com o padrão coberto o dispensam; D3, D4, lacuna ou auditoria aprovada o usam, com o [protocolo](protocol.md).

| Nível | Critério e exemplo | Ação |
|---|---|---|
| D0 | Nenhum efeito na interface, como otimização interna sem mudança observável | Siga a trilha sem leitura visual adicional ou skills de design. |
| D1 | Reuso direto ou correção para o padrão aprovado, como trocar um botão incorreto pela variante vigente | Cite e use o componente existente. Teste os estados afetados sem Impeccable. |
| D2 | Nova composição de padrões conhecidos, como uma nova tela de lista e detalhes | Confira se há padrão para a jornada, estados, foco e adaptação de tela. Com cobertura completa, implemente sem protótipo ou Impeccable. Se faltar decisão, reclassifique em D3 ou D4. |
| D3 | Novo componente, variante ou interação, como uma notificação com ação inédita | Prototipe só a diferença e incorpore o padrão aprovado ao contrato. |
| D4 | Primeira fundação visual ou alteração estrutural da experiência | Defina a linguagem e valide uma jornada representativa no escopo permitido. Registre decisões transversais em ADR. |

Cite a evidência de cobertura (seção do DESIGN.md, componente ou tela) no plano ou no registro da mudança. Uma tela nova continua sendo feature mesmo em D2. Uma implementação ausente com contrato completo pode seguir o padrão especificado com TDD. Uma dúvida sobre o próprio padrão exige [protocolo](protocol.md). Se o escopo técnico também mudou, reconfirme a trilha e ajuste o plano.
