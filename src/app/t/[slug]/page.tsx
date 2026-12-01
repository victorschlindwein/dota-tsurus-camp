import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  TournamentOverview,
  TournamentOverviewSkeleton,
} from "@/features/tournament/components/tournament-overview";

export const dynamic = "force-dynamic";

export default function TournamentOverviewPage({
  params,
}: PageProps<"/t/[slug]">) {
  return (
    <FeatureErrorBoundary title="Erro ao carregar visão geral">
      <Suspense fallback={<TournamentOverviewSkeleton />}>
        {params.then(({ slug }) => (
          <TournamentOverview slug={slug} />
        ))}
      </Suspense>
    </FeatureErrorBoundary>
  );
}
