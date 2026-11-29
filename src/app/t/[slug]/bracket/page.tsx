import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  CompetitionBoard,
  CompetitionBoardSkeleton,
} from "@/features/tournament/components/competition-board";

export const dynamic = "force-dynamic";

export default function TournamentBracketPage({
  params,
}: PageProps<"/t/[slug]/bracket">) {
  return (
    <FeatureErrorBoundary title="Erro ao carregar classificação e chaveamento">
      <Suspense fallback={<CompetitionBoardSkeleton />}>
        {params.then(({ slug }) => (
          <CompetitionBoard slug={slug} />
        ))}
      </Suspense>
    </FeatureErrorBoundary>
  );
}
