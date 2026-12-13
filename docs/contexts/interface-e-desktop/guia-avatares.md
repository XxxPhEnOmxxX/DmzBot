# Guia dos avatares da Estação Ipê

Como criar uma variação, uma família ou uma coleção nova para o Ipê Motion. As decisões estão na [ADR 0007](../../architecture/decisions/0007-ipe-motion.md) e na [spec](specs/2026-12-12-estacao-ipe.md).

## Onde fica cada coisa

| Caminho | Conteúdo |
| --- | --- |
| `artwork/avatars/estacao-ipe/` | Prancha, referências aprovadas e matrizes PNG de 1024 px. Não entra no app nem no contexto do Docker. |
| `src/assets/bot-avatars/estacao-ipe/` | Manifestos JSON e camadas WebP de 512 px que o app distribui. |
| `packages/phone-protocol/src/ipe-catalog.generated.ts` | Índice gerado com os IDs e nomes. Não editar à mão. |
| `packages/phone-protocol/src/ipe-avatar.ts` | Validação do ID e tabela que liga os corpos antigos aos três originais. |
| `src/lib/ipe-motion/` | Esquema dos manifestos, pose, desenho e cache de imagens. |
| `src/components/IpeAvatar.tsx` | Componente que desenha um avatar. `BotAvatar`, em `Avatar.tsx`, escolhe entre ele e a foto. |

## Identidade

O ID tem três segmentos, `colecao.familia.variacao`, em minúsculas, com números e hífen, até 40 caracteres. Exemplo: `estacao-ipe.luma.escuta`.

Um ID publicado não muda nem sai do catálogo, porque os bots gravados apontam para ele. A tabela `legacyAvatarIds` também não muda. Ela garante que um bot antigo receba sempre o mesmo avatar.

## Da arte às camadas

1. Partir de uma referência aprovada pelo usuário, com o personagem inteiro, de frente e em fundo liso.
2. Recortar cada peça que se move em um PNG RGBA de 1024 × 1024 px. Todas as peças usam o mesmo enquadramento, então empilhar os arquivos sem deslocamento refaz o personagem.
3. Reconstruir o que fica escondido atrás de cada articulação, como o rosto atrás dos olhos e o tronco sob as asas. Sem isso, o movimento abre frestas.
4. Deixar margem transparente. Nenhum pixel visível toca a borda no ponto mais alto do salto nem com o olhar no extremo.
5. Exportar cada peça em WebP sem perda (VP8L) de 512 × 512 px. O validador recusa outro formato ou tamanho.
6. Exportar `preview.webp`, a composição completa em repouso. É a imagem do histórico, do carregamento e de quando uma camada falha.

### Pedido de arte

Modelo para o gerador de imagem, sempre com a referência aprovada anexada:

> Usando a personagem da imagem de referência, sem mudar proporções, traço, paleta nem luz, desenhe apenas **[peça]**, vista de frente, completa, inclusive a parte que ficaria escondida atrás de **[peça da frente]**. Fundo transparente, sem sombra projetada, sem texto, no mesmo enquadramento e na mesma escala da referência.

A peça gerada sempre passa por ajuste manual de máscara, escala e pivô. Compare com a referência na página de desenvolvimento antes de aprovar.

## Manifestos

`collection.json` lista famílias e variações na ordem em que a galeria mostra. `<familia>/character.json` descreve a base. `<familia>/variants/<variacao>/variant.json` descreve só o que muda: uma peça com ID novo é acrescentada e uma peça com o ID de outra da base a substitui.

Exemplo real, o laço da Luma Lente:

```json
{
  "id": "bow",
  "parent": "body",
  "pivot": [0.5, 0.703125],
  "position": [0.5, 0.703125],
  "z": 15,
  "limit": 0,
  "texture": "bow.webp"
}
```

| Campo | Regra |
| --- | --- |
| `id` | Único na composição. O nome decide o movimento, conforme a tabela abaixo. |
| `parent` | Peça da qual herda o movimento. Só a raiz usa `null`, e há uma raiz por personagem. Acessório do rosto fica em `head`; o do corpo, em `body`. |
| `pivot` | Ponto da imagem em torno do qual a peça gira, de 0 a 1 nos dois eixos. |
| `position` | Onde o pivô fica no quadro. Igual ao `pivot` quando a peça foi recortada no enquadramento comum. |
| `z` | Ordem de pintura. O menor fica atrás. |
| `limit` | Giro máximo em graus, de 0 a 180. Zero impede a rotação. |
| `texture` | Arquivo WebP, relativo ao manifesto. |

## Ações

Cada família lista suas ações em `actions/`, e a variação acrescenta as dela em `variant.json`. A ação só tem efeito sobre as peças indicadas.

| Ação | Peças | Efeito |
| --- | --- | --- |
| `breathe` | raiz, `head`, `foot-*`, `wing-*`, `ear-*` | Respiração |
| `blink` | `eye-*` | Piscada |
| `look` | `head`, `eye-*` | Olhar em repouso e para o ponteiro |
| `tilt` | `head` | Inclinação da cabeça |
| `jump` | raiz | Um salto na comemoração |
| `double-jump` | raiz, `crest`, `scarf` | Dois saltos na comemoração |
| `flap` | `wing-*` | Abertura das asas |
| `wag` | `tail`, `ear-*` | Cauda e orelhas na comemoração |
| `sway` | `satchel`, `leaves`, `sailor-cap`, `pompom`, `scarf-end`, `tassel` | Balanço do acessório |
| `glow` | `light`, `stars` | Brilho |
| `shine` | `reflection` | Reflexo |
| `confetti` | `confetti-*` | Confetes na comemoração |

Os sufixos `-l` e `-r` indicam os lados e invertem o giro. Uma ação ou peça nova exige código em `src/lib/ipe-motion/pose.ts` e teste em `pose.test.ts`.

## Incluir uma variação

1. Criar `src/assets/bot-avatars/estacao-ipe/<familia>/variants/<variacao>/` com `variant.json`, as camadas e `preview.webp`. Guardar as matrizes na pasta correspondente de `artwork/`.
2. Acrescentar a variação em `collection.json`.
3. Gerar o índice e conferir:

   ```sh
   node --experimental-strip-types scripts/ipe-catalog.ts --write
   node --experimental-strip-types scripts/ipe-catalog.ts --check
   ```

   O `--check` também roda no build e falha com recurso ausente, caminho fora da coleção, ciclo entre peças, valor inválido ou índice desatualizado.
4. Ajustar os testes que contam 18 avatares e rodar:

   ```sh
   pnpm exec vitest run src/lib/ipe-motion scripts/ipe-catalog.test.ts scripts/testing/ipe-assets.test.ts shared/ipe-avatar.test.ts src/components/IpeGallery.dom.test.ts
   ```

Uma família nova segue os mesmos passos e precisa também de `character.json`, do arquivo de ações e da entrada em `collection.json`. Com duas ou mais coleções, a galeria precisa ganhar o seletor de coleções previsto na spec, que ainda não existe.

## Conferir na página de desenvolvimento

Com `pnpm exec vite`, abrir `/mascot-preview.html`. A página mostra a referência ao lado da composição, congela a pose, liga e desliga camadas, altera velocidade, expressão, atividade, olhar, tema e largura, e repete o avatar até 100 vezes com a medição de quadros. Ela fica fora do pacote distribuído.

Antes de aprovar, conferir:

- repouso igual à prévia;
- frestas e bordas cortadas nos extremos do olhar, no toque e na comemoração;
- leitura em 32 px;
- os temas Marinho e Marfim;
- movimento reduzido e desligado.
