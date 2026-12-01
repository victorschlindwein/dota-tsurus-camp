# Spec 08 — Simulador de Draft (Mock Draft) e Ranking

## Objetivo

Permitir que usuários autenticados simulem escolhas do Snake Draft antes do draft oficial começar, salvem sua simulação e disputem um ranking de acertos por time após o draft oficial concluir.

## Banco de Dados (`src/server/db/schema.ts` + migration)

1. Tabela `draft_simulations`:
   - `id`: `serial` primary key
   - `tournamentId`: `integer` FK -> `tournaments.id` (`onDelete: cascade`)
   - `userId`: `integer` FK -> `users.id` (`onDelete: cascade`)
   - `createdAt`: `timestamp` defaultNow not null
   - Constraint: `unique(tournamentId, userId)` (1 simulação oficial salva por usuário por torneio).
2. Tabela `draft_simulation_picks`:
   - `id`: `serial` primary key
   - `simulationId`: `integer` FK -> `draft_simulations.id` (`onDelete: cascade`)
   - `pickOrder`: `integer` not null
   - `teamId`: `integer` FK -> `teams.id`
   - `playerId`: `integer` FK -> `players.id`

## Requisitos Funcionais

1. **Modo Simulador (`/tournaments/[slug]/mock-draft`):**
   - Replica a ordem oficial de Snake Draft dos times do torneio no cliente para o usuário preencher livremente todos os slots.
   - Permite salvar/atualizar via `POST /api/tournaments/[slug]/mock-draft` **somente enquanto o draft oficial não iniciou** (`draftSession.status === "PENDING"` ou inexistente). Após o início do draft oficial, o endpoint retorna `409 Conflict`.
2. **Cálculo e Ranking de Acertos (`GET /api/tournaments/[slug]/mock-draft/ranking`):**
   - Compara os pares `(teamId, playerId)` salvos em `draft_simulation_picks` com os pares reais de `draft_picks` do torneio (acerto = jogador caiu no mesmo time previsto).
   - Ordenação: `exactTeamMatches DESC`, `simulation.createdAt ASC` (quem salvou a simulação antes vence o desempate; empate exato mantém mesma posição).
