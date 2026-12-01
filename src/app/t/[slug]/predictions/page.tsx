import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  TournamentPredictionsBoard,
  TournamentPredictionsBoardSkeleton,
} from "@/features/predictions/components/tournament-predictions-board";

export const dynamic = "force-dynamic";

export default function TournamentPredictionsPage({
  params,
}: PageProps<"/t/[slug]/predictions">) {
  return (
    <FeatureErrorBoundary title="Erro ao carregar bolão e ranking">
      <Suspense fallback={<TournamentPredictionsBoardSkeleton />}>
        {params.then(({ slug }) => (
          <TournamentPredictionsBoard slug={slug} />
        ))}
      </Suspense>
    </FeatureErrorBoundary>
  );
}
