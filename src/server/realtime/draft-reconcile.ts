import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { draftSessions } from "@/server/db/schema";
import { executeAtomicDraftPick } from "@/server/realtime/draft-commit";
import { applyDraftScheduleTransition } from "@/server/realtime/qstash-scheduler";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";
import {
  reconcileExpiredDraftTurnWithDeps,
  type DraftReconcileDeps,
  type DraftReconcileFailureReason,
  type DraftReconcileOptions,
  type DraftReconcileResult,
  type DraftSessionSnapshotForReconcile,
} from "./draft-reconcile-core";
import type { DraftSessionState } from "@/types/domain";

export {
  reconcileExpiredDraftTurnWithDeps,
  type DraftReconcileDeps,
  type DraftReconcileFailureReason,
  type DraftReconcileOptions,
  type DraftReconcileResult,
  type DraftSessionSnapshotForReconcile,
};

function safeRevalidateTournamentPaths(slug: string): void {
  try {
    revalidatePath("/");
    revalidatePath(`/t/${slug}`);
    revalidatePath(`/t/${slug}/draft`);
    revalidatePath(`/t/${slug}/bracket`);
    revalidatePath(`/admin/t/${slug}`);
  } catch {
    // Best-effort revalidation inside API/SSE handlers
  }
}

const defaultDraftReconcileDeps: DraftReconcileDeps = {
  async getSession(tournamentId) {
    const [row] = await db
      .select({
        state: draftSessions.state,
        currentPickIndex: draftSessions.currentPickIndex,
        turnEndsAt: draftSessions.turnEndsAt,
        version: draftSessions.version,
      })
      .from(draftSessions)
      .where(eq(draftSessions.tournamentId, tournamentId))
      .limit(1);

    if (!row) return null;

    return {
      state: row.state as DraftSessionState,
      currentPickIndex: row.currentPickIndex,
      turnEndsAt: row.turnEndsAt,
      version: row.version,
    };
  },
  async executeAutoTimeoutPick({
    tournamentId,
    expectedPickIndex,
    expectedVersion,
    allowEarlyGraceMs,
  }) {
    return executeAtomicDraftPick({
      source: "AUTO_TIMEOUT",
      tournamentId,
      expectedPickIndex,
      expectedVersion,
      allowEarlyGraceMs,
    });
  },
  async publishEvent(tournamentId, event) {
    await publishTournamentEvent(tournamentId, event);
  },
  async applyScheduleTransition(input) {
    return applyDraftScheduleTransition(input);
  },
  revalidateTournamentPaths: safeRevalidateTournamentPaths,
};

/**
 * Reconciles an expired draft turn atomically on the server using Postgres + Redis + QStash.
 */
export async function reconcileExpiredDraftTurn(
  tournamentId: string,
  options?: DraftReconcileOptions,
): Promise<DraftReconcileResult> {
  return reconcileExpiredDraftTurnWithDeps(
    tournamentId,
    defaultDraftReconcileDeps,
    options,
  );
}
