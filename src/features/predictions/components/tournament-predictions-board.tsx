import { notFound } from "next/navigation";
import { getCurrentSession } from "@/server/auth/session";
import { getTournamentSnapshot } from "@/features/tournament/tournament-queries";
import {
  getTournamentMatchPredictions,
  getTournamentPredictionRanking,
} from "@/features/predictions/prediction-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { TournamentPredictionsBoardClient } from "./tournament-predictions-board-client";

export async function TournamentPredictionsBoard({ slug }: { slug: string }) {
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
    <TournamentPredictionsBoardClient
      initialSnapshot={snapshot}
      initialPredictionsByMatch={predictionsByMatch}
      initialPredictionRanking={predictionRanking}
      isAuthenticated={Boolean(session)}
      currentUserId={session?.userId ?? null}
    />
  );
}

export function TournamentPredictionsBoardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-12 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    </div>
  );
}
