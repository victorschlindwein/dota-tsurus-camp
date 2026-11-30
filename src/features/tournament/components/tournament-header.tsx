import Link from "next/link";
import { notFound } from "next/navigation";
import { Crown, Shield, Users } from "lucide-react";
import { getTournamentSummaryBySlug } from "@/features/tournament/tournament-queries";
import { getLiveDraftViewerContext } from "@/features/draft/draft-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { TournamentStatusBadge } from "./tournament-status-badge";
import { TournamentNavTabs } from "./tournament-nav-tabs";

export async function TournamentHeader({ slug }: { slug: string }) {
  const [tournament, viewer] = await Promise.all([
    getTournamentSummaryBySlug(slug),
    getLiveDraftViewerContext(slug),
  ]);

  if (!tournament) {
    notFound();
  }

  const isAdmin = viewer.role === "ADMIN";
  const isLinkedCaptain =
    viewer.role === "CAPTAIN" && viewer.captainTeamId !== null;

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 sm:p-5 space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              {tournament.name}
            </h1>
            <TournamentStatusBadge status={tournament.status} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Users
                className="h-3.5 w-3.5 text-amber-400"
                aria-hidden="true"
              />
              {tournament.teamCount} times • {tournament.playerCount} jogadores
            </span>
            <span>Draft: {tournament.draftPickSeconds}s/pick</span>
            <span>
              Grupos Md{tournament.groupBestOf} • Playoffs Md
              {tournament.playoffBestOf} • Grand Final Md
              {tournament.grandFinalBestOf}
            </span>
          </div>
        </div>

        {isAdmin ? (
          <Link
            href={`/admin/t/${tournament.slug}`}
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
          >
            <Shield className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            Gerenciar no Admin
          </Link>
        ) : isLinkedCaptain ? (
          <Link
            href={`/t/${tournament.slug}/captain`}
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
          >
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
            Sala do Capitão
          </Link>
        ) : null}
      </div>

      <TournamentNavTabs
        slug={tournament.slug}
        showCaptainTab={isLinkedCaptain}
      />
    </div>
  );
}

export function TournamentHeaderSkeleton() {
  return (
    <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 sm:p-5 space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-8 w-36 rounded-lg" />
      </div>
      <div className="flex gap-2 border-t border-slate-800/80 pt-3">
        <Skeleton className="h-8 w-24 rounded-lg" />
        <Skeleton className="h-8 w-32 rounded-lg" />
        <Skeleton className="h-8 w-32 rounded-lg" />
      </div>
    </div>
  );
}
