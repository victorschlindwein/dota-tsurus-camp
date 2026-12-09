import "server-only";

/**
 * Núcleo transacional do resultado de séries (Spec 09 §6.2).
 *
 * Sem autenticação: quem chama (Server Actions do admin, endpoint interno
 * `game-sync`) faz a checagem de acesso, abre a transação, monta o evento SSE e
 * revalida as páginas. As regras ficam no motor puro `match-series-engine.ts`;
 * aqui só se carrega o estado e se persiste o resultado.
 */
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { DbExecutor } from "@/server/db/client";
import {
  matchGameCommands,
  matchGameLogs,
  matchGames,
  matches,
  tournaments,
} from "@/server/db/schema";
import {
  getTournamentMatchesPublic,
  getTournamentTeamsPublic,
  recordTournamentEventInTx,
} from "@/server/realtime/snapshot-builder";
import { computeGroupStandings } from "@/features/tournament/standings-engine";
import {
  computeMatchResultMutation,
  computeMatchRevertMutation,
  computeSetMatchLive,
  planRevertGameWalkover,
  planSeriesFromGames,
  type MatchMutationFailure,
  type MatchResultInput,
  type RevertGameWalkoverMode,
  type RevertGameWalkoverSuccess,
  type SeriesApplySuccess,
  type SeriesBotCommand,
  type SeriesGame,
  type SeriesGamePatch,
} from "./match-series-engine";
import type { MatchGameResultSource, TournamentStatus } from "@/types/domain";
import type {
  MatchDTO,
  MatchGamePublicDTO,
  TournamentLiveEvent,
} from "@/types/realtime";

export interface CoreTournamentRef {
  id: string;
  slug: string;
  status: TournamentStatus;
}

export interface MatchCoreSuccess {
  ok: true;
  tournament: CoreTournamentRef;
  updatedMatches: MatchDTO[];
  tournamentStatus: TournamentStatus;
}

export type MatchCoreOutcome = MatchCoreSuccess | MatchMutationFailure;

const TOURNAMENT_NOT_FOUND: MatchMutationFailure = {
  ok: false,
  code: "NOT_FOUND",
  error: "Campeonato não encontrado.",
};

// ---------------------------------------------------------------------------
// Persistência compartilhada
// ---------------------------------------------------------------------------

async function loadTournamentRef(
  executor: DbExecutor,
  tournamentId: string,
): Promise<CoreTournamentRef | null> {
  const [t] = await executor
    .select({
      id: tournaments.id,
      slug: tournaments.slug,
      status: tournaments.status,
    })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .limit(1);
  return t ? { id: t.id, slug: t.slug, status: t.status } : null;
}

/** Grava as partidas alteradas (resultado, cascata dos playoffs ou placar parcial). */
export async function persistUpdatedMatchesInTx(
  executor: DbExecutor,
  updatedMatches: ReadonlyArray<MatchDTO>,
): Promise<void> {
  for (const m of updatedMatches) {
    await executor
      .update(matches)
      .set({
        teamAId: m.teamAId,
        teamBId: m.teamBId,
        scoreTeamA: m.scoreTeamA,
        scoreTeamB: m.scoreTeamB,
        killsTeamA: m.killsTeamA,
        killsTeamB: m.killsTeamB,
        isWalkover: m.isWalkover,
        winnerTeamId: m.winnerTeamId,
        loserTeamId: m.loserTeamId,
        status: m.status,
        finishedAt: m.finishedAt,
      })
      .where(eq(matches.id, m.id));
  }
}

async function persistTournamentStatus(
  executor: DbExecutor,
  tournamentId: string,
  status: TournamentStatus,
  now: number,
): Promise<void> {
  await executor
    .update(tournaments)
    .set({ status, updatedAt: now })
    .where(eq(tournaments.id, tournamentId));
}

/** Monta e grava o evento `match_updated` (com standings recalculados). */
export async function buildMatchUpdatedEventInTx(
  executor: DbExecutor,
  tournamentId: string,
  updatedMatches: MatchDTO[],
  tournamentStatus: TournamentStatus,
  now: number,
): Promise<TournamentLiveEvent> {
  const publicTeams = await getTournamentTeamsPublic(
    tournamentId,
    undefined,
    executor,
  );
  const allMatches = await getTournamentMatchesPublic(tournamentId, executor);
  const { standings, hasUnresolvedTie } = computeGroupStandings(
    publicTeams.map((tm) => ({ id: tm.id, name: tm.name, tag: tm.tag })),
    allMatches,
  );
  // Relê do banco: o DTO emitido traz `games`/`nextGame` já atualizados.
  const freshById = new Map(allMatches.map((m) => [m.id, m]));
  const freshUpdated = updatedMatches.map((m) => freshById.get(m.id) ?? m);

  return recordTournamentEventInTx(
    executor,
    tournamentId,
    {
      type: "match_updated",
      updatedMatches: freshUpdated,
      standings,
      hasUnresolvedTie,
      tournamentStatus,
    },
    now,
  );
}

type MatchGameRow = typeof matchGames.$inferSelect;

function toEpoch(value: Date | null): number | null {
  return value ? value.getTime() : null;
}

export function toSeriesGame(row: MatchGameRow): SeriesGame {
  return {
    id: row.id,
    matchId: row.matchId,
    gameNumber: row.gameNumber,
    status: row.status,
    statusReason: row.statusReason,
    scheduleMode: row.scheduleMode,
    scheduledAt: toEpoch(row.scheduledAt),
    lobbyRequestedAt: toEpoch(row.lobbyRequestedAt),
    botEnabled: row.botEnabled,
    hasLobby: row.lobbyId !== null,
    winnerTeamId: row.winnerTeamId,
    isWalkover: row.isWalkover,
    killsTeamA: row.killsTeamA,
    killsTeamB: row.killsTeamB,
    endedAt: toEpoch(row.endedAt),
    seriesAppliedAt: toEpoch(row.seriesAppliedAt),
    version: row.version,
  };
}

const RESET_LOBBY_FIELDS = {
  botAccountId: null,
  rosterSnapshot: null,
  lobbyId: null,
  lobbyName: null,
  lobbyPassword: null,
  lobbyMembers: null,
  pdgTeamAAt: null,
  pdgTeamBAt: null,
  countdownEndsAt: null,
  lobbyCreatedAt: null,
  walkoverDeadlineAt: null,
  observationContinuous: false,
  observationBrokenReason: null,
  readyAt: null,
  launchedAt: null,
  noShowAlertedAt: null,
  lastErrorCode: null,
  lastErrorMessage: null,
} satisfies Partial<typeof matchGames.$inferInsert>;

const CLEAR_RESULT_FIELDS = {
  winnerTeamId: null,
  isWalkover: false,
  killsTeamA: null,
  killsTeamB: null,
  durationSeconds: null,
  endedAt: null,
  resultSource: null,
  radiantTeamId: null,
  radiantWin: null,
  lobbyOutcome: null,
  dotaMatchId: null,
  statsStatus: "NONE",
  statsAttempts: 0,
  statsNextAttemptAt: null,
  statsFetchedAt: null,
  seriesAppliedAt: null,
} satisfies Partial<typeof matchGames.$inferInsert>;

/**
 * Persiste patches de `match_games`. Patches que só marcam `series_applied_at`
 * não incrementam `version` nem `updated_at` (coluna exclusiva do site; evita
 * conflito de lock otimista com o bot).
 */
/**
 * O bot alterou o jogo entre a leitura e a escrita do site (lock otimista).
 * Lançado dentro da transação para desfazê-la por inteiro.
 */
export class GameVersionConflictError extends Error {
  readonly code = "GAME_VERSION_CONFLICT";
  constructor(readonly gameId: string) {
    super(
      `O jogo ${gameId} foi alterado pelo bot durante a operação. Tente de novo.`,
    );
    this.name = "GameVersionConflictError";
  }
}

export async function persistGamePatchesInTx(
  executor: DbExecutor,
  patches: ReadonlyArray<SeriesGamePatch>,
  now: number,
  /** Versões lidas (com `FOR UPDATE`): o UPDATE exige `version = esperado`. */
  expectedVersions?: ReadonlyMap<string, number>,
): Promise<void> {
  const nowDate = new Date(now);
  for (const p of patches) {
    const set: Partial<typeof matchGames.$inferInsert> = {};
    if (p.resetLobby) Object.assign(set, RESET_LOBBY_FIELDS);
    if (p.clearResult) Object.assign(set, CLEAR_RESULT_FIELDS);
    if (p.status !== undefined) set.status = p.status;
    if (p.statusReason !== undefined) set.statusReason = p.statusReason;
    if (p.scheduledAt !== undefined) {
      set.scheduledAt = p.scheduledAt === null ? null : new Date(p.scheduledAt);
    }
    if (p.scheduleMode !== undefined) set.scheduleMode = p.scheduleMode;
    if (p.botEnabled !== undefined) set.botEnabled = p.botEnabled;
    if (p.lobbyRequestedAt !== undefined) {
      set.lobbyRequestedAt =
        p.lobbyRequestedAt === null ? null : new Date(p.lobbyRequestedAt);
    }
    if (p.seriesAppliedAt !== undefined) {
      set.seriesAppliedAt = new Date(p.seriesAppliedAt);
    }

    const keys = Object.keys(set);
    if (keys.length === 0) continue;
    const onlySeriesApplied =
      keys.length === 1 && keys[0] === "seriesAppliedAt";

    const expected = expectedVersions?.get(p.gameId);
    const updated = await executor
      .update(matchGames)
      .set(
        onlySeriesApplied
          ? set
          : {
              ...set,
              version: sql`${matchGames.version} + 1`,
              updatedAt: nowDate,
            },
      )
      .where(
        expected === undefined
          ? eq(matchGames.id, p.gameId)
          : and(eq(matchGames.id, p.gameId), eq(matchGames.version, expected)),
      )
      .returning({ id: matchGames.id });
    if (updated.length === 0) throw new GameVersionConflictError(p.gameId);
  }
}

/** Mapa `gameId → version` dos jogos lidos com lock. */
export function versionsOf(
  games: ReadonlyArray<SeriesGame>,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const g of games) if (g.version !== undefined) map.set(g.id, g.version);
  return map;
}

export async function insertBotCommandsInTx(
  executor: DbExecutor,
  commands: ReadonlyArray<SeriesBotCommand>,
  requestedBy: string | null = null,
): Promise<void> {
  if (commands.length === 0) return;
  await executor.insert(matchGameCommands).values(
    commands.map((c) => ({
      gameId: c.gameId,
      command: c.command,
      requestedBy,
    })),
  );
}

// ---------------------------------------------------------------------------
// Resultado / reversão / ao vivo da série (extração das Server Actions)
// ---------------------------------------------------------------------------

/** Corpo transacional de `recordMatchResultAction`, sem auth. */
export async function applyMatchResultInTx(
  tx: DbExecutor,
  input: MatchResultInput & { tournamentId: string },
  now: number,
): Promise<MatchCoreOutcome> {
  const t = await loadTournamentRef(tx, input.tournamentId);
  if (!t) return TOURNAMENT_NOT_FOUND;

  const allMatches = await getTournamentMatchesPublic(t.id, tx);
  const outcome = computeMatchResultMutation(t.status, allMatches, input, now);
  if (!outcome.ok) return outcome;

  await persistUpdatedMatchesInTx(tx, outcome.updatedMatches);
  if (outcome.writesTournamentStatus) {
    await persistTournamentStatus(tx, t.id, outcome.tournamentStatus, now);
  }

  return {
    ok: true,
    tournament: t,
    updatedMatches: outcome.updatedMatches,
    tournamentStatus: outcome.tournamentStatus,
  };
}

/** Corpo transacional de `adminRevertMatchAction`, sem auth. */
export async function revertMatchResultInTx(
  tx: DbExecutor,
  input: { tournamentId: string; matchId: string; confirmCascade: boolean },
  now: number,
): Promise<MatchCoreOutcome> {
  const t = await loadTournamentRef(tx, input.tournamentId);
  if (!t) return TOURNAMENT_NOT_FOUND;

  const allMatches = await getTournamentMatchesPublic(t.id, tx);
  const outcome = computeMatchRevertMutation(t.status, allMatches, input);
  if (!outcome.ok) return outcome;

  await persistUpdatedMatchesInTx(tx, outcome.updatedMatches);
  if (outcome.writesTournamentStatus) {
    await persistTournamentStatus(tx, t.id, outcome.tournamentStatus, now);
  }

  return {
    ok: true,
    tournament: t,
    updatedMatches: outcome.updatedMatches,
    tournamentStatus: outcome.tournamentStatus,
  };
}

/** Corpo transacional de `setMatchLiveAction`, sem auth. */
export async function setMatchLiveInTx(
  tx: DbExecutor,
  input: { tournamentId: string; matchId: string; isLive: boolean },
): Promise<MatchCoreOutcome> {
  const t = await loadTournamentRef(tx, input.tournamentId);
  if (!t) return TOURNAMENT_NOT_FOUND;

  const allMatches = await getTournamentMatchesPublic(t.id, tx);
  const outcome = computeSetMatchLive(
    allMatches.find((m) => m.id === input.matchId),
    input.isLive,
  );
  if (!outcome.ok) return outcome;

  await tx
    .update(matches)
    .set({ status: outcome.match.status })
    .where(eq(matches.id, outcome.match.id));

  return {
    ok: true,
    tournament: t,
    updatedMatches: [outcome.match],
    tournamentStatus: t.status,
  };
}

// ---------------------------------------------------------------------------
// Série a partir dos jogos (§6.2) e desfazer W.O. (§6.3)
// ---------------------------------------------------------------------------

interface LoadedSeriesState {
  tournament: CoreTournamentRef;
  matches: MatchDTO[];
  games: SeriesGame[];
  seriesBotEnabled: boolean;
}

/**
 * Carrega o estado da série com lock da linha da partida (`FOR UPDATE`), para
 * que chamadas concorrentes do `game-sync` sejam serializadas.
 */
async function loadSeriesStateInTx(
  tx: DbExecutor,
  matchId: string,
): Promise<LoadedSeriesState | null> {
  const [locked] = await tx
    .select({
      id: matches.id,
      tournamentId: matches.tournamentId,
      botEnabled: matches.botEnabled,
    })
    .from(matches)
    .where(eq(matches.id, matchId))
    .for("update")
    .limit(1);
  if (!locked) return null;

  const tournament = await loadTournamentRef(tx, locked.tournamentId);
  if (!tournament) return null;

  const allMatches = await getTournamentMatchesPublic(tournament.id, tx);
  // Ordem de lock: série (acima) → jogos. O claim do bot usa SKIP LOCKED e
  // pula estas linhas enquanto a transação do site estiver aberta.
  const games = await loadSeriesGamesInTx(tx, matchId);

  return {
    tournament,
    matches: allMatches,
    games,
    seriesBotEnabled: locked.botEnabled,
  };
}

export type ApplySeriesCoreOutcome =
  | (SeriesApplySuccess & { tournament: CoreTournamentRef })
  | MatchMutationFailure;

/**
 * `applySeriesFromGames` (§6.2): recalcula placar, kills, W.O. e status da série
 * a partir dos jogos `FINISHED`; cancela jogos não necessários, reabre os que
 * voltaram a ser necessários e ativa o próximo jogo conforme o modo (§7).
 * Idempotente. Não emite eventos: use `result.seriesChanged`/`updatedMatches`.
 */
export async function applySeriesFromGames(
  tx: DbExecutor,
  matchId: string,
  now: number,
  options: { confirmCascade?: boolean; requestedBy?: string | null } = {},
): Promise<ApplySeriesCoreOutcome> {
  const state = await loadSeriesStateInTx(tx, matchId);
  if (!state) {
    return { ok: false, code: "NOT_FOUND", error: "Partida não encontrada." };
  }

  const plan = planSeriesFromGames(
    {
      tournamentStatus: state.tournament.status,
      matches: state.matches,
      games: state.games,
    },
    matchId,
    now,
    {
      confirmCascade: options.confirmCascade ?? false,
      seriesBotEnabled: state.seriesBotEnabled,
    },
  );
  if (!plan.ok) return plan;

  await persistUpdatedMatchesInTx(tx, plan.updatedMatches);
  if (plan.writesTournamentStatus) {
    await persistTournamentStatus(
      tx,
      state.tournament.id,
      plan.tournamentStatus,
      now,
    );
  }
  await persistGamePatchesInTx(
    tx,
    plan.gamePatches,
    now,
    versionsOf(state.games),
  );
  await insertBotCommandsInTx(tx, plan.commands, options.requestedBy ?? null);

  return { ...plan, tournament: state.tournament };
}

export type RevertGameWalkoverCoreOutcome =
  | (RevertGameWalkoverSuccess & { tournament: CoreTournamentRef })
  | MatchMutationFailure;

/**
 * Regras transacionais de "Desfazer W.O." de um jogo (§6.3). A Server Action
 * (`revertGameWalkoverAction`, B3) só acrescenta auth, Zod, evento e wake.
 */
export async function revertGameWalkoverInTx(
  tx: DbExecutor,
  input: {
    gameId: string;
    mode: RevertGameWalkoverMode;
    confirmCascade: boolean;
    requestedBy?: string | null;
  },
  now: number,
): Promise<RevertGameWalkoverCoreOutcome> {
  const [gameRow] = await tx
    .select({ matchId: matchGames.matchId })
    .from(matchGames)
    .where(eq(matchGames.id, input.gameId))
    .limit(1);
  if (!gameRow) {
    return { ok: false, code: "NOT_FOUND", error: "Jogo não encontrado." };
  }

  const state = await loadSeriesStateInTx(tx, gameRow.matchId);
  if (!state) {
    return { ok: false, code: "NOT_FOUND", error: "Partida não encontrada." };
  }

  const plan = planRevertGameWalkover(
    {
      tournamentStatus: state.tournament.status,
      matches: state.matches,
      games: state.games,
    },
    input,
    now,
  );
  if (!plan.ok) return plan;

  await persistUpdatedMatchesInTx(tx, plan.updatedMatches);
  if (plan.writesTournamentStatus) {
    await persistTournamentStatus(
      tx,
      state.tournament.id,
      plan.tournamentStatus,
      now,
    );
  }
  await persistGamePatchesInTx(
    tx,
    plan.gamePatches,
    now,
    versionsOf(state.games),
  );
  await insertBotCommandsInTx(tx, plan.commands, input.requestedBy ?? null);
  await tx.insert(matchGameLogs).values({
    gameId: input.gameId,
    level: "INFO",
    code: "WO_REVERTED",
    message:
      input.mode === "REPLAY"
        ? "W.O. desfeito pelo admin: jogo será rejogado."
        : "W.O. desfeito pelo admin: jogo anulado.",
    createdAt: new Date(now),
  });

  return { ...plan, tournament: state.tournament };
}

// ---------------------------------------------------------------------------
// Jogos: evento SSE, lançamento manual e sincronização do bot (B3/B4)
// ---------------------------------------------------------------------------

export interface GameContext {
  game: MatchGameRow;
  tournament: CoreTournamentRef;
  match: typeof matches.$inferSelect;
}

/**
 * Carrega jogo + série + campeonato. Ordem de lock: série (`matches`) e depois o
 * jogo — a mesma de `applySeriesFromGames`/`revertGameWalkoverInTx`.
 */
export async function loadGameContextInTx(
  tx: DbExecutor,
  gameId: string,
): Promise<GameContext | null> {
  const [ref] = await tx
    .select({ matchId: matchGames.matchId })
    .from(matchGames)
    .where(eq(matchGames.id, gameId))
    .limit(1);
  if (!ref) return null;
  const [match] = await tx
    .select()
    .from(matches)
    .where(eq(matches.id, ref.matchId))
    .for("update")
    .limit(1);
  const [game] = await tx
    .select()
    .from(matchGames)
    .where(eq(matchGames.id, gameId))
    .for("update")
    .limit(1);
  if (!match || !game) return null;
  const tournament = await loadTournamentRef(tx, game.tournamentId);
  if (!tournament) return null;
  return { game, tournament, match };
}

/** Lê a série (DTO público, com `games`) e o jogo atualizados dentro da transação. */
export async function readGameAndMatchDtoInTx(
  tx: DbExecutor,
  tournamentId: string,
  matchId: string,
  gameId: string,
): Promise<{ match: MatchDTO; game: MatchGamePublicDTO } | null> {
  const all = await getTournamentMatchesPublic(tournamentId, tx);
  const match = all.find((m) => m.id === matchId);
  const game = match?.games?.find((g) => g.id === gameId);
  return match && game ? { match, game } : null;
}

/** Grava o evento `match_game_updated` com o jogo e a série atualizados. */
export async function buildMatchGameUpdatedEventInTx(
  tx: DbExecutor,
  tournamentId: string,
  matchId: string,
  gameId: string,
  now: number,
): Promise<TournamentLiveEvent | null> {
  const fresh = await readGameAndMatchDtoInTx(
    tx,
    tournamentId,
    matchId,
    gameId,
  );
  if (!fresh) return null;
  return recordTournamentEventInTx(
    tx,
    tournamentId,
    { type: "match_game_updated", game: fresh.game, match: fresh.match },
    now,
  );
}

export async function insertGameLogInTx(
  tx: DbExecutor,
  entry: {
    gameId: string;
    level: "INFO" | "WARN" | "ERROR";
    code: string;
    message: string;
  },
  now: number,
): Promise<void> {
  await tx.insert(matchGameLogs).values({ ...entry, createdAt: new Date(now) });
}

/** Comandos ainda não consumidos de um jogo. */
export async function hasPendingCommandInTx(
  tx: DbExecutor,
  gameId: string,
  command: "CANCEL" | "FORCE_START" | "REINVITE" | "FETCH_RESULT",
): Promise<boolean> {
  const [row] = await tx
    .select({ id: matchGameCommands.id })
    .from(matchGameCommands)
    .where(
      and(
        eq(matchGameCommands.gameId, gameId),
        eq(matchGameCommands.command, command),
        isNull(matchGameCommands.consumedAt),
      ),
    )
    .orderBy(desc(matchGameCommands.createdAt))
    .limit(1);
  return Boolean(row);
}

const ACTIVE_LOBBY_STATUSES = new Set<MatchGameRow["status"]>([
  "CREATING_LOBBY",
  "WAITING_PLAYERS",
  "WAITING_PDG",
  "COUNTDOWN",
  "IN_PROGRESS",
]);

export type GameSeriesCoreOutcome =
  | {
      ok: true;
      tournament: CoreTournamentRef;
      matchId: string;
      series: SeriesApplySuccess;
    }
  | MatchMutationFailure;

/**
 * Lançamento manual do resultado de um jogo (inclui W.O. manual do jogo):
 * `FINISHED` + `ADMIN_MANUAL`, `CANCEL` se houver sala, e recálculo da série.
 */
export async function recordGameResultInTx(
  tx: DbExecutor,
  input: {
    gameId: string;
    winnerTeamId: string;
    isWalkover: boolean;
    killsTeamA: number;
    killsTeamB: number;
    durationSeconds?: number | null;
    confirmCascade: boolean;
    requestedBy?: string | null;
  },
  now: number,
): Promise<GameSeriesCoreOutcome> {
  const ctx = await loadGameContextInTx(tx, input.gameId);
  if (!ctx) {
    return { ok: false, code: "NOT_FOUND", error: "Jogo não encontrado." };
  }
  const { game, match } = ctx;
  if (!match.teamAId || !match.teamBId) {
    return {
      ok: false,
      code: "TEAMS_NOT_DEFINED",
      error: "A partida ainda não possui ambos os times definidos.",
    };
  }
  if (
    input.winnerTeamId !== match.teamAId &&
    input.winnerTeamId !== match.teamBId
  ) {
    return {
      ok: false,
      code: "INVALID_WINNER",
      error: "O vencedor escolhido não participa desta partida.",
    };
  }
  if (game.status === "CANCELLED" && game.statusReason === "NOT_NEEDED") {
    return {
      ok: false,
      code: "GAME_NOT_NEEDED",
      error: "Este jogo não é mais necessário: a série já foi decidida.",
    };
  }

  if (ACTIVE_LOBBY_STATUSES.has(game.status)) {
    await insertBotCommandsInTx(
      tx,
      [{ gameId: game.id, command: "CANCEL" }],
      input.requestedBy ?? null,
    );
  }

  const nowDate = new Date(now);
  await tx
    .update(matchGames)
    .set({
      status: "FINISHED",
      statusReason: null,
      winnerTeamId: input.winnerTeamId,
      isWalkover: input.isWalkover,
      killsTeamA: input.isWalkover ? 0 : input.killsTeamA,
      killsTeamB: input.isWalkover ? 0 : input.killsTeamB,
      durationSeconds: input.isWalkover
        ? null
        : (input.durationSeconds ?? null),
      radiantWin: null,
      endedAt: game.endedAt ?? nowDate,
      resultSource: "ADMIN_MANUAL" satisfies MatchGameResultSource,
      statsStatus: input.isWalkover ? "NONE" : game.statsStatus,
      version: sql`${matchGames.version} + 1`,
      updatedAt: nowDate,
    })
    .where(eq(matchGames.id, game.id));
  await insertGameLogInTx(
    tx,
    {
      gameId: game.id,
      level: "INFO",
      code: input.isWalkover ? "ADMIN_WALKOVER" : "ADMIN_RESULT",
      message: input.isWalkover
        ? "W.O. do jogo lançado manualmente pelo admin."
        : "Resultado do jogo lançado manualmente pelo admin.",
    },
    now,
  );

  const series = await applySeriesFromGames(tx, match.id, now, {
    confirmCascade: input.confirmCascade,
    requestedBy: input.requestedBy ?? null,
  });
  if (!series.ok) return series;
  return { ok: true, tournament: ctx.tournament, matchId: match.id, series };
}

export type GameSyncCoreOutcome =
  | {
      ok: true;
      tournament: CoreTournamentRef;
      matchId: string;
      /** Série recalculada a partir dos jogos (placar/kills/status mudaram). */
      seriesApplied: boolean;
      /** `matches` mudou (emitir `match_updated`). */
      seriesChanged: boolean;
      updatedMatches: MatchDTO[];
      tournamentStatus: TournamentStatus;
      nextGameId: string | null;
      wakeBot: boolean;
    }
  | (MatchMutationFailure & {
      tournament?: CoreTournamentRef;
      matchId?: string;
    });

/**
 * Corpo do `POST /api/internal/bot/game-sync` (§6.1), idempotente:
 * 1. jogo `IN_PROGRESS` com série não `LIVE` → série `LIVE` (fecha o bolão);
 * 2. série com jogos `FINISHED` → `applySeriesFromGames` (placar, `NOT_NEEDED`,
 *    reabertura e ativação do jogo N+1 conforme o modo).
 * Conflito de cascata grava `status_reason = CASCADE_CONFLICT` no jogo.
 */
export async function syncGameFromBotInTx(
  tx: DbExecutor,
  gameId: string,
  now: number,
): Promise<GameSyncCoreOutcome> {
  const ctx = await loadGameContextInTx(tx, gameId);
  if (!ctx) {
    return { ok: false, code: "NOT_FOUND", error: "Jogo não encontrado." };
  }
  const { game, match, tournament } = ctx;

  let updatedMatches: MatchDTO[] = [];
  let tournamentStatus = tournament.status;
  let seriesChanged = false;

  if (
    game.status === "IN_PROGRESS" &&
    match.status !== "LIVE" &&
    match.status !== "FINISHED"
  ) {
    const live = await setMatchLiveInTx(tx, {
      tournamentId: tournament.id,
      matchId: match.id,
      isLive: true,
    });
    if (live.ok) {
      updatedMatches = live.updatedMatches;
      seriesChanged = true;
    }
  }

  const finishedGames = await tx
    .select({ id: matchGames.id })
    .from(matchGames)
    .where(
      and(eq(matchGames.matchId, match.id), eq(matchGames.status, "FINISHED")),
    );

  let seriesApplied = false;
  let nextGameId: string | null = null;
  let wake = false;

  if (finishedGames.length > 0) {
    const series = await applySeriesFromGames(tx, match.id, now);
    if (!series.ok) {
      if (game.status === "FINISHED" && game.statusReason !== series.code) {
        await tx
          .update(matchGames)
          .set({
            statusReason: series.code,
            version: sql`${matchGames.version} + 1`,
            updatedAt: new Date(now),
          })
          .where(eq(matchGames.id, game.id));
      }
      return { ...series, tournament, matchId: match.id };
    }
    seriesApplied = series.seriesChanged;
    if (series.seriesChanged) {
      seriesChanged = true;
      const merged = new Map(updatedMatches.map((m) => [m.id, m]));
      for (const m of series.updatedMatches) merged.set(m.id, m);
      updatedMatches = Array.from(merged.values());
    }
    if (series.writesTournamentStatus) {
      tournamentStatus = series.tournamentStatus;
    }
    nextGameId = series.nextGameId;
    wake = series.wakeBot;
  }

  // Conflito resolvido depois (ex.: admin corrigiu): limpa o marcador.
  if (game.statusReason === "CASCADE_CONFLICT" && game.status === "FINISHED") {
    await tx
      .update(matchGames)
      .set({
        statusReason: null,
        version: sql`${matchGames.version} + 1`,
        updatedAt: new Date(now),
      })
      .where(eq(matchGames.id, game.id));
  }

  return {
    ok: true,
    tournament,
    matchId: match.id,
    seriesApplied,
    seriesChanged,
    updatedMatches,
    tournamentStatus,
    nextGameId,
    wakeBot: wake,
  };
}

/**
 * Resultado manual da série tem precedência (§6.2): jogos com sala recebem
 * `CANCEL`; jogos `SCHEDULED`/`ERROR` viram `CANCELLED (MANUAL_RESULT)`.
 */
export async function cancelSeriesGamesForManualResultInTx(
  tx: DbExecutor,
  matchId: string,
  now: number,
  requestedBy: string | null = null,
): Promise<string[]> {
  await tx
    .select({ id: matches.id })
    .from(matches)
    .where(eq(matches.id, matchId))
    .for("update");
  const rows = await loadSeriesGamesInTx(tx, matchId);
  const touched: string[] = [];
  const commands: SeriesBotCommand[] = [];
  const patches: SeriesGamePatch[] = [];
  for (const r of rows) {
    if (ACTIVE_LOBBY_STATUSES.has(r.status)) {
      commands.push({ gameId: r.id, command: "CANCEL" });
      touched.push(r.id);
    } else if (r.status === "SCHEDULED" || r.status === "ERROR") {
      patches.push({
        gameId: r.id,
        status: "CANCELLED",
        statusReason: "MANUAL_RESULT",
        lobbyRequestedAt: null,
      });
      touched.push(r.id);
    }
  }
  await persistGamePatchesInTx(tx, patches, now, versionsOf(rows));
  await insertBotCommandsInTx(tx, commands, requestedBy);
  return touched;
}

/** Linha nova de `match_games` criada no agendamento da série. */
export interface NewMatchGameRow {
  gameNumber: number;
  scheduleMode: "AT_TIME" | "AFTER_PREVIOUS";
  scheduledAt: number | null;
  botEnabled: boolean;
}

/** Persiste um plano de agenda (linhas novas, patches e `matches.scheduled_at`). */
export async function persistSchedulePlanInTx(
  tx: DbExecutor,
  input: {
    tournamentId: string;
    matchId: string;
    creates: ReadonlyArray<NewMatchGameRow>;
    patches: ReadonlyArray<SeriesGamePatch>;
    matchScheduledAt: number | null;
    botEnabled?: boolean;
    scheduledBy: string | null;
    /** Versões dos jogos existentes, lidos com `FOR UPDATE`. */
    expectedVersions?: ReadonlyMap<string, number>;
  },
  now: number,
): Promise<string[]> {
  const createdIds: string[] = [];
  if (input.creates.length > 0) {
    const values = input.creates.map((c) => {
      const id = crypto.randomUUID();
      createdIds.push(id);
      return {
        id,
        tournamentId: input.tournamentId,
        matchId: input.matchId,
        gameNumber: c.gameNumber,
        scheduleMode: c.scheduleMode,
        scheduledAt: c.scheduledAt === null ? null : new Date(c.scheduledAt),
        botEnabled: c.botEnabled,
        createdAt: new Date(now),
        updatedAt: new Date(now),
      };
    });
    await tx.insert(matchGames).values(values);
  }
  await persistGamePatchesInTx(tx, input.patches, now, input.expectedVersions);
  await tx
    .update(matches)
    .set({
      scheduledAt:
        input.matchScheduledAt === null
          ? null
          : new Date(input.matchScheduledAt),
      ...(input.botEnabled !== undefined
        ? { botEnabled: input.botEnabled }
        : {}),
      scheduledBy: input.scheduledBy,
      updatedAt: now,
    })
    .where(eq(matches.id, input.matchId));
  return createdIds;
}

/**
 * Jogos de uma série no formato do motor, com `FOR UPDATE`. Chame depois de
 * travar a linha da série em `matches` (ordem matches → match_games).
 */
export async function loadSeriesGamesInTx(
  tx: DbExecutor,
  matchId: string,
): Promise<SeriesGame[]> {
  const rows = await tx
    .select()
    .from(matchGames)
    .where(eq(matchGames.matchId, matchId))
    .orderBy(asc(matchGames.gameNumber))
    .for("update");
  return rows.map(toSeriesGame);
}
