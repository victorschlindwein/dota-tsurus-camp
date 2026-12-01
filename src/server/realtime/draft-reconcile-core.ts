import type { DraftSessionState } from "../../types/domain.ts";
import type { TournamentLiveEvent } from "../../types/realtime.ts";
import type { CommitPickOutcome } from "./draft-commit.ts";
import type { DraftScheduleTransitionInput } from "./qstash-scheduler.ts";

export interface DraftReconcileOptions {
  expectedPickIndex?: number;
  expectedVersion?: number;
  allowEarlyGraceMs?: number;
  skipRevalidate?: boolean;
  now?: number;
}

export type DraftReconcileFailureReason =
  | "NOT_FOUND"
  | "NOT_ACTIVE"
  | "NOT_EXPIRED"
  | "ALREADY_ADVANCED"
  | "POOL_EXHAUSTED";

export type DraftReconcileResult =
  | {
      reconciled: true;
      completed: boolean;
      tournamentSlug: string;
      nextPickIndex: number;
      nextTurnEndsAt: number | null;
      nextVersion: number;
      event: TournamentLiveEvent;
    }
  | {
      reconciled: false;
      reason: DraftReconcileFailureReason;
      activeTurnEndsAt: number | null;
    };

export interface DraftSessionSnapshotForReconcile {
  state: DraftSessionState;
  currentPickIndex: number;
  turnEndsAt: number | null;
  version: number;
}

export interface DraftReconcileDeps {
  getSession: (
    tournamentId: string,
  ) => Promise<DraftSessionSnapshotForReconcile | null>;
  executeAutoTimeoutPick: (params: {
    tournamentId: string;
    expectedPickIndex: number;
    expectedVersion: number;
    allowEarlyGraceMs: number;
  }) => Promise<CommitPickOutcome>;
  publishEvent: (
    tournamentId: string,
    event: TournamentLiveEvent,
  ) => Promise<void>;
  applyScheduleTransition: (
    input: DraftScheduleTransitionInput,
  ) => Promise<string | null>;
  revalidateTournamentPaths?: (slug: string) => void;
}

/**
 * Pure dependency-injected core for idempotently reconciling an expired draft turn.
 */
export async function reconcileExpiredDraftTurnWithDeps(
  tournamentId: string,
  deps: DraftReconcileDeps,
  options?: DraftReconcileOptions,
): Promise<DraftReconcileResult> {
  const allowEarlyGraceMs = Math.max(0, options?.allowEarlyGraceMs ?? 0);
  const now = options?.now ?? Date.now();

  const session = await deps.getSession(tournamentId);
  if (!session) {
    return {
      reconciled: false,
      reason: "NOT_FOUND",
      activeTurnEndsAt: null,
    };
  }

  if (session.state !== "ACTIVE" || session.turnEndsAt === null) {
    return {
      reconciled: false,
      reason: "NOT_ACTIVE",
      activeTurnEndsAt: null,
    };
  }

  if (
    (options?.expectedPickIndex !== undefined &&
      session.currentPickIndex !== options.expectedPickIndex) ||
    (options?.expectedVersion !== undefined &&
      session.version !== options.expectedVersion)
  ) {
    return {
      reconciled: false,
      reason: "ALREADY_ADVANCED",
      activeTurnEndsAt: session.turnEndsAt,
    };
  }

  if (now < session.turnEndsAt - allowEarlyGraceMs) {
    return {
      reconciled: false,
      reason: "NOT_EXPIRED",
      activeTurnEndsAt: session.turnEndsAt,
    };
  }

  const outcome = await deps.executeAutoTimeoutPick({
    tournamentId,
    expectedPickIndex: session.currentPickIndex,
    expectedVersion: session.version,
    allowEarlyGraceMs,
  });

  if (!outcome.executed) {
    if (outcome.code === "POOL_EXHAUSTED") {
      return {
        reconciled: false,
        reason: "POOL_EXHAUSTED",
        activeTurnEndsAt: null,
      };
    }
    if (outcome.code === "NOT_FOUND") {
      return {
        reconciled: false,
        reason: "NOT_FOUND",
        activeTurnEndsAt: null,
      };
    }
    if (outcome.code === "DRAFT_NOT_ACTIVE") {
      return {
        reconciled: false,
        reason: "NOT_ACTIVE",
        activeTurnEndsAt: null,
      };
    }

    const latest = await deps.getSession(tournamentId);
    const activeTurnEndsAt =
      latest && latest.state === "ACTIVE" ? latest.turnEndsAt : null;

    return {
      reconciled: false,
      reason: "ALREADY_ADVANCED",
      activeTurnEndsAt,
    };
  }

  await deps.publishEvent(tournamentId, outcome.event);

  await deps.applyScheduleTransition({
    tournamentId,
    previousMessageId: outcome.previousQstashMessageId,
    nextState: outcome.completed ? "COMPLETED" : outcome.draftSession.state,
    expectedPickIndex: outcome.nextPickIndex,
    expectedVersion: outcome.nextVersion,
    turnEndsAt: outcome.nextTurnEndsAt,
  });

  if (!options?.skipRevalidate && deps.revalidateTournamentPaths) {
    try {
      deps.revalidateTournamentPaths(outcome.tournamentSlug);
    } catch {
      // Revalidation is best-effort outside Next.js request context
    }
  }

  return {
    reconciled: true,
    completed: outcome.completed,
    tournamentSlug: outcome.tournamentSlug,
    nextPickIndex: outcome.nextPickIndex,
    nextTurnEndsAt: outcome.nextTurnEndsAt,
    nextVersion: outcome.nextVersion,
    event: outcome.event,
  };
}
