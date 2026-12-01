import crypto from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import {
  draftPicks,
  draftSessions,
  matches,
  players,
  teams,
  tournaments,
} from "@/server/db/schema";
import { isValidPlayerRole, normalizePlayerRoles } from "@/lib/utils";
import {
  TOTAL_DRAFT_ROUNDS,
  resolveSnakeTurn,
} from "@/features/draft/draft-engine";
import { generateRoundRobinMatches } from "@/features/tournament/standings-engine";
import {
  getTournamentDraftSessionPublic,
  getTournamentMatchesPublic,
  recordTournamentEventInTx,
} from "./snapshot-builder";
import type { GroupSeriesBestOf, PickSource, PlayerRole } from "@/types/domain";
import type {
  DraftPickDTO,
  DraftSessionDTO,
  MatchDTO,
  TournamentLiveEvent,
} from "@/types/realtime";

export type CommitPickOutcome =
  | {
      executed: true;
      completed: boolean;
      tournamentSlug: string;
      nextPickIndex: number;
      nextTurnEndsAt: number | null;
      nextVersion: number;
      previousQstashMessageId: string | null;
      event: TournamentLiveEvent;
      pick: DraftPickDTO;
      draftSession: DraftSessionDTO;
      generatedMatches?: MatchDTO[];
    }
  | {
      executed: false;
      code:
        | "NOT_FOUND"
        | "DRAFT_NOT_ACTIVE"
        | "ALREADY_ADVANCED"
        | "NOT_YOUR_TURN"
        | "TURN_EXPIRED"
        | "PLAYER_UNAVAILABLE"
        | "POOL_EXHAUSTED";
      error: string;
    };

export type CommitPickInput =
  | {
      source: "CAPTAIN";
      tournamentId: string;
      teamId: string;
      playerId: string;
    }
  | {
      source: "ADMIN_OVERRIDE";
      tournamentId: string;
      playerId: string;
    }
  | {
      source: "AUTO_TIMEOUT";
      tournamentId: string;
      expectedPickIndex: number;
      expectedVersion?: number;
      allowEarlyGraceMs?: number;
    };

function normalizeRoles(roles: unknown): PlayerRole[] {
  if (!Array.isArray(roles)) return ["POS_1"];
  const normalized = normalizePlayerRoles(roles.filter(isValidPlayerRole));
  return normalized.length > 0 ? normalized : ["POS_1"];
}

/**
 * Executes an atomic Snake Draft pick (CAPTAIN, AUTO_TIMEOUT, or ADMIN_OVERRIDE)
 * inside a Postgres transaction with row-level locking (`FOR UPDATE`) to eliminate race conditions.
 */
export async function executeAtomicDraftPick(
  input: CommitPickInput,
): Promise<CommitPickOutcome> {
  return db.transaction(async (tx): Promise<CommitPickOutcome> => {
    const now = Date.now();
    const [tournament] = await tx
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, input.tournamentId))
      .limit(1);

    if (!tournament) {
      return {
        executed: false,
        code: "NOT_FOUND",
        error: "Campeonato não encontrado.",
      };
    }

    const [session] = await tx
      .select()
      .from(draftSessions)
      .where(eq(draftSessions.tournamentId, input.tournamentId))
      .for("update")
      .limit(1);

    if (!session) {
      return {
        executed: false,
        code: "NOT_FOUND",
        error: "Sessão de draft não encontrada.",
      };
    }

    const previousQstashMessageId = session.qstashScheduleMessageId ?? null;
    const nextVersion = session.version + 1;

    if (input.source === "AUTO_TIMEOUT") {
      const graceMs = Math.max(0, input.allowEarlyGraceMs ?? 500);
      if (
        session.state !== "ACTIVE" ||
        session.currentPickIndex !== input.expectedPickIndex ||
        (input.expectedVersion !== undefined &&
          session.version !== input.expectedVersion) ||
        session.turnEndsAt === null ||
        now < session.turnEndsAt - graceMs
      ) {
        return {
          executed: false,
          code: "ALREADY_ADVANCED",
          error: "Turno já avançado ou pausado.",
        };
      }
    } else if (input.source === "CAPTAIN") {
      if (session.state !== "ACTIVE") {
        return {
          executed: false,
          code: "DRAFT_NOT_ACTIVE",
          error: "O draft não está ativo no momento.",
        };
      }
      if (session.currentTeamId !== input.teamId) {
        return {
          executed: false,
          code: "NOT_YOUR_TURN",
          error: "Não é o turno do seu time.",
        };
      }
      if (session.turnEndsAt !== null && now > session.turnEndsAt) {
        return {
          executed: false,
          code: "TURN_EXPIRED",
          error: "O tempo do turno expirou.",
        };
      }
    } else {
      // ADMIN_OVERRIDE allowed in ACTIVE or PAUSED
      if (session.state !== "ACTIVE" && session.state !== "PAUSED") {
        return {
          executed: false,
          code: "DRAFT_NOT_ACTIVE",
          error:
            "O draft precisa estar ACTIVE ou PAUSED para forçar uma escolha.",
        };
      }
    }

    const totalPicks = session.totalTeams * TOTAL_DRAFT_ROUNDS;
    if (session.currentPickIndex >= totalPicks || !session.currentTeamId) {
      return {
        executed: false,
        code: "DRAFT_NOT_ACTIVE",
        error: "O draft já foi concluído.",
      };
    }

    const turn = resolveSnakeTurn(session.currentPickIndex, session.totalTeams);
    const activeTeamId = session.currentTeamId;

    let selectedPlayerRow:
      | {
          id: string;
          nickname: string;
          roles: PlayerRole[];
          mmr: number | null;
          rankLabel: string | null;
        }
      | undefined;

    if (input.source === "AUTO_TIMEOUT") {
      const pool = await tx
        .select({
          id: players.id,
          nickname: players.nickname,
          roles: players.roles,
          mmr: players.mmr,
          rankLabel: players.rankLabel,
        })
        .from(players)
        .where(
          and(
            eq(players.tournamentId, input.tournamentId),
            eq(players.status, "AVAILABLE"),
            eq(players.isCaptain, false),
            isNull(players.teamId),
          ),
        )
        .orderBy(asc(players.id));

      if (pool.length === 0) {
        await tx
          .update(draftSessions)
          .set({
            state: "PAUSED",
            turnStartedAt: null,
            turnEndsAt: null,
            pausedRemainingMs: tournament.draftPickSeconds * 1000,
            qstashScheduleMessageId: null,
            version: sql`${draftSessions.version} + 1`,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id));

        return {
          executed: false,
          code: "POOL_EXHAUSTED",
          error: "Nenhum jogador disponível para auto-pick.",
        };
      }

      selectedPlayerRow = pool[crypto.randomInt(0, pool.length)]!;
    } else {
      const [found] = await tx
        .select({
          id: players.id,
          nickname: players.nickname,
          roles: players.roles,
          mmr: players.mmr,
          rankLabel: players.rankLabel,
        })
        .from(players)
        .where(
          and(
            eq(players.id, input.playerId),
            eq(players.tournamentId, input.tournamentId),
            eq(players.status, "AVAILABLE"),
            eq(players.isCaptain, false),
            isNull(players.teamId),
          ),
        )
        .limit(1);
      selectedPlayerRow = found;
    }

    if (!selectedPlayerRow) {
      return {
        executed: false,
        code: "PLAYER_UNAVAILABLE",
        error: "Jogador indisponível para escolha.",
      };
    }

    const updatedPlayers = await tx
      .update(players)
      .set({
        status: "DRAFTED",
        teamId: activeTeamId,
        draftSlot: turn.targetRosterSlot,
      })
      .where(
        and(
          eq(players.id, selectedPlayerRow.id),
          eq(players.tournamentId, input.tournamentId),
          eq(players.status, "AVAILABLE"),
          eq(players.isCaptain, false),
          isNull(players.teamId),
        ),
      )
      .returning({ id: players.id });

    if (updatedPlayers.length !== 1) {
      return {
        executed: false,
        code: "PLAYER_UNAVAILABLE",
        error: "Jogador já foi escolhido por outro turno.",
      };
    }

    const pickId = crypto.randomUUID();
    const pickSource: PickSource = input.source;

    await tx.insert(draftPicks).values({
      id: pickId,
      draftSessionId: session.id,
      tournamentId: input.tournamentId,
      pickIndex: session.currentPickIndex,
      roundNumber: turn.roundNumber,
      pickInRound: turn.pickInRound,
      teamId: activeTeamId,
      playerId: selectedPlayerRow.id,
      pickSource,
      pickedAt: now,
    });

    const nextPickIndex = session.currentPickIndex + 1;
    const isCompleted = nextPickIndex >= totalPicks;
    let nextTurnEndsAt: number | null = null;
    let newTournamentStatus = tournament.status;
    let generatedMatches: MatchDTO[] | undefined;

    if (isCompleted) {
      await tx
        .update(draftSessions)
        .set({
          state: "COMPLETED",
          currentPickIndex: nextPickIndex,
          currentRound: TOTAL_DRAFT_ROUNDS,
          currentTeamId: null,
          turnStartedAt: null,
          turnEndsAt: null,
          pausedRemainingMs: null,
          qstashScheduleMessageId: null,
          version: sql`${draftSessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(draftSessions.id, session.id));

      newTournamentStatus = "GROUP_STAGE";
      await tx
        .update(tournaments)
        .set({ status: "GROUP_STAGE", updatedAt: now })
        .where(eq(tournaments.id, input.tournamentId));

      const orderedTeams = await tx
        .select({ id: teams.id })
        .from(teams)
        .where(eq(teams.tournamentId, input.tournamentId))
        .orderBy(asc(teams.draftOrder));

      const rrMatches = generateRoundRobinMatches(
        orderedTeams,
        tournament.groupBestOf as GroupSeriesBestOf,
      );

      if (rrMatches.length > 0) {
        await tx.insert(matches).values(
          rrMatches.map((m) => ({
            id: crypto.randomUUID(),
            tournamentId: input.tournamentId,
            stage: m.stage,
            bracketSlot: m.bracketSlot,
            roundNumber: m.roundNumber,
            matchOrder: m.matchOrder,
            bestOf: m.bestOf,
            teamAId: m.teamAId,
            teamBId: m.teamBId,
            status: m.status,
            createdAt: now,
          })),
        );
      }

      generatedMatches = await getTournamentMatchesPublic(
        input.tournamentId,
        tx,
      );
    } else {
      const nextTurn = resolveSnakeTurn(nextPickIndex, session.totalTeams);
      const [nextTeam] = await tx
        .select({ id: teams.id })
        .from(teams)
        .where(
          and(
            eq(teams.tournamentId, input.tournamentId),
            eq(teams.draftOrder, nextTurn.targetDraftOrder),
          ),
        )
        .limit(1);

      if (!nextTeam) {
        throw new Error(
          `Missing team with draftOrder ${nextTurn.targetDraftOrder} in tournament ${input.tournamentId}`,
        );
      }

      if (session.state === "ACTIVE") {
        nextTurnEndsAt = now + tournament.draftPickSeconds * 1000;
        await tx
          .update(draftSessions)
          .set({
            currentPickIndex: nextPickIndex,
            currentRound: nextTurn.roundNumber,
            currentTeamId: nextTeam.id,
            turnStartedAt: now,
            turnEndsAt: nextTurnEndsAt,
            pausedRemainingMs: null,
            qstashScheduleMessageId: null,
            version: sql`${draftSessions.version} + 1`,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id));
      } else {
        await tx
          .update(draftSessions)
          .set({
            currentPickIndex: nextPickIndex,
            currentRound: nextTurn.roundNumber,
            currentTeamId: nextTeam.id,
            turnStartedAt: null,
            turnEndsAt: null,
            pausedRemainingMs: tournament.draftPickSeconds * 1000,
            qstashScheduleMessageId: null,
            version: sql`${draftSessions.version} + 1`,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id));
      }
    }

    const updatedSession = (await getTournamentDraftSessionPublic(
      input.tournamentId,
      undefined,
      tx,
    ))!;
    const pickDto: DraftPickDTO = {
      id: pickId,
      pickIndex: session.currentPickIndex,
      roundNumber: turn.roundNumber,
      pickInRound: turn.pickInRound,
      teamId: activeTeamId,
      playerId: selectedPlayerRow.id,
      playerNickname: selectedPlayerRow.nickname,
      playerRoles: normalizeRoles(selectedPlayerRow.roles),
      playerMmr: selectedPlayerRow.mmr,
      playerRankLabel: selectedPlayerRow.rankLabel,
      pickSource,
      pickedAt: now,
    };

    const event = await recordTournamentEventInTx(
      tx,
      input.tournamentId,
      {
        type: "draft_pick_committed",
        pick: pickDto,
        draftSession: updatedSession,
        tournamentStatus: newTournamentStatus,
        ...(generatedMatches ? { generatedMatches } : {}),
      },
      now,
    );

    return {
      executed: true,
      completed: isCompleted,
      tournamentSlug: tournament.slug,
      nextPickIndex,
      nextTurnEndsAt,
      nextVersion,
      previousQstashMessageId,
      event,
      pick: pickDto,
      draftSession: updatedSession,
      generatedMatches,
    };
  });
}
