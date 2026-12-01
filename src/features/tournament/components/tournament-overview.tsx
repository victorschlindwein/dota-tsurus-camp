import Link from "next/link";
import { notFound } from "next/navigation";
import { Crown, Radio, Trophy, Users } from "lucide-react";
import { getTournamentSnapshot } from "@/features/tournament/tournament-queries";
import { PlayerRolesBadges } from "@/features/draft/components/role-badge";
import {
  DotaMedalBadge,
  SteamAvatar,
} from "@/features/steam/components/steam-badges";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export async function TournamentOverview({ slug }: { slug: string }) {
  const snapshot = await getTournamentSnapshot(slug);
  if (!snapshot) {
    notFound();
  }

  const { tournament, teams, availablePool, matches } = snapshot;

  const liveMatchesCount = matches.filter((m) => m.status === "LIVE").length;
  const finishedMatchesCount = matches.filter(
    (m) => m.status === "FINISHED",
  ).length;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Link
          href={`/t/${tournament.slug}/draft`}
          className="rounded-xl border border-amber-500/30 bg-[#0e1522] p-5 hover:border-amber-400/60 transition-colors space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
              Planilha Pública
            </span>
            <Radio className="h-4 w-4 text-amber-400" />
          </div>
          <p className="text-lg font-bold text-white">Snake Draft ao Vivo</p>
          <p className="text-xs text-slate-400 tabular-nums">
            {availablePool.length} jogadores disponíveis no pool •{" "}
            {teams.length} times inscritos
          </p>
        </Link>

        <Link
          href={`/t/${tournament.slug}/bracket`}
          className="rounded-xl border border-sky-500/30 bg-[#0e1522] p-5 hover:border-sky-400/60 transition-colors space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              Competição
            </span>
            <Trophy className="h-4 w-4 text-sky-400" />
          </div>
          <p className="text-lg font-bold text-white">Grupos &amp; Playoffs</p>
          <p className="text-xs text-slate-400 tabular-nums">
            {finishedMatchesCount}/{matches.length} partidas finalizadas
            {liveMatchesCount > 0 ? ` • ${liveMatchesCount} ao vivo` : ""}
          </p>
        </Link>

        <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Formato Híbrido
            </span>
            <Users className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="text-lg font-bold text-white">
            Round Robin → Double Elim
          </p>
          <p className="text-xs text-slate-400 tabular-nums">
            Seeds 1–4 iniciam na Upper Bracket • Seeds 5+ iniciam na Lower
            Bracket
          </p>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          Times Participantes ({teams.length})
        </h2>

        {teams.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-6 text-sm text-slate-400">
            Nenhum time cadastrado neste campeonato ainda.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {teams.map((team) => {
              const captain = team.roster.find((p) => p.isCaptain);
              return (
                <div
                  key={team.id}
                  className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-300">
                          {team.tag}
                        </span>
                        <h3 className="truncate font-semibold text-white">
                          {team.name}
                        </h3>
                      </div>
                    </div>
                    {team.draftOrder !== null ? (
                      <Badge variant="muted" className="tabular-nums">
                        Pick #{team.draftOrder}
                      </Badge>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    {captain ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs">
                        <span className="flex items-center gap-1.5 font-semibold text-amber-200 min-w-0">
                          {captain.steamAvatarUrl ? (
                            <SteamAvatar
                              avatarUrl={captain.steamAvatarUrl}
                              size="xs"
                              alt=""
                            />
                          ) : null}
                          <Crown
                            className="h-3.5 w-3.5 shrink-0 text-amber-400"
                            aria-hidden="true"
                          />
                          <span className="truncate">{captain.nickname}</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <DotaMedalBadge
                            rankTier={captain.dotaRankTier}
                            compact
                          />
                          <PlayerRolesBadges roles={captain.roles} compact />
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-slate-700 px-3 py-1.5 text-xs text-slate-500">
                        Capitão não vinculado
                      </div>
                    )}

                    {team.roster
                      .filter((p) => !p.isCaptain)
                      .map((player) => (
                        <div
                          key={player.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090e18] px-3 py-1.5 text-xs"
                        >
                          <span className="flex items-center gap-1.5 font-medium text-slate-200 min-w-0">
                            {player.steamAvatarUrl ? (
                              <SteamAvatar
                                avatarUrl={player.steamAvatarUrl}
                                size="xs"
                                alt=""
                              />
                            ) : null}
                            <span className="truncate">{player.nickname}</span>
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <DotaMedalBadge
                              rankTier={player.dotaRankTier}
                              compact
                            />
                            <PlayerRolesBadges roles={player.roles} compact />
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function TournamentOverviewSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <div className="space-y-3">
        <Skeleton className="h-6 w-48" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-44 w-full rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}
