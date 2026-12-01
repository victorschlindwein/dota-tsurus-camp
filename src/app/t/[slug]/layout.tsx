import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  TournamentHeader,
  TournamentHeaderSkeleton,
} from "@/features/tournament/components/tournament-header";

export default function TournamentLayout({
  children,
  params,
}: LayoutProps<"/t/[slug]">) {
  return (
    <div className="space-y-6">
      <FeatureErrorBoundary title="Erro ao carregar cabeçalho do campeonato">
        <Suspense fallback={<TournamentHeaderSkeleton />}>
          {params.then(({ slug }) => (
            <TournamentHeader slug={slug} />
          ))}
        </Suspense>
      </FeatureErrorBoundary>

      {children}
    </div>
  );
}
