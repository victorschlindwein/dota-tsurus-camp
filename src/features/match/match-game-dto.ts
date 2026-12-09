/**
 * Mapeamento de linhas de `match_games` para os DTOs de §3.5.
 * O DTO público nunca carrega senha da sala, logs ou erros brutos.
 */
import type {
  matchGameCommands,
  matchGameLogs,
  matchGames,
} from "../../server/db/schema.ts";
import {
  computeNextGame,
  deriveGameAdminAlert,
} from "./match-schedule-engine.ts";
import type { MatchGameLogLevel, MatchStatus } from "../../types/domain.ts";
import type {
  MatchGameAdminDTO,
  MatchGameCommandDTO,
  MatchGameLogDTO,
  MatchGamePublicDTO,
  MatchNextGameDTO,
} from "../../types/realtime.ts";

export type MatchGameRow = typeof matchGames.$inferSelect;
export type MatchGameLogRow = typeof matchGameLogs.$inferSelect;
export type MatchGameCommandRow = typeof matchGameCommands.$inferSelect;

function epoch(value: Date | null): number | null {
  return value ? value.getTime() : null;
}

export interface GameDtoContext {
  now: number;
  leadMinutes: number;
  seriesBotEnabled: boolean;
}

export function toMatchGamePublicDTO(
  row: MatchGameRow,
  seriesRows: ReadonlyArray<MatchGameRow>,
  ctx: GameDtoContext,
): MatchGamePublicDTO {
  return {
    id: row.id,
    matchId: row.matchId,
    gameNumber: row.gameNumber,
    status: row.status,
    statusReason: row.statusReason,
    scheduledAt: epoch(row.scheduledAt),
    scheduleMode: row.scheduleMode,
    teamALobbySide: row.teamALobbySide,
    lobbyMembers: row.lobbyMembers ?? null,
    pdgTeamA: row.pdgTeamAAt !== null,
    pdgTeamB: row.pdgTeamBAt !== null,
    countdownEndsAt: epoch(row.countdownEndsAt),
    walkoverDeadlineAt: epoch(row.walkoverDeadlineAt),
    isWalkover: row.isWalkover,
    dotaMatchId: row.dotaMatchId,
    radiantTeamId: row.radiantTeamId,
    winnerTeamId: row.winnerTeamId,
    durationSeconds: row.durationSeconds,
    killsTeamA: row.killsTeamA,
    killsTeamB: row.killsTeamB,
    resultSource: row.resultSource,
    statsStatus: row.statsStatus,
    adminAlert: deriveGameAdminAlert(
      {
        gameNumber: row.gameNumber,
        status: row.status,
        statusReason: row.statusReason,
        scheduledAt: epoch(row.scheduledAt),
        lobbyRequestedAt: epoch(row.lobbyRequestedAt),
        noShowAlertedAt: epoch(row.noShowAlertedAt),
        botEnabled: row.botEnabled,
      },
      seriesRows,
      ctx,
    ),
    updatedAt: row.updatedAt.getTime(),
  };
}

export function toMatchGameLogDTO(row: MatchGameLogRow): MatchGameLogDTO {
  return {
    id: row.id,
    level: row.level as MatchGameLogLevel,
    code: row.code,
    message: row.message,
    steamId64: row.steamId64,
    createdAt: row.createdAt.getTime(),
  };
}

export function toMatchGameCommandDTO(
  row: MatchGameCommandRow,
): MatchGameCommandDTO {
  return {
    id: row.id,
    command: row.command,
    payload: row.payload ?? null,
    createdAt: row.createdAt.getTime(),
  };
}

export function toMatchGameAdminDTO(
  row: MatchGameRow,
  seriesRows: ReadonlyArray<MatchGameRow>,
  ctx: GameDtoContext,
  logs: ReadonlyArray<MatchGameLogRow>,
  pendingCommands: ReadonlyArray<MatchGameCommandRow>,
): MatchGameAdminDTO {
  return {
    ...toMatchGamePublicDTO(row, seriesRows, ctx),
    lobbyName: row.lobbyName,
    lobbyPassword: row.lobbyPassword,
    observationContinuous: row.observationContinuous,
    observationBrokenReason: row.observationBrokenReason,
    lastErrorCode: row.lastErrorCode,
    lastErrorMessage: row.lastErrorMessage,
    botAccountId: row.botAccountId,
    claimAttempt: row.claimAttempt,
    logs: logs.map(toMatchGameLogDTO),
    pendingCommands: pendingCommands.map(toMatchGameCommandDTO),
  };
}

/** `games` + `nextGame` de uma série a partir das linhas (ordenadas por número). */
export function buildSeriesGamesView(
  seriesRows: ReadonlyArray<MatchGameRow>,
  matchStatus: MatchStatus,
  ctx: GameDtoContext,
): { games: MatchGamePublicDTO[]; nextGame: MatchNextGameDTO | null } {
  const sorted = [...seriesRows].sort((a, b) => a.gameNumber - b.gameNumber);
  const games = sorted.map((r) => toMatchGamePublicDTO(r, sorted, ctx));
  return { games, nextGame: computeNextGame(games, matchStatus) };
}
