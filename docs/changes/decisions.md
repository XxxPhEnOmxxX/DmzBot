# Decisões de ordem e delegações

Registro datado das decisões do usuário que não cabem numa linha do [índice](README.md): ordem da fila, delegações temporárias de autonomia, marcações em lote e dispensas. Entradas mais recentes no fim; nada é editado depois de registrado, só encerrado por entrada nova.

## Formato

```markdown
## AAAA-MM-DD — título curto

- **Citação:** “palavras literais do usuário”.
- **Escopo:** mudanças, trilhas ou ações cobertas.
- **Validade:** até quando vale (fim do escopo, data ou revogação).
- **Efeito:** o que muda no fluxo enquanto vale.
```

Uma delegação expira quando o escopo termina. Marcar mudanças como `verificada` em lote exige entrada com citação; dispensa de teste não equivale a teste aprovado.

## Entradas

## 2026-12-09 — Ordem das mudanças de licença e charters

- **Citação:** “Antes a mudança 01”.
- **Escopo:** 2026-12-09-01 antes de 2026-12-09-03.
- **Validade:** até a entrega de 2026-12-09-01.
- **Efeito:** a 01 foi executada antes do registro e da execução dos charters.

## 2026-12-09 — Subagentes para análise

- **Citação:** “Utilize sub agentes sonnet 5.5 medium para analise”.
- **Escopo:** análises e revisões de qualquer mudança: levantamento de código, revisão de diff, mapeamento de áreas.
- **Validade:** até revogação.
- **Efeito:** o agente pode usar subagentes Sonnet 5.5 com esforço médio, só para leitura e análise, sem aprovação a cada uso. Subagentes não alteram arquivos nem fazem commits.
