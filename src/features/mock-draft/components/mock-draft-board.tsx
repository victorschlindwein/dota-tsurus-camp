import { notFound } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getTournamentMockDraftRanking,
  getTournamentMockDraftState,
} from "@/features/mock-draft/mock-draft-queries";
import { getTournamentSnapshot } from "@/features/tournament/tournament-queries";
import { getCurrentSession } from "@/server/auth/session";
import { getTournamentPlayersPublic } from "@/server/realtime/snapshot-builder";
import { MockDraftBoardClient } from "./mock-draft-board-client";

export async function MockDraftBoard({ slug }: { slug: string }) {
  const [snapshot, session] = await Promise.all([
    getTournamentSnapshot(slug),
    getCurrentSession(),
  ]);

  if (!snapshot) {
    notFound();
  }

  const [allPlayers, initialMockState, initialRanking] = await Promise.all([
    getTournamentPlayersPublic(snapshot.tournament.id),
    getTournamentMockDraftState(snapshot.tournament.id, session?.userId),
    getTournamentMockDraftRanking(snapshot.tournament.id),
  ]);

  if (!initialMockState) {
    notFound();
  }

  return (
    <MockDraftBoardClient
      initialSnapshot={snapshot}
      allPlayers={allPlayers}
      initialMockState={initialMockState}
      initialRanking={initialRanking}
      isAuthenticated={Boolean(session)}
      currentUserId={session?.userId ?? null}
    />
  );
}

export function MockDraftBoardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-[420px] w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
      <Skeleton className="h-56 w-full rounded-xl" />
    </div>
  );
}
