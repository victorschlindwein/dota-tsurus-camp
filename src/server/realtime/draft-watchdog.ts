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

async function safeRevalidateTournamentPaths(
  tournamentId: string,
): Promise<void> {
  try {
    const [t] = await db
      .select({ slug: tournaments.slug })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .limit(1);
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
      void this.executeAutoPickTimeout(tournamentId, expectedPickIndex);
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

  async executeAutoPickTimeout(
    tournamentId: string,
    expectedPickIndex: number,
  ): Promise<boolean> {
    const outcome = await executeAtomicDraftPick({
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

    await safeRevalidateTournamentPaths(tournamentId);
    return true;
  },

  async recoverActiveDrafts(): Promise<void> {
    if (!process.env.DATABASE_URL?.trim()) {
      return;
    }

    const activeSessions = await db
      .select({
        tournamentId: draftSessions.tournamentId,
        currentPickIndex: draftSessions.currentPickIndex,
        turnEndsAt: draftSessions.turnEndsAt,
      })
      .from(draftSessions)
      .where(eq(draftSessions.state, "ACTIVE"));

    const now = Date.now();
    for (const session of activeSessions) {
      if (session.turnEndsAt === null) continue;
      if (now >= session.turnEndsAt) {
        await this.executeAutoPickTimeout(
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
