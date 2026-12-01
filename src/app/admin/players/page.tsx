import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  AdminPlayersManager,
  AdminPlayersManagerSkeleton,
} from "@/features/players/components/admin-players-manager";

export const dynamic = "force-dynamic";

export default function AdminPlayersPage() {
  return (
    <FeatureErrorBoundary title="Erro ao carregar gerenciamento de jogadores">
      <Suspense fallback={<AdminPlayersManagerSkeleton />}>
        <AdminPlayersManager />
      </Suspense>
    </FeatureErrorBoundary>
  );
}
