# Grilling — Estação Ipê e Ipê Motion (2026-12-12)

> Aprovo temos que manter as caracteristicas originais das variações do avatars que mandei vamos seguir um fluxo grilling para planejarmos essa adequação

A [mudança 2026-12-12-19](../../../docs/changes/README.md) reúne o motor e os avatares dos bots. A 2026-12-12-23 reserva o uso institucional para outra entrega. Ela foi registrada como 20, renumerada para 22 em 12/12/2026 e para 23 em 13/12/2026, conforme o [registro de decisões](../../../docs/changes/decisions.md#estacao-ipe-23). O usuário aceitou as recomendações com as escolhas registradas nas Q5, Q23, Q28, Q30 e Q55.

## Fatos levantados

- A prancha Estação Ipê enviada pelo usuário mostra três famílias com seis artes cada. A primeira amostra aprovada foi a imagem colorida da Luma original.
- O [contrato atual](../../../packages/phone-protocol/src/open-bot-avatar/types.ts) descreve a silhueta e a posição dos olhos. A amostra passou pelo validador, mas a imagem produzida pelo motor perdeu a máscara branca, o bico, as cores das asas e as patas laranja. A nova arte exige composição de imagens.
- A seleção atual usa [IDs de corpo](../../../packages/phone-protocol/src/bot-body.ts). O [editor](../../../src/components/bot-panel/AvatarEditorCard.tsx) também oferece geração e envio de imagens. Os estados visuais passam por [ObjectAvatar](../../../src/components/ObjectAvatar.tsx).
- O usuário informou que ainda não há instalações em funcionamento. Há dados de teste e podem existir backups com IDs anteriores.
- A 2026-12-10-09 (Elo) foi descartada. A 2026-12-12-13 (nomes internos) foi verificada. Na conferência dos IDs, a 16 já constava da main e a branch da 17 registrava também a 18. A numeração proposta na quinta rodada foi ajustada para 19 e 20.

## Decisões

### Rodada 1 — Produto e escopo

| Q | Decisão |
| --- | --- |
| Q1 | Tratar a coleção e o motor por camadas como feature de Interface e desktop, com os contratos e a remoção associados. |
| Q2 | Preservar cores, proporções, rosto, anatomia, acessórios, luz, sombras e aspecto tridimensional das ilustrações. |
| Q3 | Organizar a coleção por família e depois por variação. |
| Q4 | Qualquer bot pode usar qualquer variação, independentemente da função. |
| Q5 | **Escolha do usuário — C.** Substituir completamente o catálogo de mascotes nativos. |
| Q6 | Manter a paleta própria de cada arte. A cor de identificação do bot é independente. |
| Q7 | Animar partes independentes em 2D, com aparência tridimensional e movimentos articulados. |
| Q8 | Luma inclina a cabeça e move as asas. Joca salta e movimenta corpo e asas. Lupi move orelhas, cauda e cabeça. |
| Q9 | Reagir às atividades e à interação, mantendo o personagem visível. |
| Q10 | Cobrir desktop, web e celular pela interface web móvel, incluindo lista, conversa, perfil, mapa da equipe e demais superfícies com avatares. Na consolidação o usuário esclareceu “Não temos app ainda”. |
| Q11 | Permitir novas coleções e variações por arquivos com contrato comum. |
| Q12 | Validar um protótipo da Luma antes de produzir o restante. |

### Rodada 2 — Motor e recursos gráficos

| Q | Decisão |
| --- | --- |
| Q13 | Desenvolver motor próprio e retirar Open Bot Avatar depois da validação da nova solução. Reaproveitar os estados do bot. |
| Q14 | Usar Canvas 2D e TypeScript. Validar qualidade e custo no protótipo. |
| Q15 | Usar matrizes PNG transparentes de 1024 × 1024, camadas WebP transparentes inicialmente de 512 × 512, JSON e prévia completa. Avaliar a resolução no protótipo. |
| Q16 | Separar corpo, cabeça, membros, rosto, olhos, boca, bico ou focinho e adornos conforme a anatomia. Reconstruir as áreas encobertas pelas articulações. |
| Q17 | Compartilhar anatomia e movimentos por família e substituir camadas quando a variação pedir. |
| Q18 | Animar acessórios individualmente conforme a tabela abaixo. |
| Q19 | Preparar as expressões neutra, feliz, curiosa, concentrada, pensativa, preocupada, sonolenta, surpresa, comemorativa e atenta. |
| Q20 | Simular profundidade 2,5D com perspectiva entre camadas e limites de rotação para preservar a anatomia. |
| Q21 | Organizar coleção, personagens, camadas, expressões, animações, prévias e variantes em diretórios com definições próprias. |
| Q22 | Oferecer combinações oficiais de acessórios. |
| Q23 | **Escolha do usuário.** Dispensar migração de instalações em operação. Aplicar Q65 à leitura de IDs antigos. |
| Q24 | Preservar imagens próprias e geradas por IA, GIFs, recorte, enquadramento e imagens já associadas. |
| Q25 | Começar pela Luma original e priorizar avatares ainda disponíveis ao criar novos bots. |
| Q26 | Aprovar os três personagens-base e depois as variações por família. A imagem da Luma já foi aprovada. A animação ainda passa pelo marco da Q60. |

| Família | Variações e movimentos propostos para os acessórios |
| --- | --- |
| Luma, coruja | Original · Escuta, microfone acompanha a cabeça · Mestra, pingente balança · Flor, flores acompanham a cabeça · Lua, estrelas brilham · Lente, reflexo nos óculos |
| Joca, joão-de-barro | Original · Obra, capacete acompanha os saltos · Correio, bolsa balança · Chef, chapéu reage ao movimento · Broto, folhas oscilam · Festa, confetes |
| Lupi, lobo-guará | Original · Farol, lanterna acende · Trilha, chapéu acompanha a cabeça · Piloto, lentes refletem · Maré, chapéu de marinheiro se move · Neve, pompom e cachecol balançam |

### Rodada 3 — Experiência e desempenho

| Q | Decisão |
| --- | --- |
| Q27 | Galeria com prévia, família e variações ao lado das opções de gerar e enviar. |
| Q28 | **Escolha do usuário.** Exibir nome e variação. Omitir sugestões de função. |
| Q29 | Retirar os controles antigos de cor do corpo e dos olhos, forma e materiais. |
| Q30 | **Escolha do usuário.** Automatizar a expressão de repouso e dispensar o seletor manual. |
| Q31 | Variar os intervalos de respiração, piscadas, olhar, cabeça, membros e acessórios entre personagens. |
| Q32 | Seguir o cursor com olhos e cabeça, reagir ao clique e voltar suavemente ao repouso. Preservar a ação do clique e adaptar ao toque. |
| Q33 | Comemorar uma vez por conclusão bem-sucedida por 1,5 a 2 segundos. Luma salta e abre as asas, Joca salta duas vezes e Lupi abana a cauda. |
| Q34 | Diferenciar erro, autorização pendente, espera por resposta, interrupção e desconexão. Complementar os indicadores da interface. |
| Q35 | Priorizar erro ou bloqueio, autorização, trabalho, pensamento, espera, comemoração, interação e repouso, nessa ordem. Combinar movimentos compatíveis e suavizar as transições. |
| Q36 | Animação completa no editor, perfil e cabeçalho ativo. Otimizada na barra lateral e fixados, simplificada no mapa e estática no histórico. Suspender fora da tela. |
| Q37 | Relógio compartilhado. Metas em quadros por segundo de até 60 na interação, 30 em atividade, 12–15 em repouso, até 12 em miniaturas e zero fora da tela ou com o app minimizado. Medir no protótipo. |
| Q38 | Preferência global de animação completa, reduzida ou desativada. Respeitar a redução de movimento do sistema. |
| Q39 | Carregar sob demanda, compartilhar imagens decodificadas, manter estados independentes e liberar recursos sem uso. |
| Q40 | Distribuir artes, animações e definições para uso offline. |
| Q41 | Se uma camada ou a renderização falhar, mostrar a prévia completa independente da mesma variação. |
| Q42 | Disponibilizar em desenvolvimento uma página de inspeção com estados, expressões, velocidade, camadas, tamanhos, temas, simulação simultânea e métricas. |

### Rodada 4 — Arte e catálogo

| Q | Decisão |
| --- | --- |
| Q43 | Usar a prancha original como referência oficial das 18 artes e a Luma aprovada como referência de acabamento. |
| Q44 | Preservar volumes suaves, olhos brilhantes, luz consistente, sombras próprias, transparência, proporções e anatomia. Excluir texto incorporado às artes. |
| Q45 | Usar ImageGen e tratamento gráfico para reconstruir camadas. A composição em repouso deve reproduzir a arte aprovada. |
| Q46 | Versionar matrizes e referências fora do pacote distribuído. Medir o tamanho durante o protótipo. |
| Q47 | Adotar IDs permanentes independentes dos nomes, como `estacao-ipe.luma.escuta`. |
| Q48 | Descobrir e validar automaticamente definições JSON e recursos durante a construção do app. |
| Q49 | Suportar várias coleções e exibir o seletor de coleções a partir de duas. Estrear com Estação Ipê. |
| Q50 | Incluir coleções pelo desenvolvimento do app na primeira versão. |
| Q51 | Manter acessórios presentes e vinculados às articulações em todos os estados. |
| Q52 | Usar efeitos breves e discretos, como pontos, partículas e estrelas. Respeitar movimento reduzido. |
| Q53 | Manter os personagens silenciosos. |
| Q54 | Preservar os nomes oficiais da coleção, famílias e variações em todos os idiomas. Traduzir controles e textos auxiliares. |
| Q55 | **Escolha do usuário.** Registrar a identidade institucional como mudança futura independente, 2026-12-12-23, depois da coleção. |
| Q56 | Criar guia técnico e artístico com imagens, pastas, camadas, articulações, coordenadas, contrato JSON, animações, validação, exemplo completo e prompt reutilizável. |

### Rodada 5 — Entrega e aprovação

| Q | Decisão |
| --- | --- |
| Q57 | Registrar duas features. Priorizar a 2026-12-12-19 em uma branch e um PR. Reservar a 2026-12-12-23 para depois. |
| Q58 | Registrar localmente as mudanças, as decisões de ordem e este grilling. Esta etapa é documental. |
| Q59 | Seguir a sequência de doze etapas abaixo, com critérios e evidências por etapa. |
| Q60 | Aprovar o protótipo funcional da Luma antes das demais artes. Demonstrar fidelidade, articulações, piscadas, olhar, reação ao cursor, respiração, cabeça, asas, expressões, estados, comemoração e movimento reduzido. |
| Q61 | Apresentar página interativa local, imagens e vídeos para avaliação. |
| Q62 | Comparar a composição em repouso à referência com revisão visual e comparação automatizada em poses conhecidas. Conferir cores, proporções, olhos, rosto, acessórios, articulações, recortes e distorções. |
| Q63 | Medir memória, tempo de renderização, processamento e resposta da interface com 1, 10, 18, 50 e 100 avatares. |
| Q64 | Inventariar arquivos, dependências, licenças e atribuições antes da remoção. Depois da validação, retirar motor, formas, temas, renderizadores, controles, recursos e textos obsoletos e substituir a cobertura de testes correspondente. |
| Q65 | Resolver IDs antigos reconhecidos de forma determinística durante a leitura, preservando os demais dados do perfil. Incluir fixtures e backups. |
| Q66 | Manter o PR em rascunho até a autorização visual final do usuário. Cumprir o gate local, atualizar com a main, usar Auto-fix e full-ci e marcar pronto uma vez para o CI completo. Desde o PR #21, o agente faz o merge conforme a [ADR 0006](../../../docs/architecture/decisions/0006-merge-pelo-agente.md). |
| Q67 | Elaborar ADR sobre Canvas 2D, coleções, camadas, animações, plataformas, desempenho, extensão e substituição do motor. |
| Q68 | Adotar o nome interno Ipê Motion. |

#### Ordem da entrega principal

1. Especificação, arquitetura e contratos.
2. Estrutura do catálogo e processamento das artes.
3. Motor de animação por camadas.
4. Ferramenta interna de visualização.
5. Protótipo funcional da Luma.
6. Aprovação visual e de comportamento pelo usuário.
7. Produção e aprovação de Joca e Lupi originais.
8. Produção das 15 variações e aprovação por família.
9. Integração nas interfaces do aplicativo.
10. Substituição dos mascotes e retirada do motor anterior.
11. Otimização e verificações multiplataforma.
12. Documentação, aprovação final, CI e entrega.

## Fora do escopo

A 2026-12-12-23 tratará de boas-vindas, onboarding, estados vazios, carregamento, mensagens informativas, página Sobre e ilustrações institucionais. Também ficam fora da primeira versão a importação de pacotes, gestão administrativa ou remota de coleções, montagem livre de acessórios, sons próprios e exclusão de dados armazenados.

## Confirmação

Respostas do usuário de 2026-12-12, na ordem das rodadas.

1. “Q5 C” e “Restante todas opções recomendadas”.
2. “Todas recomendações, Q23não se preocupe pois não existe nenhuma instalação em funcionamento ainda”.
3. “Q28 Não quero função sugerida”, “Q30 desnecessário” e “Restante todas opções recomendadas”.
4. “Q55 Deixa isso registrado como uma mudança futura, gostei da ideia” e “restante todas opções recomendadas”.
5. “Todas recomendações”.

Em 2026-12-12, à pergunta “Você confirma esse entendimento consolidado e autoriza o encerramento do grilling para avançarmos à elaboração da especificação técnica, ADR e plano formal de implementação?”, o usuário respondeu “Confirmo”.

O grilling está encerrado. A confirmação autoriza a elaboração dos três documentos. A implementação depende da aprovação do plano. Os marcos visuais das Q26, Q60 e Q66 têm aprovações próprias.
