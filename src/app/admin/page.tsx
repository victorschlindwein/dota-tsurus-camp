import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  AdminTournamentIndex,
  AdminTournamentIndexSkeleton,
} from "@/features/tournament/components/admin-tournament-index";

export const dynamic = "force-dynamic";

export default function AdminHomePage() {
  return (
    <FeatureErrorBoundary title="Erro ao carregar painel administrativo">
      <Suspense fallback={<AdminTournamentIndexSkeleton />}>
        <AdminTournamentIndex />
      </Suspense>
    </FeatureErrorBoundary>
  );
}
