"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, type DbExecutor } from "@/server/db/client";
import { matches, tournaments } from "@/server/db/schema";
import { requireAdmin } from "@/server/auth/admin";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";
import {
  getTournamentMatchesPublic,
  getTournamentTeamsPublic,
  recordTournamentEventInTx,
} from "@/server/realtime/snapshot-builder";
import { applyPlayoffMatchMutation } from "@/features/tournament/bracket-engine";
import {
  computeGroupStandings,
  validateMatchScore,
} from "@/features/tournament/standings-engine";
import {
  adminForceMatchWinnerSchema,
  adminRevertMatchSchema,
  recordMatchResultSchema,
  setMatchLiveSchema,
} from "./match-schemas";
import type { MatchBestOf, MatchStage, TournamentStatus } from "@/types/domain";
import type { MatchDTO, TournamentLiveEvent } from "@/types/realtime";

function revalidateMatchPaths(slug: string): void {
  revalidatePath("/");
  revalidatePath(`/t/${slug}`);
  revalidatePath(`/t/${slug}/bracket`);
  revalidatePath(`/admin/t/${slug}`);
}

export type MatchMutationResult =
  | { ok: true }
  | {
      ok: false;
      code: string;
      error: string;
      impactedBracketSlots?: string[];
    };

async function buildMatchUpdatedEventInTx(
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

  return recordTournamentEventInTx(
    executor,
    tournamentId,
    {
      type: "match_updated",
      updatedMatches,
      standings,
      hasUnresolvedTie,
      tournamentStatus,
    },
    now,
  );
}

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

  const txResult = await db.transaction(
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

      const [matchRow] = await tx
        .select()
        .from(matches)
        .where(
          and(
            eq(matches.id, parsed.data.matchId),
            eq(matches.tournamentId, t.id),
          ),
        )
        .limit(1);

      if (!matchRow) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Partida não encontrada.",
        };
      }

      if (!matchRow.teamAId || !matchRow.teamBId) {
        return {
          ok: false,
          code: "TEAMS_NOT_DEFINED",
          error:
            "Ambos os times precisam estar definidos para iniciar a partida.",
        };
      }

      if (matchRow.status === "FINISHED") {
        return {
          ok: false,
          code: "MATCH_ALREADY_FINISHED",
          error: "Reverta a partida antes de marcá-la como ao vivo novamente.",
        };
      }

      const nextStatus = parsed.data.isLive ? "LIVE" : "READY";
      await tx
        .update(matches)
        .set({ status: nextStatus })
        .where(eq(matches.id, matchRow.id));

      const updatedMatch = (await getTournamentMatchesPublic(t.id, tx)).find(
        (m) => m.id === matchRow.id,
      )!;
      emitted = await buildMatchUpdatedEventInTx(
        tx,
        t.id,
        [updatedMatch],
        t.status as TournamentStatus,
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

async function persistPlayoffUpdatedMatches(
  executor: DbExecutor,
  updatedMatches: MatchDTO[],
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

  const txResult = await db.transaction(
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
          error: "A partida ainda não possui ambos os times definidos.",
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

      const killsTeamA = parsed.data.isWalkover ? 0 : parsed.data.killsTeamA;
      const killsTeamB = parsed.data.isWalkover ? 0 : parsed.data.killsTeamB;

      const scoreCheck = validateMatchScore({
        bestOf: target.bestOf as MatchBestOf,
        stage: target.stage as MatchStage,
        scoreTeamA: parsed.data.scoreTeamA,
        scoreTeamB: parsed.data.scoreTeamB,
        killsTeamA,
        killsTeamB,
        isWalkover: parsed.data.isWalkover,
        teamAId: target.teamAId,
        teamBId: target.teamBId,
      });

      if (!scoreCheck.ok) {
        return scoreCheck;
      }

      if (target.stage === "GROUP_STAGE") {
        await tx
          .update(matches)
          .set({
            scoreTeamA: parsed.data.scoreTeamA,
            scoreTeamB: parsed.data.scoreTeamB,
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
          code: "INVALID_SCORE",
          error: "Partidas de playoffs exigem um vencedor definido.",
        };
      }

      const cascade = applyPlayoffMatchMutation(allMatches, {
        type: "SET_RESULT",
        matchId: target.id,
        scoreTeamA: parsed.data.scoreTeamA,
        scoreTeamB: parsed.data.scoreTeamB,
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

      await persistPlayoffUpdatedMatches(tx, cascade.updatedMatches);
      await tx
        .update(tournaments)
        .set({ status: cascade.tournamentStatus, updatedAt: now })
        .where(eq(tournaments.id, t.id));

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

  const txResult = await db.transaction(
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

      await persistPlayoffUpdatedMatches(tx, cascade.updatedMatches);
      await tx
        .update(tournaments)
        .set({ status: cascade.tournamentStatus, updatedAt: now })
        .where(eq(tournaments.id, t.id));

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

  const txResult = await db.transaction(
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

      if (target.stage === "GROUP_STAGE") {
        if (t.status !== "GROUP_STAGE") {
          return {
            ok: false,
            code: "INVALID_TOURNAMENT_PHASE",
            error:
              "Reverta os playoffs para a fase de grupos antes de reverter partidas de grupo.",
          };
        }

        await tx
          .update(matches)
          .set({
            scoreTeamA: 0,
            scoreTeamB: 0,
            killsTeamA: 0,
            killsTeamB: 0,
            isWalkover: false,
            winnerTeamId: null,
            loserTeamId: null,
            finishedAt: null,
            status: target.teamAId && target.teamBId ? "READY" : "PENDING",
          })
          .where(eq(matches.id, target.id));

        const updatedMatch = (await getTournamentMatchesPublic(t.id, tx)).find(
          (m) => m.id === target.id,
        )!;
        emitted = await buildMatchUpdatedEventInTx(
          tx,
          t.id,
          [updatedMatch],
          t.status as TournamentStatus,
          now,
        );
        return { ok: true };
      }

      const cascade = applyPlayoffMatchMutation(allMatches, {
        type: "REVERT",
        matchId: target.id,
        confirmCascade: parsed.data.confirmCascade,
      });

      if (!cascade.ok) {
        return cascade;
      }

      await persistPlayoffUpdatedMatches(tx, cascade.updatedMatches);
      await tx
        .update(tournaments)
        .set({ status: cascade.tournamentStatus, updatedAt: now })
        .where(eq(tournaments.id, t.id));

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
