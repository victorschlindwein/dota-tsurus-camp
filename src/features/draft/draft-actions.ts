"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db, sqlite } from "@/server/db/client";
import {
  draftPicks,
  draftSessions,
  matches,
  players,
  teams,
  tournaments,
} from "@/server/db/schema";
import { requireAdmin } from "@/server/auth/admin";
import { verifyCaptainTokenHash } from "@/server/auth/captain";
import { executeAtomicDraftPick } from "@/server/realtime/draft-commit";
import { draftWatchdog } from "@/server/realtime/draft-watchdog";
import { tournamentEventBus } from "@/server/realtime/event-bus";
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

  const txResult = sqlite
    .transaction((): DraftControlResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();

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

      const publicPlayers = getTournamentPlayersPublic(t.id);
      const publicTeams = getTournamentTeamsPublic(t.id, publicPlayers);

      const preconditions = validateDraftPreconditions({
        tournamentId: t.id,
        teams: publicTeams,
        players: publicPlayers,
      });

      if (!preconditions.ok) {
        return preconditions;
      }

      const existingSession = db
        .select({ id: draftSessions.id })
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .get();

      if (existingSession) {
        db.delete(draftSessions)
          .where(eq(draftSessions.id, existingSession.id))
          .run();
      }

      const firstTeam = preconditions.orderedTeams[0]!;
      const turnEndsAt = now + t.draftPickSeconds * 1000;
      scheduledTurnEndsAt = turnEndsAt;

      db.insert(draftSessions)
        .values({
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
          updatedAt: now,
        })
        .run();

      db.update(tournaments)
        .set({ status: "DRAFT_ACTIVE", updatedAt: now })
        .where(eq(tournaments.id, t.id))
        .run();

      const sessionDto = getTournamentDraftSessionPublic(t.id, publicTeams)!;
      emitted = recordTournamentEventInTx(
        t.id,
        {
          type: "draft_state_changed",
          draftSession: sessionDto,
          tournamentStatus: "DRAFT_ACTIVE",
        },
        now,
      );

      return { ok: true };
    })
    .immediate();

  if (txResult.ok && emitted && scheduledTurnEndsAt !== null) {
    draftWatchdog.schedule(parsed.data.tournamentId, 0, scheduledTurnEndsAt);
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const txResult = sqlite
    .transaction((): DraftControlResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      const session = db
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .get();
      if (!session || session.state !== "ACTIVE") {
        return {
          ok: false,
          code: "INVALID_STATE",
          error: "Apenas um draft ativo pode ser pausado.",
        };
      }

      const remainingMs = Math.max(1000, (session.turnEndsAt ?? now) - now);
      db.update(draftSessions)
        .set({
          state: "PAUSED",
          turnStartedAt: null,
          turnEndsAt: null,
          pausedRemainingMs: remainingMs,
          updatedAt: now,
        })
        .where(eq(draftSessions.id, session.id))
        .run();

      const sessionDto = getTournamentDraftSessionPublic(t.id)!;
      emitted = recordTournamentEventInTx(
        t.id,
        {
          type: "draft_state_changed",
          draftSession: sessionDto,
          tournamentStatus: t.status as TournamentStatus,
        },
        now,
      );

      return { ok: true };
    })
    .immediate();

  if (txResult.ok && emitted) {
    draftWatchdog.cancel(parsed.data.tournamentId);
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const txResult = sqlite
    .transaction((): DraftControlResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      const session = db
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .get();
      if (!session || session.state !== "PAUSED") {
        return {
          ok: false,
          code: "INVALID_STATE",
          error: "Apenas um draft pausado pode ser retomado.",
        };
      }

      const remainingMs = Math.max(
        1000,
        session.pausedRemainingMs ?? t.draftPickSeconds * 1000,
      );
      const turnEndsAt = now + remainingMs;
      scheduledPickIndex = session.currentPickIndex;
      scheduledTurnEndsAt = turnEndsAt;

      db.update(draftSessions)
        .set({
          state: "ACTIVE",
          turnStartedAt: now,
          turnEndsAt,
          pausedRemainingMs: null,
          updatedAt: now,
        })
        .where(eq(draftSessions.id, session.id))
        .run();

      const sessionDto = getTournamentDraftSessionPublic(t.id)!;
      emitted = recordTournamentEventInTx(
        t.id,
        {
          type: "draft_state_changed",
          draftSession: sessionDto,
          tournamentStatus: t.status as TournamentStatus,
        },
        now,
      );

      return { ok: true };
    })
    .immediate();

  if (txResult.ok && emitted) {
    draftWatchdog.schedule(
      parsed.data.tournamentId,
      scheduledPickIndex,
      scheduledTurnEndsAt,
    );
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const team = db
    .select({
      id: teams.id,
      tournamentId: teams.tournamentId,
      captainTokenHash: teams.captainTokenHash,
    })
    .from(teams)
    .where(
      and(
        eq(teams.id, parsed.data.teamId),
        eq(teams.tournamentId, parsed.data.tournamentId),
      ),
    )
    .get();

  if (
    !team ||
    !verifyCaptainTokenHash(parsed.data.token, team.captainTokenHash)
  ) {
    return {
      ok: false,
      code: "UNAUTHORIZED",
      error: "Token de capitão inválido para este time.",
    };
  }

  const outcome = executeAtomicDraftPick({
    source: "CAPTAIN",
    tournamentId: parsed.data.tournamentId,
    teamId: parsed.data.teamId,
    playerId: parsed.data.playerId,
  });

  if (!outcome.executed) {
    if (outcome.code === "TURN_EXPIRED") {
      const currentSession = db
        .select({ currentPickIndex: draftSessions.currentPickIndex })
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, parsed.data.tournamentId))
        .get();
      if (currentSession) {
        draftWatchdog.executeAutoPickTimeout(
          parsed.data.tournamentId,
          currentSession.currentPickIndex,
        );
      }
    }
    return { ok: false, code: outcome.code, error: outcome.error };
  }

  tournamentEventBus.publish(parsed.data.tournamentId, outcome.event);
  if (!outcome.completed && outcome.nextTurnEndsAt !== null) {
    draftWatchdog.schedule(
      parsed.data.tournamentId,
      outcome.nextPickIndex,
      outcome.nextTurnEndsAt,
    );
  } else {
    draftWatchdog.cancel(parsed.data.tournamentId);
  }

  const t = db
    .select({ slug: tournaments.slug })
    .from(tournaments)
    .where(eq(tournaments.id, parsed.data.tournamentId))
    .get();
  if (t) {
    revalidateDraftAndTournamentPaths(t.slug);
  }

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

  const outcome = executeAtomicDraftPick({
    source: "ADMIN_OVERRIDE",
    tournamentId: parsed.data.tournamentId,
    playerId: parsed.data.playerId,
  });

  if (!outcome.executed) {
    return { ok: false, code: outcome.code, error: outcome.error };
  }

  tournamentEventBus.publish(parsed.data.tournamentId, outcome.event);
  if (!outcome.completed && outcome.nextTurnEndsAt !== null) {
    draftWatchdog.schedule(
      parsed.data.tournamentId,
      outcome.nextPickIndex,
      outcome.nextTurnEndsAt,
    );
  } else {
    draftWatchdog.cancel(parsed.data.tournamentId);
  }

  const t = db
    .select({ slug: tournaments.slug })
    .from(tournaments)
    .where(eq(tournaments.id, parsed.data.tournamentId))
    .get();
  if (t) {
    revalidateDraftAndTournamentPaths(t.slug);
  }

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

  const txResult = sqlite
    .transaction((): DraftControlResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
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

      const session = db
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .get();
      if (!session || session.currentPickIndex <= 0) {
        return {
          ok: false,
          code: "NO_PICKS_TO_REVERT",
          error: "Não há escolhas realizadas para reverter.",
        };
      }

      if (session.state === "COMPLETED" || t.status === "GROUP_STAGE") {
        const existingGroupMatches = getTournamentMatchesPublic(t.id).filter(
          (m) => m.stage === "GROUP_STAGE",
        );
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

        db.delete(matches)
          .where(
            and(
              eq(matches.tournamentId, t.id),
              eq(matches.stage, "GROUP_STAGE"),
            ),
          )
          .run();

        db.update(tournaments)
          .set({ status: "DRAFT_ACTIVE", updatedAt: now })
          .where(eq(tournaments.id, t.id))
          .run();
      }

      const targetPickIndex = session.currentPickIndex - 1;
      const lastPick = db
        .select()
        .from(draftPicks)
        .where(
          and(
            eq(draftPicks.draftSessionId, session.id),
            eq(draftPicks.pickIndex, targetPickIndex),
          ),
        )
        .get();

      if (!lastPick) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Registro do último pick não encontrado.",
        };
      }

      db.delete(draftPicks).where(eq(draftPicks.id, lastPick.id)).run();

      db.update(players)
        .set({
          status: "AVAILABLE",
          teamId: null,
          draftSlot: null,
        })
        .where(eq(players.id, lastPick.playerId))
        .run();

      const turn = resolveSnakeTurn(targetPickIndex, session.totalTeams);
      db.update(draftSessions)
        .set({
          state: "PAUSED",
          currentPickIndex: targetPickIndex,
          currentRound: turn.roundNumber,
          currentTeamId: lastPick.teamId,
          turnStartedAt: null,
          turnEndsAt: null,
          pausedRemainingMs: t.draftPickSeconds * 1000,
          updatedAt: now,
        })
        .where(eq(draftSessions.id, session.id))
        .run();

      const allPlayers = getTournamentPlayersPublic(t.id);
      const updatedTeams = getTournamentTeamsPublic(t.id, allPlayers);
      const availablePool = allPlayers.filter(
        (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
      );
      const updatedSession = getTournamentDraftSessionPublic(
        t.id,
        updatedTeams,
      )!;
      const updatedPicks = getTournamentDraftPicksPublic(t.id);
      const updatedMatches = getTournamentMatchesPublic(t.id);

      emitted = recordTournamentEventInTx(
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
    })
    .immediate();

  if (txResult.ok && emitted) {
    draftWatchdog.cancel(parsed.data.tournamentId);
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const txResult = sqlite
    .transaction((): DraftControlResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      const session = db
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .get();
      if (!session) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Sessão de draft não encontrada.",
        };
      }

      const pick = db
        .select()
        .from(draftPicks)
        .where(
          and(
            eq(draftPicks.draftSessionId, session.id),
            eq(draftPicks.pickIndex, parsed.data.pickIndex),
          ),
        )
        .get();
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

      const newPlayer = db
        .select()
        .from(players)
        .where(
          and(
            eq(players.id, parsed.data.newPlayerId),
            eq(players.tournamentId, t.id),
            eq(players.status, "AVAILABLE"),
            eq(players.isCaptain, 0),
            isNull(players.teamId),
          ),
        )
        .get();

      if (!newPlayer) {
        return {
          ok: false,
          code: "PLAYER_UNAVAILABLE",
          error: "Novo jogador não está disponível para substituição.",
        };
      }

      const turn = resolveSnakeTurn(pick.pickIndex, session.totalTeams);

      // Release old player first so unique(team_id, draft_slot) stays satisfied
      db.update(players)
        .set({
          status: "AVAILABLE",
          teamId: null,
          draftSlot: null,
        })
        .where(eq(players.id, pick.playerId))
        .run();

      db.update(players)
        .set({
          status: "DRAFTED",
          teamId: pick.teamId,
          draftSlot: turn.targetRosterSlot,
        })
        .where(eq(players.id, newPlayer.id))
        .run();

      db.update(draftPicks)
        .set({
          playerId: newPlayer.id,
          pickSource: "ADMIN_OVERRIDE",
          pickedAt: now,
        })
        .where(eq(draftPicks.id, pick.id))
        .run();

      const allPlayers = getTournamentPlayersPublic(t.id);
      const updatedTeams = getTournamentTeamsPublic(t.id, allPlayers);
      const availablePool = allPlayers.filter(
        (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
      );
      const updatedSession = getTournamentDraftSessionPublic(
        t.id,
        updatedTeams,
      )!;
      const updatedPicks = getTournamentDraftPicksPublic(t.id);
      const updatedMatches = getTournamentMatchesPublic(t.id);

      emitted = recordTournamentEventInTx(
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
    })
    .immediate();

  if (txResult.ok && emitted) {
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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
  let nextWatchdog: { active: boolean; pickIndex: number; turnEndsAt: number } =
    {
      active: false,
      pickIndex: 0,
      turnEndsAt: 0,
    };

  const txResult = sqlite
    .transaction((): DraftControlResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      const session = db
        .select()
        .from(draftSessions)
        .where(eq(draftSessions.tournamentId, t.id))
        .get();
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
        db.update(draftSessions)
          .set({
            state: "ACTIVE",
            turnStartedAt: now,
            turnEndsAt,
            pausedRemainingMs: null,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id))
          .run();
        nextWatchdog = {
          active: true,
          pickIndex: session.currentPickIndex,
          turnEndsAt,
        };
      } else {
        db.update(draftSessions)
          .set({
            state: "PAUSED",
            turnStartedAt: null,
            turnEndsAt: null,
            pausedRemainingMs: remainingMs,
            updatedAt: now,
          })
          .where(eq(draftSessions.id, session.id))
          .run();
        nextWatchdog = { active: false, pickIndex: 0, turnEndsAt: 0 };
      }

      const updatedSession = getTournamentDraftSessionPublic(t.id)!;
      emitted = recordTournamentEventInTx(
        t.id,
        {
          type: "draft_state_changed",
          draftSession: updatedSession,
          tournamentStatus: t.status as TournamentStatus,
        },
        now,
      );

      return { ok: true };
    })
    .immediate();

  if (txResult.ok && emitted) {
    if (nextWatchdog.active) {
      draftWatchdog.schedule(
        parsed.data.tournamentId,
        nextWatchdog.pickIndex,
        nextWatchdog.turnEndsAt,
      );
    } else {
      draftWatchdog.cancel(parsed.data.tournamentId);
    }
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
    revalidateDraftAndTournamentPaths(slug);
  }

  return txResult;
}
