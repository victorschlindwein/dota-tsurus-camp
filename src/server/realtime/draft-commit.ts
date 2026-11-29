import crypto from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, sqlite } from "@/server/db/client";
import {
  draftPicks,
  draftSessions,
  matches,
  players,
  teams,
  tournaments,
} from "@/server/db/schema";
import { parseRolesJson } from "@/lib/utils";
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
import type { GroupSeriesBestOf, PickSource } from "@/types/domain";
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
      nextPickIndex: number;
      nextTurnEndsAt: number | null;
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
    };

/**
 * Executes an atomic Snake Draft pick (CAPTAIN, AUTO_TIMEOUT, or ADMIN_OVERRIDE)
 * inside a SQLite IMMEDIATE write transaction to eliminate race conditions.
 */
export function executeAtomicDraftPick(
  input: CommitPickInput,
): CommitPickOutcome {
  const runTx = sqlite.transaction((): CommitPickOutcome => {
    const now = Date.now();
    const tournament = db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, input.tournamentId))
      .get();

    if (!tournament) {
      return {
        executed: false,
        code: "NOT_FOUND",
        error: "Campeonato não encontrado.",
      };
    }

    const session = db
      .select()
      .from(draftSessions)
      .where(eq(draftSessions.tournamentId, input.tournamentId))
      .get();

    if (!session) {
      return {
        executed: false,
        code: "NOT_FOUND",
        error: "Sessão de draft não encontrada.",
      };
    }

    if (input.source === "AUTO_TIMEOUT") {
      if (
        session.state !== "ACTIVE" ||
        session.currentPickIndex !== input.expectedPickIndex ||
        session.turnEndsAt === null ||
        now < session.turnEndsAt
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
          rolesJson: string;
          mmr: number | null;
          rankLabel: string | null;
        }
      | undefined;

    if (input.source === "AUTO_TIMEOUT") {
      const pool = db
        .select({
          id: players.id,
          nickname: players.nickname,
          rolesJson: players.rolesJson,
          mmr: players.mmr,
          rankLabel: players.rankLabel,
        })
        .from(players)
        .where(
          and(
            eq(players.tournamentId, input.tournamentId),
            eq(players.status, "AVAILABLE"),
            eq(players.isCaptain, 0),
            isNull(players.teamId),
          ),
        )
        .orderBy(asc(players.id))
        .all();

      if (pool.length === 0) {
        // Failsafe pause if pool unexpectedly exhausted
        db.update(draftSessions)
          .set({
            state: "PAUSED",
            turnStartedAt: null,
            turnEndsAt: null,
            pausedRemainingMs: tournament.draftPickSeconds * 1000,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id))
          .run();

        return {
          executed: false,
          code: "POOL_EXHAUSTED",
          error: "Nenhum jogador disponível para auto-pick.",
        };
      }

      selectedPlayerRow = pool[crypto.randomInt(0, pool.length)]!;
    } else {
      selectedPlayerRow = db
        .select({
          id: players.id,
          nickname: players.nickname,
          rolesJson: players.rolesJson,
          mmr: players.mmr,
          rankLabel: players.rankLabel,
        })
        .from(players)
        .where(
          and(
            eq(players.id, input.playerId),
            eq(players.tournamentId, input.tournamentId),
            eq(players.status, "AVAILABLE"),
            eq(players.isCaptain, 0),
            isNull(players.teamId),
          ),
        )
        .get();
    }

    if (!selectedPlayerRow) {
      return {
        executed: false,
        code: "PLAYER_UNAVAILABLE",
        error: "Jogador indisponível para escolha.",
      };
    }

    const updatePlayerRes = db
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
          eq(players.isCaptain, 0),
          isNull(players.teamId),
        ),
      )
      .run();

    if (updatePlayerRes.changes !== 1) {
      return {
        executed: false,
        code: "PLAYER_UNAVAILABLE",
        error: "Jogador já foi escolhido por outro turno.",
      };
    }

    const pickId = crypto.randomUUID();
    const pickSource: PickSource = input.source;

    db.insert(draftPicks)
      .values({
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
      })
      .run();

    const nextPickIndex = session.currentPickIndex + 1;
    const isCompleted = nextPickIndex >= totalPicks;
    let nextTurnEndsAt: number | null = null;
    let newTournamentStatus = tournament.status;
    let generatedMatches: MatchDTO[] | undefined;

    if (isCompleted) {
      db.update(draftSessions)
        .set({
          state: "COMPLETED",
          currentPickIndex: nextPickIndex,
          currentRound: TOTAL_DRAFT_ROUNDS,
          currentTeamId: null,
          turnStartedAt: null,
          turnEndsAt: null,
          pausedRemainingMs: null,
          updatedAt: now,
        })
        .where(eq(draftSessions.id, session.id))
        .run();

      newTournamentStatus = "GROUP_STAGE";
      db.update(tournaments)
        .set({ status: "GROUP_STAGE", updatedAt: now })
        .where(eq(tournaments.id, input.tournamentId))
        .run();

      const orderedTeams = db
        .select({ id: teams.id })
        .from(teams)
        .where(eq(teams.tournamentId, input.tournamentId))
        .orderBy(asc(teams.draftOrder))
        .all();

      const rrMatches = generateRoundRobinMatches(
        orderedTeams,
        tournament.groupBestOf as GroupSeriesBestOf,
      );

      for (const m of rrMatches) {
        db.insert(matches)
          .values({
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
          })
          .run();
      }

      generatedMatches = getTournamentMatchesPublic(input.tournamentId);
    } else {
      const nextTurn = resolveSnakeTurn(nextPickIndex, session.totalTeams);
      const nextTeam = db
        .select({ id: teams.id })
        .from(teams)
        .where(
          and(
            eq(teams.tournamentId, input.tournamentId),
            eq(teams.draftOrder, nextTurn.targetDraftOrder),
          ),
        )
        .get();

      if (!nextTeam) {
        throw new Error(
          `Missing team with draftOrder ${nextTurn.targetDraftOrder} in tournament ${input.tournamentId}`,
        );
      }

      if (session.state === "ACTIVE") {
        nextTurnEndsAt = now + tournament.draftPickSeconds * 1000;
        db.update(draftSessions)
          .set({
            currentPickIndex: nextPickIndex,
            currentRound: nextTurn.roundNumber,
            currentTeamId: nextTeam.id,
            turnStartedAt: now,
            turnEndsAt: nextTurnEndsAt,
            pausedRemainingMs: null,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id))
          .run();
      } else {
        // Keep PAUSED state on ADMIN_OVERRIDE when paused
        db.update(draftSessions)
          .set({
            currentPickIndex: nextPickIndex,
            currentRound: nextTurn.roundNumber,
            currentTeamId: nextTeam.id,
            turnStartedAt: null,
            turnEndsAt: null,
            pausedRemainingMs: tournament.draftPickSeconds * 1000,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id))
          .run();
      }
    }

    const updatedSession = getTournamentDraftSessionPublic(input.tournamentId)!;
    const pickDto: DraftPickDTO = {
      id: pickId,
      pickIndex: session.currentPickIndex,
      roundNumber: turn.roundNumber,
      pickInRound: turn.pickInRound,
      teamId: activeTeamId,
      playerId: selectedPlayerRow.id,
      playerNickname: selectedPlayerRow.nickname,
      playerRoles: parseRolesJson(selectedPlayerRow.rolesJson),
      playerMmr: selectedPlayerRow.mmr,
      playerRankLabel: selectedPlayerRow.rankLabel,
      pickSource,
      pickedAt: now,
    };

    const event = recordTournamentEventInTx(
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
      nextPickIndex,
      nextTurnEndsAt,
      event,
      pick: pickDto,
      draftSession: updatedSession,
      generatedMatches,
    };
  });

  return runTx.immediate();
}
