import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  AdminUsersManager,
  AdminUsersManagerSkeleton,
} from "@/features/auth/components/admin-users-manager";

export const dynamic = "force-dynamic";

export default function AdminUsersPage() {
  return (
    <FeatureErrorBoundary title="Erro ao carregar gerenciamento de usuários">
      <Suspense fallback={<AdminUsersManagerSkeleton />}>
        <AdminUsersManager />
      </Suspense>
    </FeatureErrorBoundary>
  );
}
