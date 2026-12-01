import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  MockDraftBoard,
  MockDraftBoardSkeleton,
} from "@/features/mock-draft/components/mock-draft-board";

export const dynamic = "force-dynamic";

export default function TournamentMockDraftPage({
  params,
}: PageProps<"/t/[slug]/mock-draft">) {
  return (
    <FeatureErrorBoundary title="Erro ao carregar simulador de draft">
      <Suspense fallback={<MockDraftBoardSkeleton />}>
        {params.then(({ slug }) => (
          <MockDraftBoard slug={slug} />
        ))}
      </Suspense>
    </FeatureErrorBoundary>
  );
}
