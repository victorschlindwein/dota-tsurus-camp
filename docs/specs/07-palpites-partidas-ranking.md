# Spec 07 — Palpites de Partidas (Bolão) e Ranking de Acertadores

## Objetivo

Substituir as enquetes externas permitindo que usuários autenticados votem no time vencedor de cada partida antes do início do jogo e acompanhem o ranking de maiores acertadores.

## Banco de Dados (`src/server/db/schema.ts` + migration)

Tabela `match_predictions`:

- `id`: `serial` primary key
- `tournamentId`: `integer` FK -> `tournaments.id` (`onDelete: cascade`)
- `matchId`: `integer` FK -> `matches.id` (`onDelete: cascade`)
- `userId`: `integer` FK -> `users.id` (`onDelete: cascade`)
- `predictedWinnerTeamId`: `integer` FK -> `teams.id`
- `createdAt`: `timestamp` defaultNow not null
- Constraint: `unique(matchId, userId)`

## Requisitos Funcionais

1. **Registro e Trava de Palpite (`POST /api/tournaments/[slug]/matches/[matchId]/predict`):**
   - Exige `requireAuth()`.
   - **Trava obrigatória:** Só permite criar ou alterar o palpite enquanto `match.status === "SCHEDULED"` (e `match.winnerTeamId === null`). Retorna `409 Conflict` se a partida já iniciou ou encerrou.
   - Ao inserir/atualizar, grava `createdAt = now()` para refletir o momento exato da última escolha para critério de desempate.
2. **Transparência de Votos:**
   - Exibir percentual de votos por time e lista de quem votou em cada lado na página/modal da partida.
3. **Ranking de Acertadores (`GET /api/tournaments/[slug]/predictions/ranking`):**
   - Calculado via agregação SQL cruzando `match_predictions` com `matches` finalizadas (`winnerTeamId IS NOT NULL`).
   - Ordenação: `correctPredictions DESC`, `lastCorrectVoteAt ASC` (quem votou antes fica na frente; persistindo empate exato, exibir mesma posição).
