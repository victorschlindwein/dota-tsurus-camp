"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import {
  draftPicks,
  draftSessions,
  matches,
  players,
  tournaments,
} from "@/server/db/schema";
import { requireAdmin } from "@/server/auth/admin";
import { requireCaptainForTeam } from "@/server/auth/session";
import { executeAtomicDraftPick } from "@/server/realtime/draft-commit";
import {
  applyDraftScheduleTransition,
  cancelDraftTimeout,
} from "@/server/realtime/qstash-scheduler";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";
import {
  getTournamentDraftPicksPublic,
  getTournamentDraftSessionPublic,
  getTournamentMatchesPublic,
  getTournamentPlayersPublic,
  getTournamentTeamsPublic,
  recordTournamentEventInTx,
} from "@/server/realtime/snapshot-builder";
import {
  TOTAL_DRAFT_ROUNDS,
  resolveSnakeTurn,
  validateDraftPreconditions,
} from "./draft-engine";
import {
  adminOverridePickSchema,
  adminReplacePickSchema,
  adminRevertLastPickSchema,
  adminSetDraftStateSchema,
  pauseDraftSchema,
  resumeDraftSchema,
  startDraftSchema,
  submitCaptainPickSchema,
} from "./draft-schemas";
import type { TournamentStatus } from "@/types/domain";
import type { TournamentLiveEvent } from "@/types/realtime";

function revalidateDraftAndTournamentPaths(slug: string): void {
  revalidatePath("/");
  revalidatePath(`/t/${slug}`);
  revalidatePath(`/t/${slug}/draft`);
  revalidatePath(`/t/${slug}/bracket`);
  revalidatePath(`/admin/t/${slug}`);
}

export type DraftControlResult =
  { ok: true } | { ok: false; code: string; error: string };

export async function startDraftAction(
  input: unknown,
): Promise<DraftControlResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = startDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;
  let scheduledTurnEndsAt: number | null = null;
  let previousQstashMessageId: string | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<DraftControlResult> => {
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

      if (t.status !== "DRAFT_PENDING") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error:
            "O draft só pode ser iniciado a partir do estado DRAFT_PENDING.",
        };
      }

      const publicPlayers = await getTournamentPlayersPublic(t.id, tx);
      const publicTeams = await getTournamentTeamsPublic(
        t.id,
        publicPlayers,
        tx,
      );

      const preconditions = validateDraftPreconditions({
        tournamentId: t.id,
        teams: publicTeams,
        players: publicPlayers,
      });

      if (!preconditions.ok) {
        return preconditions;
      }

      const [existingSession] = await tx
        .select({
          id: draftSessions.id,
          qstashScheduleMessageId: draftSessions.qstashScheduleMessageId,
        })
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .limit(1);

      if (existingSession) {
        previousQstashMessageId =
          existingSession.qstashScheduleMessageId ?? null;
        await tx
          .delete(draftSessions)
          .where(eq(draftSessions.id, existingSession.id));
      }

      const firstTeam = preconditions.orderedTeams[0]!;
      const turnEndsAt = now + t.draftPickSeconds * 1000;
      scheduledTurnEndsAt = turnEndsAt;

      await tx.insert(draftSessions).values({
        id: crypto.randomUUID(),
        tournamentId: t.id,
        state: "ACTIVE",
        totalTeams: preconditions.totalTeams,
        totalRounds: TOTAL_DRAFT_ROUNDS,
        currentPickIndex: 0,
        currentRound: 1,
        currentTeamId: firstTeam.id,
        turnStartedAt: now,
        turnEndsAt,
        pausedRemainingMs: null,
        eventSeq: 0,
        qstashScheduleMessageId: null,
        version: 1,
        updatedAt: now,
      });

      await tx
        .update(tournaments)
        .set({ status: "DRAFT_ACTIVE", updatedAt: now })
        .where(eq(tournaments.id, t.id));

      const sessionDto = (await getTournamentDraftSessionPublic(
        t.id,
        publicTeams,
        tx,
      ))!;
      emitted = await recordTournamentEventInTx(
        tx,
        t.id,
        {
          type: "draft_state_changed",
          draftSession: sessionDto,
          tournamentStatus: "DRAFT_ACTIVE",
        },
        now,
      );

      return { ok: true };
    },
  );

  if (txResult.ok && emitted && scheduledTurnEndsAt !== null) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    await applyDraftScheduleTransition({
      tournamentId: parsed.data.tournamentId,
      previousMessageId: previousQstashMessageId,
      nextState: "ACTIVE",
      expectedPickIndex: 0,
      expectedVersion: 1,
      turnEndsAt: scheduledTurnEndsAt,
    });
    revalidateDraftAndTournamentPaths(slug);
  }

  return txResult;
}

export async function pauseDraftAction(
  input: unknown,
): Promise<DraftControlResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = pauseDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;
  let previousQstashMessageId: string | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<DraftControlResult> => {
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

      const [session] = await tx
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .for("update")
        .limit(1);
      if (!session || session.state !== "ACTIVE") {
        return {
          ok: false,
          code: "INVALID_STATE",
          error: "Apenas um draft ativo pode ser pausado.",
        };
      }

      previousQstashMessageId = session.qstashScheduleMessageId ?? null;
      const remainingMs = Math.max(1000, (session.turnEndsAt ?? now) - now);
      await tx
        .update(draftSessions)
        .set({
          state: "PAUSED",
          turnStartedAt: null,
          turnEndsAt: null,
          pausedRemainingMs: remainingMs,
          qstashScheduleMessageId: null,
          version: sql`${draftSessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(draftSessions.id, session.id));

      const sessionDto = (await getTournamentDraftSessionPublic(
        t.id,
        undefined,
        tx,
      ))!;
      emitted = await recordTournamentEventInTx(
        tx,
        t.id,
        {
          type: "draft_state_changed",
          draftSession: sessionDto,
          tournamentStatus: t.status as TournamentStatus,
        },
        now,
      );

      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await cancelDraftTimeout(previousQstashMessageId);
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateDraftAndTournamentPaths(slug);
  }

  return txResult;
}

export async function resumeDraftAction(
  input: unknown,
): Promise<DraftControlResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = resumeDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;
  let scheduledPickIndex = 0;
  let scheduledTurnEndsAt = 0;
  let scheduledNextVersion = 1;
  let previousQstashMessageId: string | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<DraftControlResult> => {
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

      const [session] = await tx
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .for("update")
        .limit(1);
      if (!session || session.state !== "PAUSED") {
        return {
          ok: false,
          code: "INVALID_STATE",
          error: "Apenas um draft pausado pode ser retomado.",
        };
      }

      previousQstashMessageId = session.qstashScheduleMessageId ?? null;
      const remainingMs = Math.max(
        1000,
        session.pausedRemainingMs ?? t.draftPickSeconds * 1000,
      );
      const turnEndsAt = now + remainingMs;
      scheduledPickIndex = session.currentPickIndex;
      scheduledTurnEndsAt = turnEndsAt;
      scheduledNextVersion = session.version + 1;

      await tx
        .update(draftSessions)
        .set({
          state: "ACTIVE",
          turnStartedAt: now,
          turnEndsAt,
          pausedRemainingMs: null,
          qstashScheduleMessageId: null,
          version: sql`${draftSessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(draftSessions.id, session.id));

      const sessionDto = (await getTournamentDraftSessionPublic(
        t.id,
        undefined,
        tx,
      ))!;
      emitted = await recordTournamentEventInTx(
        tx,
        t.id,
        {
          type: "draft_state_changed",
          draftSession: sessionDto,
          tournamentStatus: t.status as TournamentStatus,
        },
        now,
      );

      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    await applyDraftScheduleTransition({
      tournamentId: parsed.data.tournamentId,
      previousMessageId: previousQstashMessageId,
      nextState: "ACTIVE",
      expectedPickIndex: scheduledPickIndex,
      expectedVersion: scheduledNextVersion,
      turnEndsAt: scheduledTurnEndsAt,
    });
    revalidateDraftAndTournamentPaths(slug);
  }

  return txResult;
}

export async function submitCaptainPickAction(
  input: unknown,
): Promise<DraftControlResult> {
  const parsed = submitCaptainPickSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados de escolha inválidos.",
    };
  }

  const auth = await requireCaptainForTeam(
    parsed.data.tournamentId,
    parsed.data.teamId,
  );
  if (!auth.ok) {
    return auth;
  }

  const outcome = await executeAtomicDraftPick({
    source: "CAPTAIN",
    tournamentId: parsed.data.tournamentId,
    teamId: parsed.data.teamId,
    playerId: parsed.data.playerId,
  });

  if (!outcome.executed) {
    if (outcome.code === "TURN_EXPIRED") {
      const [currentSession] = await db
        .select({
          currentPickIndex: draftSessions.currentPickIndex,
          version: draftSessions.version,
        })
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, parsed.data.tournamentId))
        .limit(1);

      if (currentSession) {
        const autoOutcome = await executeAtomicDraftPick({
          source: "AUTO_TIMEOUT",
          tournamentId: parsed.data.tournamentId,
          expectedPickIndex: currentSession.currentPickIndex,
          expectedVersion: currentSession.version,
        });
        if (autoOutcome.executed) {
          await publishTournamentEvent(
            parsed.data.tournamentId,
            autoOutcome.event,
          );
          await applyDraftScheduleTransition({
            tournamentId: parsed.data.tournamentId,
            previousMessageId: autoOutcome.previousQstashMessageId,
            nextState: autoOutcome.completed
              ? "COMPLETED"
              : autoOutcome.draftSession.state,
            expectedPickIndex: autoOutcome.nextPickIndex,
            expectedVersion: autoOutcome.nextVersion,
            turnEndsAt: autoOutcome.nextTurnEndsAt,
          });
          revalidateDraftAndTournamentPaths(autoOutcome.tournamentSlug);
        }
      }
    }
    return { ok: false, code: outcome.code, error: outcome.error };
  }

  await publishTournamentEvent(parsed.data.tournamentId, outcome.event);
  await applyDraftScheduleTransition({
    tournamentId: parsed.data.tournamentId,
    previousMessageId: outcome.previousQstashMessageId,
    nextState: outcome.completed ? "COMPLETED" : outcome.draftSession.state,
    expectedPickIndex: outcome.nextPickIndex,
    expectedVersion: outcome.nextVersion,
    turnEndsAt: outcome.nextTurnEndsAt,
  });
  revalidateDraftAndTournamentPaths(outcome.tournamentSlug);

  return { ok: true };
}

export async function adminOverridePickAction(
  input: unknown,
): Promise<DraftControlResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = adminOverridePickSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  const outcome = await executeAtomicDraftPick({
    source: "ADMIN_OVERRIDE",
    tournamentId: parsed.data.tournamentId,
    playerId: parsed.data.playerId,
  });

  if (!outcome.executed) {
    return { ok: false, code: outcome.code, error: outcome.error };
  }

  await publishTournamentEvent(parsed.data.tournamentId, outcome.event);
  await applyDraftScheduleTransition({
    tournamentId: parsed.data.tournamentId,
    previousMessageId: outcome.previousQstashMessageId,
    nextState: outcome.completed ? "COMPLETED" : outcome.draftSession.state,
    expectedPickIndex: outcome.nextPickIndex,
    expectedVersion: outcome.nextVersion,
    turnEndsAt: outcome.nextTurnEndsAt,
  });
  revalidateDraftAndTournamentPaths(outcome.tournamentSlug);

  return { ok: true };
}

export async function adminRevertLastPickAction(
  input: unknown,
): Promise<DraftControlResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = adminRevertLastPickSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;
  let previousQstashMessageId: string | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<DraftControlResult> => {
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

      if (t.status === "PLAYOFFS" || t.status === "FINISHED") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error:
            "Reverta os playoffs para a fase de grupos antes de alterar o draft.",
        };
      }

      const [session] = await tx
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .for("update")
        .limit(1);
      if (!session || session.currentPickIndex <= 0) {
        return {
          ok: false,
          code: "NO_PICKS_TO_REVERT",
          error: "Não há escolhas realizadas para reverter.",
        };
      }

      if (session.state === "COMPLETED" || t.status === "GROUP_STAGE") {
        const existingGroupMatches = (
          await getTournamentMatchesPublic(t.id, tx)
        ).filter((m) => m.stage === "GROUP_STAGE");
        if (
          existingGroupMatches.some(
            (m) => m.status === "LIVE" || m.status === "FINISHED",
          )
        ) {
          return {
            ok: false,
            code: "GROUP_MATCHES_STARTED",
            error:
              "Não é possível reabrir o draft pois já existem partidas da fase de grupos iniciadas ou finalizadas.",
          };
        }

        await tx
          .delete(matches)
          .where(
            and(
              eq(matches.tournamentId, t.id),
              eq(matches.stage, "GROUP_STAGE"),
            ),
          );

        await tx
          .update(tournaments)
          .set({ status: "DRAFT_ACTIVE", updatedAt: now })
          .where(eq(tournaments.id, t.id));
      }

      const targetPickIndex = session.currentPickIndex - 1;
      const [lastPick] = await tx
        .select()
        .from(draftPicks)
        .where(
          and(
            eq(draftPicks.draftSessionId, session.id),
            eq(draftPicks.pickIndex, targetPickIndex),
          ),
        )
        .limit(1);

      if (!lastPick) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Registro do último pick não encontrado.",
        };
      }

      await tx.delete(draftPicks).where(eq(draftPicks.id, lastPick.id));

      await tx
        .update(players)
        .set({
          status: "AVAILABLE",
          teamId: null,
          draftSlot: null,
        })
        .where(eq(players.id, lastPick.playerId));

      previousQstashMessageId = session.qstashScheduleMessageId ?? null;
      const turn = resolveSnakeTurn(targetPickIndex, session.totalTeams);
      await tx
        .update(draftSessions)
        .set({
          state: "PAUSED",
          currentPickIndex: targetPickIndex,
          currentRound: turn.roundNumber,
          currentTeamId: lastPick.teamId,
          turnStartedAt: null,
          turnEndsAt: null,
          pausedRemainingMs: t.draftPickSeconds * 1000,
          qstashScheduleMessageId: null,
          version: sql`${draftSessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(draftSessions.id, session.id));

      const allPlayers = await getTournamentPlayersPublic(t.id, tx);
      const updatedTeams = await getTournamentTeamsPublic(t.id, allPlayers, tx);
      const availablePool = allPlayers.filter(
        (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
      );
      const updatedSession = (await getTournamentDraftSessionPublic(
        t.id,
        updatedTeams,
        tx,
      ))!;
      const updatedPicks = await getTournamentDraftPicksPublic(t.id, tx);
      const updatedMatches = await getTournamentMatchesPublic(t.id, tx);

      emitted = await recordTournamentEventInTx(
        tx,
        t.id,
        {
          type: "draft_corrected",
          draftSession: updatedSession,
          picks: updatedPicks,
          availablePool,
          teams: updatedTeams,
          tournamentStatus: "DRAFT_ACTIVE",
          matches: updatedMatches,
        },
        now,
      );

      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await cancelDraftTimeout(previousQstashMessageId);
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateDraftAndTournamentPaths(slug);
  }

  return txResult;
}

export async function adminReplacePickAction(
  input: unknown,
): Promise<DraftControlResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = adminReplacePickSchema.safeParse(input);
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
    async (tx): Promise<DraftControlResult> => {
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

      const [session] = await tx
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .for("update")
        .limit(1);
      if (!session) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Sessão de draft não encontrada.",
        };
      }

      const [pick] = await tx
        .select()
        .from(draftPicks)
        .where(
          and(
            eq(draftPicks.draftSessionId, session.id),
            eq(draftPicks.pickIndex, parsed.data.pickIndex),
          ),
        )
        .limit(1);
      if (!pick) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: `Pick #${parsed.data.pickIndex + 1} não encontrado.`,
        };
      }

      if (pick.playerId === parsed.data.newPlayerId) {
        return { ok: true };
      }

      const [newPlayer] = await tx
        .select()
        .from(players)
        .where(
          and(
            eq(players.id, parsed.data.newPlayerId),
            eq(players.tournamentId, t.id),
            eq(players.status, "AVAILABLE"),
            eq(players.isCaptain, false),
            isNull(players.teamId),
          ),
        )
        .limit(1);

      if (!newPlayer) {
        return {
          ok: false,
          code: "PLAYER_UNAVAILABLE",
          error: "Novo jogador não está disponível para substituição.",
        };
      }

      const turn = resolveSnakeTurn(pick.pickIndex, session.totalTeams);

      // Release old player first so unique(team_id, draft_slot) stays satisfied
      await tx
        .update(players)
        .set({
          status: "AVAILABLE",
          teamId: null,
          draftSlot: null,
        })
        .where(eq(players.id, pick.playerId));

      await tx
        .update(players)
        .set({
          status: "DRAFTED",
          teamId: pick.teamId,
          draftSlot: turn.targetRosterSlot,
        })
        .where(eq(players.id, newPlayer.id));

      await tx
        .update(draftPicks)
        .set({
          playerId: newPlayer.id,
          pickSource: "ADMIN_OVERRIDE",
          pickedAt: now,
        })
        .where(eq(draftPicks.id, pick.id));

      const allPlayers = await getTournamentPlayersPublic(t.id, tx);
      const updatedTeams = await getTournamentTeamsPublic(t.id, allPlayers, tx);
      const availablePool = allPlayers.filter(
        (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
      );
      const updatedSession = (await getTournamentDraftSessionPublic(
        t.id,
        updatedTeams,
        tx,
      ))!;
      const updatedPicks = await getTournamentDraftPicksPublic(t.id, tx);
      const updatedMatches = await getTournamentMatchesPublic(t.id, tx);

      emitted = await recordTournamentEventInTx(
        tx,
        t.id,
        {
          type: "draft_corrected",
          draftSession: updatedSession,
          picks: updatedPicks,
          availablePool,
          teams: updatedTeams,
          tournamentStatus: t.status as TournamentStatus,
          matches: updatedMatches,
        },
        now,
      );

      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateDraftAndTournamentPaths(slug);
  }

  return txResult;
}

export async function adminSetDraftStateAction(
  input: unknown,
): Promise<DraftControlResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = adminSetDraftStateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;
  let previousQstashMessageId: string | null = null;
  let nextVersion = 1;
  let nextWatchdog: { active: boolean; pickIndex: number; turnEndsAt: number } =
    {
      active: false,
      pickIndex: 0,
      turnEndsAt: 0,
    };

  const txResult = await db.transaction(
    async (tx): Promise<DraftControlResult> => {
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

      const [session] = await tx
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .for("update")
        .limit(1);
      if (
        !session ||
        (session.state !== "ACTIVE" && session.state !== "PAUSED")
      ) {
        return {
          ok: false,
          code: "INVALID_STATE",
          error: "O draft precisa estar em andamento ou pausado.",
        };
      }

      previousQstashMessageId = session.qstashScheduleMessageId ?? null;
      nextVersion = session.version + 1;
      const targetState = parsed.data.state ?? session.state;
      const existingRemainingMs =
        session.state === "ACTIVE"
          ? Math.max(1000, (session.turnEndsAt ?? now) - now)
          : Math.max(
              1000,
              session.pausedRemainingMs ?? t.draftPickSeconds * 1000,
            );

      const remainingMs =
        parsed.data.remainingSeconds !== undefined
          ? parsed.data.remainingSeconds * 1000
          : existingRemainingMs;

      if (targetState === "ACTIVE") {
        const turnEndsAt = now + remainingMs;
        await tx
          .update(draftSessions)
          .set({
            state: "ACTIVE",
            turnStartedAt: now,
            turnEndsAt,
            pausedRemainingMs: null,
            qstashScheduleMessageId: null,
            version: sql`${draftSessions.version} + 1`,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id));
        nextWatchdog = {
          active: true,
          pickIndex: session.currentPickIndex,
          turnEndsAt,
        };
      } else {
        await tx
          .update(draftSessions)
          .set({
            state: "PAUSED",
            turnStartedAt: null,
            turnEndsAt: null,
            pausedRemainingMs: remainingMs,
            qstashScheduleMessageId: null,
            version: sql`${draftSessions.version} + 1`,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id));
        nextWatchdog = { active: false, pickIndex: 0, turnEndsAt: 0 };
      }

      const updatedSession = (await getTournamentDraftSessionPublic(
        t.id,
        undefined,
        tx,
      ))!;
      emitted = await recordTournamentEventInTx(
        tx,
        t.id,
        {
          type: "draft_state_changed",
          draftSession: updatedSession,
          tournamentStatus: t.status as TournamentStatus,
        },
        now,
      );

      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    await applyDraftScheduleTransition({
      tournamentId: parsed.data.tournamentId,
      previousMessageId: previousQstashMessageId,
      nextState: nextWatchdog.active ? "ACTIVE" : "PAUSED",
      expectedPickIndex: nextWatchdog.pickIndex,
      expectedVersion: nextVersion,
      turnEndsAt: nextWatchdog.active ? nextWatchdog.turnEndsAt : null,
    });
    revalidateDraftAndTournamentPaths(slug);
  }

  return txResult;
}
