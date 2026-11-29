import Link from "next/link";
import { ArrowRight, Calendar, Users } from "lucide-react";
import { listTournaments } from "@/features/tournament/tournament-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { TournamentStatusBadge } from "./tournament-status-badge";

export async function TournamentList() {
  const tournaments = await listTournaments();

  if (tournaments.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-10 text-center">
        <p className="text-base font-medium text-slate-200">
          Nenhum campeonato cadastrado ainda.
        </p>
        <p className="mt-1.5 text-sm text-slate-400">
          Acesse o Painel Admin para criar o primeiro campeonato e configurar
          times e jogadores.
        </p>
        <Link
          href="/admin"
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
        >
          Ir para o Painel Admin
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {tournaments.map((t) => (
        <article
          key={t.id}
          className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0e1522] p-5 transition-colors hover:border-slate-700"
        >
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate text-lg font-bold text-white group-hover:text-amber-300 transition-colors">
                  {t.name}
                </h3>
                <p className="text-xs font-mono text-slate-400">/{t.slug}</p>
              </div>
              <TournamentStatusBadge status={t.status} />
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800/80 bg-[#090e18] p-3 text-xs text-slate-300 tabular-nums">
              <div className="flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-amber-400" />
                <span>{t.teamCount} times</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-sky-400" />
                <span>{t.playerCount} jogadores</span>
              </div>
              <div className="col-span-2 text-slate-400">
                Grupos Md{t.groupBestOf} • Playoffs Md{t.playoffBestOf} • Final
                Md{t.grandFinalBestOf}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 pt-3 border-t border-slate-800/80">
            <Link
              href={`/t/${t.slug}/draft`}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
            >
              Planilha de Draft
            </Link>
            <Link
              href={`/t/${t.slug}/bracket`}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 transition-colors"
            >
              Grupos &amp; Playoffs
            </Link>
          </div>
        </article>
      ))}
    </div>
  );
}

export function TournamentListSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <div
          key={i}
          className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0e1522] p-5 h-[222px]"
        >
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-6 w-40" />
                <Skeleton className="h-3.5 w-24" />
              </div>
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
            <Skeleton className="h-16 w-full rounded-lg" />
          </div>
          <div className="flex gap-2 pt-3 border-t border-slate-800/80">
            <Skeleton className="h-8 flex-1 rounded-lg" />
            <Skeleton className="h-8 flex-1 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}
