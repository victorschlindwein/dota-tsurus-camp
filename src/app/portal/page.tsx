import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  MemberPortalSkeleton,
  MemberPortalView,
} from "@/features/auth/components/member-portal-view";

export const dynamic = "force-dynamic";

export default function PortalPage() {
  return (
    <FeatureErrorBoundary title="Erro ao carregar portal do integrante">
      <Suspense fallback={<MemberPortalSkeleton />}>
        <MemberPortalView />
      </Suspense>
    </FeatureErrorBoundary>
  );
}
