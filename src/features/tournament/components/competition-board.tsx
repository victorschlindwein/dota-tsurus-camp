import { notFound } from "next/navigation";
import { getCurrentSession } from "@/server/auth/session";
import { getTournamentSnapshot } from "@/features/tournament/tournament-queries";
import {
  getTournamentMatchPredictions,
  getTournamentPredictionRanking,
} from "@/features/predictions/prediction-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { CompetitionBoardClient } from "./competition-board-client";

export async function CompetitionBoard({ slug }: { slug: string }) {
  const [snapshot, session] = await Promise.all([
    getTournamentSnapshot(slug),
    getCurrentSession(),
  ]);
  if (!snapshot) {
    notFound();
  }

  const [predictionsByMatch, predictionRanking] = await Promise.all([
    getTournamentMatchPredictions(snapshot.tournament.id, session?.userId),
    getTournamentPredictionRanking(snapshot.tournament.id),
  ]);

  return (
    <CompetitionBoardClient
      initialSnapshot={snapshot}
      initialPredictionsByMatch={predictionsByMatch}
      initialPredictionRanking={predictionRanking}
      isAuthenticated={Boolean(session)}
      currentUserId={session?.userId ?? null}
    />
  );
}

export function CompetitionBoardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-12 w-full rounded-xl" />
      <Skeleton className="h-72 w-full rounded-xl" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
      <Skeleton className="h-56 w-full rounded-xl" />
    </div>
  );
}
