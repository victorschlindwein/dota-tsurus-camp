import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  LiveDraftBoard,
  LiveDraftBoardSkeleton,
} from "@/features/draft/components/live-draft-board";

export const dynamic = "force-dynamic";

export default function LiveDraftPage({
  params,
}: PageProps<"/t/[slug]/draft">) {
  return (
    <FeatureErrorBoundary title="Erro ao carregar planilha do draft">
      <Suspense fallback={<LiveDraftBoardSkeleton />}>
        {params.then(({ slug }) => (
          <LiveDraftBoard slug={slug} />
        ))}
      </Suspense>
    </FeatureErrorBoundary>
  );
}
