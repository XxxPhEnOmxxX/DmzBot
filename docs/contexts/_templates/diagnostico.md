# Diagnóstico recorrente

Crie `diagnosticos/<slug>.md` no contexto apenas quando o incidente puder reaparecer ou a investigação tiver custo significativo. Vincule-o no charter e evite copiar logs brutos.

1. Identifique sintomas observáveis, impacto, versões afetadas e data da última reprodução.
2. Descreva uma reprodução local com dados sintéticos, resultado esperado e resultado observado.
3. Liste verificações de leitura na ordem de menor custo. Para cada resultado, indique que hipótese ele confirma ou descarta e quando parar.
4. Separe hipótese de causa confirmada com referências à implementação, ADR e evidência. Descreva a correção, riscos, recuperação e aprovações necessárias.
5. Ligue o teste de regressão, mudança e revisão. Se restar risco, aponte a dívida no charter e o gatilho de revisão. Atualize quando a causa ou a solução mudar.

O roteiro não autoriza executar alterações, apagar dados ou acessar serviços reais.
