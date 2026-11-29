import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  TournamentList,
  TournamentListSkeleton,
} from "@/features/tournament/components/tournament-list";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-800/90 bg-gradient-to-br from-[#0f172a] via-[#0d1422] to-[#090d16] p-6 sm:p-8">
        <div className="max-w-3xl space-y-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
            Tsurus Brusque • Dota 2 Local Arena
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Campeonatos &amp; Draft ao Vivo
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Acompanhe o Snake Draft na planilha pública em tempo real, confira
            os confrontos da fase de grupos em Round Robin e o chaveamento de
            Playoffs Double Elimination.
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">
            Campeonatos Ativos e Recentes
          </h2>
        </div>

        <FeatureErrorBoundary title="Erro ao carregar campeonatos">
          <Suspense fallback={<TournamentListSkeleton />}>
            <TournamentList />
          </Suspense>
        </FeatureErrorBoundary>
      </section>
    </div>
  );
}
