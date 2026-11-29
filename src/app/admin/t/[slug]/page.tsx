import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  AdminTournamentPanel,
  AdminTournamentPanelSkeleton,
} from "@/features/tournament/components/admin-tournament-panel";

export const dynamic = "force-dynamic";

export default function AdminTournamentDetailPage({
  params,
}: PageProps<"/admin/t/[slug]">) {
  return (
    <FeatureErrorBoundary title="Erro ao carregar painel do campeonato">
      <Suspense fallback={<AdminTournamentPanelSkeleton />}>
        {params.then(({ slug }) => (
          <AdminTournamentPanel slug={slug} />
        ))}
      </Suspense>
    </FeatureErrorBoundary>
  );
}
