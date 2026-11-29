import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  CaptainDraftRoom,
  CaptainDraftRoomSkeleton,
} from "@/features/draft/components/captain-draft-room";

export const dynamic = "force-dynamic";

export default function CaptainDraftRoomPage({
  params,
}: PageProps<"/t/[slug]/captain/[token]">) {
  return (
    <FeatureErrorBoundary title="Erro ao carregar sala do capitão">
      <Suspense fallback={<CaptainDraftRoomSkeleton />}>
        {params.then(({ slug, token }) => (
          <CaptainDraftRoom slug={slug} token={token} />
        ))}
      </Suspense>
    </FeatureErrorBoundary>
  );
}
