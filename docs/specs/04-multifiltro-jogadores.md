# Spec 04 — Multi-filtro de Jogadores no Draft e Pool

## Objetivo

Permitir filtrar jogadores simultaneamente por múltiplas posições (`POS_1` a `POS_5`), status de disponibilidade e busca textual na listagem de jogadores e na sala de Snake Draft.

## Requisitos Funcionais

1. **Seleção Múltipla de Posições:** Chips clicáveis (`POS_1`, `POS_2`, `POS_3`, `POS_4`, `POS_5`) permitindo marcar 1 ou mais posições simultaneamente.
2. **Modo de Combinação (`OR` / `AND`):** Toggle simples entre "Qualquer uma das posições (OR)" (padrão) e "Todas as posições selecionadas (AND)".
3. **Filtros Combinados:** Busca por nickname/nome (case-insensitive) + checkbox "Apenas disponíveis" (não draftados na sessão ativa).
4. **Reset Rápido:** Botão "Limpar filtros" visível sempre que houver filtro ativo, exibindo contador `Exibindo X de Y jogadores`.

## Arquitetura & Arquivos

- `src/features/players/player-filters.ts`: função pura `filterPlayers(players, criteria)` testável unitariamente.
- `src/features/players/components/player-filter-bar.tsx`: componente reutilizável na aba de jogadores e no painel do draft.
- `src/features/players/player-filters.test.ts`: testes cobrindo OR, AND, busca textual, disponibilidade e combinação.
