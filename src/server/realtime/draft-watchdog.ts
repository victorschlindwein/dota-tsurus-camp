import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { draftSessions, tournaments } from "@/server/db/schema";
import { executeAtomicDraftPick } from "./draft-commit";
import { tournamentEventBus } from "./event-bus";

const globalForWatchdog = globalThis as typeof globalThis & {
  __tsurusWatchdog?: Map<string, NodeJS.Timeout>;
};

function getTimerMap(): Map<string, NodeJS.Timeout> {
  if (!globalForWatchdog.__tsurusWatchdog) {
    globalForWatchdog.__tsurusWatchdog = new Map();
  }
  return globalForWatchdog.__tsurusWatchdog;
}

function safeRevalidateTournamentPaths(tournamentId: string): void {
  try {
    const t = db
      .select({ slug: tournaments.slug })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get();
    if (!t) return;
    revalidatePath(`/t/${t.slug}/draft`);
    revalidatePath(`/t/${t.slug}/bracket`);
    revalidatePath(`/t/${t.slug}`);
    revalidatePath(`/admin/t/${t.slug}`);
  } catch {
    // Revalidation may be unavailable outside an active Next.js request context (e.g. background timer)
  }
}

export const draftWatchdog = {
  schedule(
    tournamentId: string,
    expectedPickIndex: number,
    turnEndsAt: number,
  ): void {
    this.cancel(tournamentId);
    const delayMs = Math.max(0, turnEndsAt - Date.now()) + 25;
    const timer = setTimeout(() => {
      getTimerMap().delete(tournamentId);
      this.executeAutoPickTimeout(tournamentId, expectedPickIndex);
    }, delayMs);
    timer.unref?.();
    getTimerMap().set(tournamentId, timer);
  },

  cancel(tournamentId: string): void {
    const timers = getTimerMap();
    const existing = timers.get(tournamentId);
    if (existing) {
      clearTimeout(existing);
      timers.delete(tournamentId);
    }
  },

  executeAutoPickTimeout(
    tournamentId: string,
    expectedPickIndex: number,
  ): boolean {
    const outcome = executeAtomicDraftPick({
      source: "AUTO_TIMEOUT",
      tournamentId,
      expectedPickIndex,
    });

    if (!outcome.executed) {
      return false;
    }

    tournamentEventBus.publish(tournamentId, outcome.event);
    if (!outcome.completed && outcome.nextTurnEndsAt !== null) {
      this.schedule(
        tournamentId,
        outcome.nextPickIndex,
        outcome.nextTurnEndsAt,
      );
    } else {
      this.cancel(tournamentId);
    }

    safeRevalidateTournamentPaths(tournamentId);
    return true;
  },

  recoverActiveDrafts(): void {
    const activeSessions = db
      .select({
        tournamentId: draftSessions.tournamentId,
        currentPickIndex: draftSessions.currentPickIndex,
        turnEndsAt: draftSessions.turnEndsAt,
      })
      .from(draftSessions)
      .where(eq(draftSessions.state, "ACTIVE"))
      .all();

    const now = Date.now();
    for (const session of activeSessions) {
      if (session.turnEndsAt === null) continue;
      if (now >= session.turnEndsAt) {
        this.executeAutoPickTimeout(
          session.tournamentId,
          session.currentPickIndex,
        );
      } else {
        this.schedule(
          session.tournamentId,
          session.currentPickIndex,
          session.turnEndsAt,
        );
      }
    }
  },
};
