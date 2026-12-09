"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, type DbExecutor } from "@/server/db/client";
import {
  matchGameCommands,
  matchGames,
  matches,
  tournaments,
} from "@/server/db/schema";
import {
  isAnyBotOnline,
  isRedisConfigured,
  wakeBot,
} from "@/server/realtime/bot-signals";
import { parseSaoPauloLocalToUtc } from "@/lib/datetime";
import { requireAdmin } from "@/server/auth/admin";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";
import { getTournamentMatchesPublic } from "@/server/realtime/snapshot-builder";
import { applyPlayoffMatchMutation } from "@/features/tournament/bracket-engine";
import { validateMatchScore } from "@/features/tournament/standings-engine";
import {
  applyMatchResultInTx,
  buildMatchGameUpdatedEventInTx,
  buildMatchUpdatedEventInTx,
  hasPendingCommandInTx,
  insertBotCommandsInTx,
  insertGameLogInTx,
  GameVersionConflictError,
  loadGameContextInTx,
  loadSeriesGamesInTx,
  persistGamePatchesInTx,
  persistSchedulePlanInTx,
  versionsOf,
  recordGameResultInTx,
  revertGameWalkoverInTx,
  cancelSeriesGamesForManualResultInTx,
  persistUpdatedMatchesInTx,
  revertMatchResultInTx,
  setMatchLiveInTx,
} from "./match-result-core";
import {
  adminForceMatchWinnerSchema,
  adminRevertMatchSchema,
  gameIdSchema,
  matchIdSchema,
  recordGameResultSchema,
  recordMatchResultSchema,
  revertGameWalkoverSchema,
  scheduleMatchGameSchema,
  scheduleMatchSchema,
  sendBotCommandSchema,
  setGameDotaMatchIdSchema,
  setMatchLiveSchema,
  updateBotLobbyConfigSchema,
} from "./match-schemas";
import {
  checkPreviousGamesFinished,
  planScheduleMatch,
  planScheduleMatchGame,
  type ScheduleContext,
} from "./match-schedule-engine";
import { LOBBY_OPEN_STATUSES } from "./match-series-engine";
import {
  getBotAccountsStatus,
  getCaptainLobbyAccess,
  getMatchGamesAdmin,
  getMatchSteamReadiness,
  getTournamentBotLobbyConfig,
} from "./match-queries";
import { requireAuth } from "@/server/auth/session";
import type { MatchBestOf, MatchStage, TournamentStatus } from "@/types/domain";
import type {
  BotAccountStatusDTO,
  CaptainLobbyAccessDTO,
  MatchGameAdminDTO,
  MatchSteamReadinessDTO,
  SteamPendingPlayerDTO,
  TournamentLiveEvent,
} from "@/types/realtime";

function revalidateMatchPaths(slug: string): void {
  revalidatePath("/");
  revalidatePath(`/t/${slug}`);
  revalidatePath(`/t/${slug}/bracket`);
  revalidatePath(`/admin/t/${slug}`);
  revalidatePath("/portal");
}

export type MatchMutationResult =
  | { ok: true }
  | {
      ok: false;
      code: string;
      error: string;
      impactedBracketSlots?: string[];
    };

export async function setMatchLiveAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = setMatchLiveSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await runMatchTx(
    async (tx): Promise<MatchMutationResult> => {
      const now = Date.now();
      const core = await setMatchLiveInTx(tx, parsed.data);
      if (!core.ok) return core;
      slug = core.tournament.slug;

      emitted = await buildMatchUpdatedEventInTx(
        tx,
        core.tournament.id,
        core.updatedMatches,
        core.tournamentStatus,
        now,
      );
      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateMatchPaths(slug);
  }

  return txResult;
}

export async function recordMatchResultAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = recordMatchResultSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Placar inválido.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await runMatchTx(
    async (tx): Promise<MatchMutationResult> => {
      const now = Date.now();
      const core = await applyMatchResultInTx(tx, parsed.data, now);
      if (!core.ok) return core;
      slug = core.tournament.slug;
      // Resultado manual da série tem precedência sobre os jogos (§6.2).
      await cancelSeriesGamesForManualResultInTx(
        tx,
        parsed.data.matchId,
        now,
        auth.session.userId,
      );

      emitted = await buildMatchUpdatedEventInTx(
        tx,
        core.tournament.id,
        core.updatedMatches,
        core.tournamentStatus,
        now,
      );
      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateMatchPaths(slug);
  }

  return txResult;
}

export async function adminForceMatchWinnerAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = adminForceMatchWinnerSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await runMatchTx(
    async (tx): Promise<MatchMutationResult> => {
      const now = Date.now();
      const [t] = await tx
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .limit(1);
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      const allMatches = await getTournamentMatchesPublic(t.id, tx);
      const target = allMatches.find((m) => m.id === parsed.data.matchId);
      if (!target) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Partida não encontrada.",
        };
      }

      if (!target.teamAId || !target.teamBId) {
        return {
          ok: false,
          code: "TEAMS_NOT_DEFINED",
          error: "Ambos os times precisam estar definidos na partida.",
        };
      }

      if (target.stage === "GROUP_STAGE" && t.status !== "GROUP_STAGE") {
        return {
          ok: false,
          code: "INVALID_TOURNAMENT_PHASE",
          error:
            "Reverta os playoffs para a fase de grupos antes de editar partidas de grupo.",
        };
      }

      const winnerId = parsed.data.winnerTeamId;
      if (
        winnerId !== null &&
        winnerId !== target.teamAId &&
        winnerId !== target.teamBId
      ) {
        return {
          ok: false,
          code: "INVALID_WINNER",
          error: "O vencedor escolhido não participa desta partida.",
        };
      }

      let scoreTeamA = parsed.data.scoreTeamA;
      let scoreTeamB = parsed.data.scoreTeamB;
      if (scoreTeamA === undefined || scoreTeamB === undefined) {
        if (winnerId === null) {
          scoreTeamA = 1;
          scoreTeamB = 1;
        } else {
          const winsNeeded =
            target.bestOf === 2 ? 2 : Math.ceil(target.bestOf / 2);
          scoreTeamA = winnerId === target.teamAId ? winsNeeded : 0;
          scoreTeamB = winnerId === target.teamBId ? winsNeeded : 0;
        }
      }

      const killsTeamA = parsed.data.isWalkover ? 0 : parsed.data.killsTeamA;
      const killsTeamB = parsed.data.isWalkover ? 0 : parsed.data.killsTeamB;

      const scoreCheck = validateMatchScore({
        bestOf: target.bestOf as MatchBestOf,
        stage: target.stage as MatchStage,
        scoreTeamA,
        scoreTeamB,
        killsTeamA,
        killsTeamB,
        isWalkover: parsed.data.isWalkover,
        teamAId: target.teamAId,
        teamBId: target.teamBId,
      });

      if (!scoreCheck.ok) {
        return scoreCheck;
      }

      if (scoreCheck.winnerTeamId !== winnerId) {
        return {
          ok: false,
          code: "SCORE_WINNER_MISMATCH",
          error: "O placar informado não corresponde ao vencedor selecionado.",
        };
      }

      if (target.stage === "GROUP_STAGE") {
        await tx
          .update(matches)
          .set({
            scoreTeamA,
            scoreTeamB,
            killsTeamA,
            killsTeamB,
            isWalkover: parsed.data.isWalkover,
            winnerTeamId: scoreCheck.winnerTeamId,
            loserTeamId: scoreCheck.loserTeamId,
            status: "FINISHED",
            finishedAt: now,
          })
          .where(eq(matches.id, target.id));

        const updatedMatch = (await getTournamentMatchesPublic(t.id, tx)).find(
          (m) => m.id === target.id,
        )!;
        await cancelSeriesGamesForManualResultInTx(
          tx,
          target.id,
          now,
          auth.session.userId,
        );
        emitted = await buildMatchUpdatedEventInTx(
          tx,
          t.id,
          [updatedMatch],
          t.status as TournamentStatus,
          now,
        );
        return { ok: true };
      }

      if (!scoreCheck.winnerTeamId || !scoreCheck.loserTeamId) {
        return {
          ok: false,
          code: "INVALID_WINNER",
          error: "Partidas de playoffs exigem um vencedor.",
        };
      }

      const cascade = applyPlayoffMatchMutation(allMatches, {
        type: "SET_RESULT",
        matchId: target.id,
        scoreTeamA,
        scoreTeamB,
        killsTeamA,
        killsTeamB,
        isWalkover: parsed.data.isWalkover,
        winnerTeamId: scoreCheck.winnerTeamId,
        loserTeamId: scoreCheck.loserTeamId,
        finishedAt: now,
        confirmCascade: parsed.data.confirmCascade,
      });

      if (!cascade.ok) {
        return cascade;
      }

      await persistUpdatedMatchesInTx(tx, cascade.updatedMatches);
      await tx
        .update(tournaments)
        .set({ status: cascade.tournamentStatus, updatedAt: now })
        .where(eq(tournaments.id, t.id));

      await cancelSeriesGamesForManualResultInTx(
        tx,

        target.id,

        now,

        auth.session.userId,
      );

      emitted = await buildMatchUpdatedEventInTx(
        tx,
        t.id,
        cascade.updatedMatches,
        cascade.tournamentStatus,
        now,
      );
      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateMatchPaths(slug);
  }

  return txResult;
}

export async function adminRevertMatchAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = adminRevertMatchSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await runMatchTx(
    async (tx): Promise<MatchMutationResult> => {
      const now = Date.now();
      const core = await revertMatchResultInTx(tx, parsed.data, now);
      if (!core.ok) return core;
      slug = core.tournament.slug;

      emitted = await buildMatchUpdatedEventInTx(
        tx,
        core.tournament.id,
        core.updatedMatches,
        core.tournamentStatus,
        now,
      );
      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateMatchPaths(slug);
  }

  return txResult;
}

// ===========================================================================
// Spec 09 — agenda dos jogos e bot de sala (B3)
// ===========================================================================

type Failure = Extract<MatchMutationResult, { ok: false }>;

type MatchTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Falha de domínio devolvida pela transação: força o ROLLBACK. */
class TxFailure<F> extends Error {
  constructor(readonly failure: F) {
    super("transaction rolled back");
  }
}

/**
 * `db.transaction` das actions de partida. Qualquer retorno `{ ok: false }`
 * desfaz a transação (ex.: "Corrigir resultado" que esbarra em
 * `CASCADE_CONFLICT` não deixa o jogo gravado sem a série), e o conflito de
 * lock otimista em `match_games` vira `GAME_VERSION_CONFLICT`.
 */
async function runMatchTx<T extends { ok: boolean }>(
  fn: (tx: MatchTx) => Promise<T>,
): Promise<T | Failure> {
  try {
    return await db.transaction(async (tx) => {
      const result = await fn(tx);
      if (!result.ok) throw new TxFailure(result);
      return result;
    });
  } catch (error) {
    if (error instanceof TxFailure) return error.failure as T;
    if (error instanceof GameVersionConflictError) {
      return { ok: false, code: error.code, error: error.message };
    }
    throw error;
  }
}

function validationFailure(error: {
  issues: ReadonlyArray<{ message: string }>;
}): Failure {
  return {
    ok: false,
    code: "VALIDATION_ERROR",
    error: error.issues[0]?.message ?? "Dados inválidos.",
  };
}

function toUtcOrFailure(
  local: string | null,
): { ok: true; value: number | null } | Failure {
  if (local === null) return { ok: true, value: null };
  try {
    return { ok: true, value: parseSaoPauloLocalToUtc(local).getTime() };
  } catch (error) {
    return {
      ok: false,
      code: "INVALID_DATE",
      error: error instanceof Error ? error.message : "Data/hora inválida.",
    };
  }
}

async function buildScheduleContext(
  tx: DbExecutor,
  tournamentId: string,
  botEnabled: boolean,
  now: number,
): Promise<ScheduleContext> {
  const config = await getTournamentBotLobbyConfig(tournamentId, tx);
  return {
    now,
    botEnabled,
    minLeadMinutes: config.leadMinutes + (isRedisConfigured() ? 0 : 10),
    botOnline: botEnabled ? await isAnyBotOnline(tx) : false,
  };
}

interface GameMutationEffects {
  slug: string;
  tournamentId: string;
  events: TournamentLiveEvent[];
  wake: boolean;
}

async function publishGameEffects(effects: GameMutationEffects | null) {
  if (!effects) return;
  for (const event of effects.events) {
    await publishTournamentEvent(effects.tournamentId, event);
  }
  if (effects.wake) await wakeBot();
  revalidateMatchPaths(effects.slug);
}

async function recordGameEvent(
  tx: DbExecutor,
  effects: GameMutationEffects,
  matchId: string,
  gameId: string,
  now: number,
): Promise<void> {
  const event = await buildMatchGameUpdatedEventInTx(
    tx,
    effects.tournamentId,
    matchId,
    gameId,
    now,
  );
  if (event) effects.events.push(event);
}

export type ScheduleMatchResult =
  | { ok: true; steamWarnings: SteamPendingPlayerDTO[]; gameIds: string[] }
  | Failure;

/**
 * Agenda a série jogo a jogo (§6.3). Na primeira vez cria as linhas de todos os
 * jogos possíveis; depois reagenda os jogos alterados e liga/desliga o bot.
 * `steamWarnings` lista os jogadores "Steam pendente" (o bot não cria a sala).
 */
export async function scheduleMatchAction(
  input: unknown,
): Promise<ScheduleMatchResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = scheduleMatchSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const games: {
    gameNumber: number;
    mode: "AT_TIME" | "AFTER_PREVIOUS";
    scheduledAt: number | null;
  }[] = [];
  for (const g of parsed.data.games) {
    const at = toUtcOrFailure(g.mode === "AT_TIME" ? g.scheduledAtLocal : null);
    if (!at.ok) return at;
    games.push({
      gameNumber: g.gameNumber,
      mode: g.mode,
      scheduledAt: at.value,
    });
  }

  let effects: GameMutationEffects | null = null;
  let steamWarnings: SteamPendingPlayerDTO[] = [];
  let gameIds: string[] = [];

  const result = await runMatchTx(async (tx): Promise<ScheduleMatchResult> => {
    const now = Date.now();
    const [row] = await tx
      .select({
        match: matches,
        slug: tournaments.slug,
      })
      .from(matches)
      .innerJoin(tournaments, eq(tournaments.id, matches.tournamentId))
      .where(
        and(
          eq(matches.id, parsed.data.matchId),
          eq(matches.tournamentId, parsed.data.tournamentId),
        ),
      )
      .for("update", { of: matches })
      .limit(1);
    if (!row) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: "Partida não encontrada.",
      };
    }
    const { match } = row;
    const existing = await loadSeriesGamesInTx(tx, match.id);
    const ctx = await buildScheduleContext(
      tx,
      match.tournamentId,
      parsed.data.botEnabled,
      now,
    );
    const plan = planScheduleMatch({
      bestOf: match.bestOf,
      matchStatus: match.status,
      teamsDefined: Boolean(match.teamAId && match.teamBId),
      currentBotEnabled: match.botEnabled,
      existingGames: existing,
      games,
      ctx,
    });
    if (!plan.ok) return plan;

    const createdIds = await persistSchedulePlanInTx(
      tx,
      {
        tournamentId: match.tournamentId,
        matchId: match.id,
        creates: plan.creates,
        patches: plan.patches,
        matchScheduledAt: plan.matchScheduledAt,
        botEnabled: parsed.data.botEnabled,
        scheduledBy: auth.session.userId,
        expectedVersions: versionsOf(existing),
      },
      now,
    );
    gameIds = createdIds.length > 0 ? createdIds : existing.map((g) => g.id);

    effects = {
      slug: row.slug,
      tournamentId: match.tournamentId,
      events: [],
      wake: plan.wakeBot,
    };
    const firstAffected =
      createdIds[0] ??
      plan.patches.find((p) => p.status !== undefined)?.gameId ??
      plan.patches[0]?.gameId ??
      existing[0]?.id;
    if (firstAffected) {
      await recordGameEvent(tx, effects, match.id, firstAffected, now);
    }

    if (parsed.data.botEnabled) {
      const readiness = await getMatchSteamReadiness(match.id, tx);
      steamWarnings = readiness?.pendingPlayers ?? [];
    }
    return { ok: true, steamWarnings, gameIds };
  });

  if (result.ok) await publishGameEffects(effects);
  return result;
}

/** Agenda/reagenda um jogo ainda não iniciado (§6.3 `scheduleMatchGameAction`). */
export async function scheduleMatchGameAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = scheduleMatchGameSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const at = toUtcOrFailure(
    parsed.data.mode === "AT_TIME" ? parsed.data.scheduledAtLocal : null,
  );
  if (!at.ok) return at;

  let effects: GameMutationEffects | null = null;
  const result = await runMatchTx(async (tx): Promise<MatchMutationResult> => {
    const now = Date.now();
    const ctx0 = await loadGameContextInTx(tx, parsed.data.gameId);
    if (!ctx0) {
      return { ok: false, code: "NOT_FOUND", error: "Jogo não encontrado." };
    }
    const { match, tournament } = ctx0;
    const games = await loadSeriesGamesInTx(tx, match.id);
    const ctx = await buildScheduleContext(
      tx,
      tournament.id,
      match.botEnabled,
      now,
    );
    const plan = planScheduleMatchGame({
      matchStatus: match.status,
      seriesBotEnabled: match.botEnabled,
      games,
      gameId: parsed.data.gameId,
      mode: parsed.data.mode,
      scheduledAt: at.value,
      ctx,
    });
    if (!plan.ok) return plan;

    await persistSchedulePlanInTx(
      tx,
      {
        tournamentId: tournament.id,
        matchId: match.id,
        creates: [],
        patches: plan.patches,
        matchScheduledAt: plan.matchScheduledAt,
        scheduledBy: auth.session.userId,
        expectedVersions: versionsOf(games),
      },
      now,
    );
    await insertGameLogInTx(
      tx,
      {
        gameId: parsed.data.gameId,
        level: "INFO",
        code: "RESCHEDULED",
        message:
          parsed.data.mode === "AT_TIME"
            ? `Jogo reagendado pelo admin para ${parsed.data.scheduledAtLocal} (horário de Brasília).`
            : "Jogo reagendado pelo admin para logo após o jogo anterior.",
      },
      now,
    );
    effects = {
      slug: tournament.slug,
      tournamentId: tournament.id,
      events: [],
      wake: plan.wakeBot,
    };
    await recordGameEvent(tx, effects, match.id, parsed.data.gameId, now);
    return { ok: true };
  });

  if (result.ok) await publishGameEffects(effects);
  return result;
}

/**
 * "Criar sala agora" (jogo `SCHEDULED`) ou "Recriar sala" (`ERROR`/`CANCELLED`):
 * grava `lobby_requested_at = now()` e acorda o bot. Não altera o horário oficial.
 */
export async function createLobbyNowAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = gameIdSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  let effects: GameMutationEffects | null = null;
  const result = await runMatchTx(async (tx): Promise<MatchMutationResult> => {
    const now = Date.now();
    const ctx = await loadGameContextInTx(tx, parsed.data.gameId);
    if (!ctx) {
      return { ok: false, code: "NOT_FOUND", error: "Jogo não encontrado." };
    }
    const { game, match, tournament } = ctx;
    if (match.status === "FINISHED") {
      return {
        ok: false,
        code: "SERIES_FINISHED",
        error: "A série já foi encerrada.",
      };
    }
    if (!match.botEnabled || !game.botEnabled) {
      return {
        ok: false,
        code: "BOT_DISABLED",
        error: "O bot de sala está desligado para este jogo.",
      };
    }
    const recreate =
      game.status === "ERROR" ||
      (game.status === "CANCELLED" &&
        game.statusReason !== "NOT_NEEDED" &&
        game.statusReason !== "MANUAL_RESULT");
    if (game.status !== "SCHEDULED" && !recreate) {
      return {
        ok: false,
        code: "INVALID_GAME_STATE",
        error: "Este jogo não pode ter a sala criada agora.",
      };
    }
    const previousPending = checkPreviousGamesFinished(
      await loadSeriesGamesInTx(tx, match.id),
      game.gameNumber,
    );
    if (previousPending) return previousPending;
    if (!(await isAnyBotOnline(tx))) {
      return {
        ok: false,
        code: "BOT_OFFLINE",
        error: "O bot está offline: não é possível criar a sala agora.",
      };
    }

    await persistGamePatchesInTx(
      tx,
      [
        {
          gameId: game.id,
          status: "SCHEDULED",
          statusReason: null,
          lobbyRequestedAt: now,
          resetLobby: recreate,
        },
      ],
      now,
      new Map([[game.id, game.version]]),
    );
    await insertGameLogInTx(
      tx,
      {
        gameId: game.id,
        level: "INFO",
        code: recreate ? "LOBBY_RECREATE_REQUESTED" : "LOBBY_REQUESTED",
        message: recreate
          ? "Admin pediu para recriar a sala."
          : "Admin pediu para criar a sala agora.",
      },
      now,
    );
    effects = {
      slug: tournament.slug,
      tournamentId: tournament.id,
      events: [],
      wake: true,
    };
    await recordGameEvent(tx, effects, match.id, game.id, now);
    return { ok: true };
  });

  if (result.ok) await publishGameEffects(effects);
  return result;
}

/**
 * Comandos do admin para o bot: `CANCEL` (cancelar sala), `REINVITE` (reenviar
 * convites) e `FORCE_START` (forçar início — exige confirmação na UI).
 */
export async function sendBotCommandAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = sendBotCommandSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const { command } = parsed.data;

  let effects: GameMutationEffects | null = null;
  const result = await runMatchTx(async (tx): Promise<MatchMutationResult> => {
    const now = Date.now();
    const ctx = await loadGameContextInTx(tx, parsed.data.gameId);
    if (!ctx) {
      return { ok: false, code: "NOT_FOUND", error: "Jogo não encontrado." };
    }
    const { game, match, tournament } = ctx;
    effects = {
      slug: tournament.slug,
      tournamentId: tournament.id,
      events: [],
      wake: false,
    };
    const requestedBy = auth.session.userId;

    if (command === "CANCEL") {
      if (game.status === "FINISHED" || game.status === "CANCELLED") {
        return {
          ok: false,
          code: "INVALID_GAME_STATE",
          error: "Este jogo já está encerrado.",
        };
      }
      const hasLobby =
        LOBBY_OPEN_STATUSES.has(game.status) || game.status === "IN_PROGRESS";
      const online = hasLobby ? await isAnyBotOnline(tx) : false;
      if (hasLobby && !online && game.status === "IN_PROGRESS") {
        return {
          ok: false,
          code: "BOT_OFFLINE",
          error:
            "O bot está offline e o jogo já começou: lance o resultado manualmente.",
        };
      }
      if (hasLobby && !(await hasPendingCommandInTx(tx, game.id, "CANCEL"))) {
        await insertBotCommandsInTx(
          tx,
          [{ gameId: game.id, command }],
          requestedBy,
        );
        effects.wake = true;
      }
      // Sem sala (ou bot offline): o site cancela direto; o bot destrói a
      // sala órfã ao voltar (§4).
      if (!hasLobby || !online) {
        await persistGamePatchesInTx(
          tx,
          [
            {
              gameId: game.id,
              status: "CANCELLED",
              statusReason: "ADMIN_CANCELLED",
              lobbyRequestedAt: null,
            },
          ],
          now,
          new Map([[game.id, game.version]]),
        );
      }
      await insertGameLogInTx(
        tx,
        {
          gameId: game.id,
          level: "INFO",
          code: "ADMIN_CANCEL",
          message: "Admin cancelou a sala.",
        },
        now,
      );
      await recordGameEvent(tx, effects, match.id, game.id, now);
      return { ok: true };
    }

    if (game.status !== "WAITING_PLAYERS" && game.status !== "WAITING_PDG") {
      return {
        ok: false,
        code: "INVALID_GAME_STATE",
        error:
          command === "FORCE_START"
            ? "Só é possível forçar o início com a sala aguardando jogadores ou !pdg."
            : "Só é possível reenviar convites com a sala aberta.",
      };
    }
    if (!(await hasPendingCommandInTx(tx, game.id, command))) {
      await insertBotCommandsInTx(
        tx,
        [{ gameId: game.id, command }],
        requestedBy,
      );
    }
    await insertGameLogInTx(
      tx,
      {
        gameId: game.id,
        level: command === "FORCE_START" ? "WARN" : "INFO",
        code:
          command === "FORCE_START" ? "ADMIN_FORCE_START" : "ADMIN_REINVITE",
        message:
          command === "FORCE_START"
            ? "Admin forçou o início da partida."
            : "Admin pediu para reenviar os convites.",
      },
      now,
    );
    effects.wake = true;
    return { ok: true };
  });

  if (result.ok) await publishGameEffects(effects);
  return result;
}

/**
 * Fallback: admin informa o match id do Dota. O bot busca vencedor, kills e
 * duração (`FETCH_RESULT`). Em jogo já finalizado, só reprocessa os dados.
 */
export async function setGameDotaMatchIdAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = setGameDotaMatchIdSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const { dotaMatchId } = parsed.data;

  let effects: GameMutationEffects | null = null;
  const result = await runMatchTx(async (tx): Promise<MatchMutationResult> => {
    const now = Date.now();
    const ctx = await loadGameContextInTx(tx, parsed.data.gameId);
    if (!ctx) {
      return { ok: false, code: "NOT_FOUND", error: "Jogo não encontrado." };
    }
    const { game, match, tournament } = ctx;
    if (LOBBY_OPEN_STATUSES.has(game.status)) {
      return {
        ok: false,
        code: "LOBBY_ACTIVE",
        error: "A sala deste jogo ainda está aberta. Cancele a sala antes.",
      };
    }
    if (game.status === "CANCELLED" && game.statusReason === "NOT_NEEDED") {
      return {
        ok: false,
        code: "GAME_NOT_NEEDED",
        error: "Este jogo não é mais necessário: a série já foi decidida.",
      };
    }
    const [dup] = await tx
      .select({ id: matchGames.id })
      .from(matchGames)
      .where(
        and(
          eq(matchGames.dotaMatchId, dotaMatchId),
          ne(matchGames.id, game.id),
        ),
      )
      .limit(1);
    if (dup) {
      return {
        ok: false,
        code: "DUPLICATE_MATCH_ID",
        error: "Este match id já está associado a outro jogo.",
      };
    }

    const nowDate = new Date(now);
    await tx
      .update(matchGames)
      .set({
        dotaMatchId,
        ...(game.status === "FINISHED"
          ? {}
          : { status: "RESULT_PENDING" as const, statusReason: null }),
        statsStatus: "PENDING",
        statsAttempts: 0,
        statsNextAttemptAt: nowDate,
        version: sql`${matchGames.version} + 1`,
        updatedAt: nowDate,
      })
      .where(eq(matchGames.id, game.id));
    await tx.insert(matchGameCommands).values({
      gameId: game.id,
      command: "FETCH_RESULT",
      payload: { dotaMatchId },
      requestedBy: auth.session.userId,
    });
    await insertGameLogInTx(
      tx,
      {
        gameId: game.id,
        level: "INFO",
        code: "ADMIN_MATCH_ID",
        message: `Admin informou o match id ${dotaMatchId}.`,
      },
      now,
    );
    effects = {
      slug: tournament.slug,
      tournamentId: tournament.id,
      events: [],
      wake: true,
    };
    await recordGameEvent(tx, effects, match.id, game.id, now);
    return { ok: true };
  });

  if (result.ok) await publishGameEffects(effects);
  return result;
}

/**
 * Lança manualmente o resultado de um jogo (inclui W.O. manual do jogo) e
 * recalcula a série. Cascata nos playoffs pode exigir `confirmCascade`.
 */
export async function recordGameResultAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = recordGameResultSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  let effects: GameMutationEffects | null = null;
  const result = await runMatchTx(async (tx): Promise<MatchMutationResult> => {
    const now = Date.now();
    const core = await recordGameResultInTx(
      tx,
      { ...parsed.data, requestedBy: auth.session.userId },
      now,
    );
    if (!core.ok) return core;
    effects = {
      slug: core.tournament.slug,
      tournamentId: core.tournament.id,
      events: [],
      wake: core.series.wakeBot,
    };
    if (core.series.seriesChanged) {
      effects.events.push(
        await buildMatchUpdatedEventInTx(
          tx,
          core.tournament.id,
          core.series.updatedMatches,
          core.series.tournamentStatus,
          now,
        ),
      );
    }
    await recordGameEvent(tx, effects, core.matchId, parsed.data.gameId, now);
    return { ok: true };
  });

  if (!result.ok) return result;
  await publishGameEffects(effects);
  return result;
}

/**
 * "Desfazer W.O." de um jogo: `REPLAY` (rejogar já, nova sala) ou `VOID`
 * (anular). Reverte a série se já estiver encerrada (cascata como no "Reverter").
 */
export async function revertGameWalkoverAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = revertGameWalkoverSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  let effects: GameMutationEffects | null = null;
  const result = await runMatchTx(async (tx): Promise<MatchMutationResult> => {
    const now = Date.now();
    const core = await revertGameWalkoverInTx(
      tx,
      { ...parsed.data, requestedBy: auth.session.userId },
      now,
    );
    if (!core.ok) return core;
    effects = {
      slug: core.tournament.slug,
      tournamentId: core.tournament.id,
      events: [],
      wake: core.wakeBot,
    };
    if (core.updatedMatches.length > 0) {
      effects.events.push(
        await buildMatchUpdatedEventInTx(
          tx,
          core.tournament.id,
          core.updatedMatches,
          core.tournamentStatus,
          now,
        ),
      );
    }
    await recordGameEvent(tx, effects, core.matchId, parsed.data.gameId, now);
    return { ok: true };
  });

  if (!result.ok) return result;
  await publishGameEffects(effects);
  return result;
}

/** Padrões da sala do campeonato (`BotLobbyConfig`, §3.2). */
export async function updateBotLobbyConfigAction(
  input: unknown,
): Promise<MatchMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = updateBotLobbyConfigSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const [updated] = await db
    .update(tournaments)
    .set({ botLobbyConfig: parsed.data.config, updatedAt: Date.now() })
    .where(eq(tournaments.id, parsed.data.tournamentId))
    .returning({ slug: tournaments.slug });
  if (!updated) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Campeonato não encontrado.",
    };
  }
  await wakeBot();
  revalidatePath(`/admin/t/${updated.slug}`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Leituras sob demanda para componentes cliente (dados fora do SSE público)
// ---------------------------------------------------------------------------

export type ReadResult<T> = { ok: true; data: T } | Failure;

/** Painel do admin: jogos da série com senha, observação, logs e comandos. */
export async function fetchMatchGamesAdminAction(
  input: unknown,
): Promise<ReadResult<MatchGameAdminDTO[]>> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = matchIdSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  return { ok: true, data: await getMatchGamesAdmin(parsed.data.matchId) };
}

/** Aviso de "Steam pendente" ao agendar com bot. */
export async function fetchMatchSteamReadinessAction(
  input: unknown,
): Promise<ReadResult<MatchSteamReadinessDTO>> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const parsed = matchIdSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const data = await getMatchSteamReadiness(parsed.data.matchId);
  if (!data) {
    return { ok: false, code: "NOT_FOUND", error: "Partida não encontrada." };
  }
  return { ok: true, data };
}

/** Indicador do bot no painel do admin. */
export async function fetchBotAccountsStatusAction(): Promise<
  ReadResult<BotAccountStatusDTO[]>
> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  return { ok: true, data: await getBotAccountsStatus() };
}

/** Portal do capitão: nome e senha das salas abertas dos seus jogos. */
export async function fetchCaptainLobbyAccessAction(): Promise<
  ReadResult<CaptainLobbyAccessDTO[]>
> {
  const auth = await requireAuth();
  if (!auth.ok) return auth;
  return { ok: true, data: await getCaptainLobbyAccess(auth.session.userId) };
}
