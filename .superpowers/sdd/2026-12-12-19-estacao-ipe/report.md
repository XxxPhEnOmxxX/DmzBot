# Relatório — 2026-12-12-19, avatares da Estação Ipê

## O que mudou

- **Personagens.** Os bots usam 18 avatares, seis da Luma, seis do Joca e seis do Lupi, no lugar dos mascotes anteriores. As artes vão no app e funcionam sem internet.
- **Movimento.** O Ipê Motion desenha cada avatar por camadas. Ele respira, pisca, olha para o ponteiro, reage ao toque e mostra trabalho, espera, erro e comemoração a partir dos eventos da conversa.
- **Escolha.** A galeria fica na edição do avatar, por família e variação. Um bot novo recebe o avatar menos usado, e o padrão de novos bots pode fixar um. Foto, GIF e imagem gerada continuam disponíveis, e tirar a imagem devolve o mesmo personagem.
- **Configuração.** O movimento pode ser completo, reduzido ou desligado em cada navegador ou app. A redução de movimento do sistema também vale.
- **Bots antigos.** Cada corpo anterior corresponde sempre ao mesmo personagem. Nenhum dado gravado é convertido.
- **Retirada.** Saíram 64 arquivos do motor e do catálogo anteriores e mais os dois de `composer-focus`, com aprovação nominal do usuário. O cursor plano permanece nas telas institucionais até a 2026-12-12-23.

Para criar um avatar, siga o [guia](../../../docs/contexts/interface-e-desktop/guia-avatares.md).

## Medidas

Todas as metas da spec foram atendidas. Com 100 avatares na tela, o repouso ficou em 14,7 FPS e a atividade em 27,3 FPS, com 3,8 ms e 3,4 ms de cálculo e desenho por quadro no p95. A tabela completa, o ambiente e as plataformas estão no [ledger](ledger.md).

## Testes

- `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `ipe-catalog.ts --check` e `build-app-host.ts --check`: aprovados com a main `2cbbb4dbf7` integrada.
- Windows, arquivos de teste tocados e guardas, 67 arquivos: 1.763 testes passaram, 101 foram pulados e 2 falharam. As duas falhas, em `server/index-8.test.ts`, esperam a saudação em inglês e também ocorrem na main nesta máquina.
- Windows, `pnpm test:electron`: 2.627 passaram, 63 foram pulados e 4 falharam porque o Windows nega criar links simbólicos (`EPERM`).
- Windows, `pnpm test:packaged-server`: aprovado.
- Revisão do diff completo feita pelo próprio agente, sem revisor independente.
- A primeira execução do CI completo, em `d21dbf2603`, achou o que a seleção local e a revisão não viram. Um bot instalado pela biblioteca da organização, de um pacote sem avatar, nascia com a aparência carimbada como alterada. Corrigido em `server/package-import.ts`, sem efeito visível hoje, porque a atualização não usa esse carimbo. Os outros três testes comparavam o registro inteiro e receberam o `avatarId`. Sem esse campo, os goldens anteriores passam byte a byte, então ele é a única diferença gravada.

## Não provado

- Telefone real. A web móvel foi conferida por emulação a 390 px.
- Instalador do Windows. O Electron foi testado sem empacotar.
- Geração de avatar por IA na tela. Esse caminho tem testes com provedor falso.

## Autorização final

Em 13/12/2026, o usuário respondeu “Autorizo” ao pedido de apagar `src/lib/composer-focus.ts` e o teste dele, que ficaram sem uso, marcar o PR #20 como pronto e fazer o merge com o CI verde.
