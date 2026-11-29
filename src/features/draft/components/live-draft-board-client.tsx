"use client";

import { useMemo, useState } from "react";
import {
  Clock,
  Crown,
  PauseCircle,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTournamentStream } from "@/features/draft/hooks/use-tournament-stream";
import { useServerCountdown } from "@/features/draft/hooks/use-server-countdown";
import {
  PickSourceBadge,
  PlayerRolesBadges,
  formatPlayerSkillMeta,
} from "./role-badge";
import type { PlayerRole } from "@/types/domain";
import type { DraftPickDTO, TournamentSnapshotDTO } from "@/types/realtime";

const ROLE_FILTERS: Array<{ value: "ALL" | PlayerRole; label: string }> = [
  { value: "ALL", label: "Todas" },
  { value: "POS_1", label: "Pos 1 (HC)" },
  { value: "POS_2", label: "Pos 2 (Mid)" },
  { value: "POS_3", label: "Pos 3 (Off)" },
  { value: "POS_4", label: "Pos 4 (Sup)" },
  { value: "POS_5", label: "Pos 5 (Hard)" },
];

export function LiveDraftBoardClient({
  initialSnapshot,
}: {
  initialSnapshot: TournamentSnapshotDTO;
}) {
  const {
    snapshot,
    connectionStatus,
    clockOffsetMs,
    lastCommittedPick,
    resync,
  } = useTournamentStream(initialSnapshot.tournament.slug, initialSnapshot);

  const countdown = useServerCountdown(snapshot.draftSession, clockOffsetMs);

  const [roleFilter, setRoleFilter] = useState<"ALL" | PlayerRole>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const orderedTeams = useMemo(
    () =>
      [...snapshot.teams].sort((a, b) => {
        const ao = a.draftOrder ?? 999;
        const bo = b.draftOrder ?? 999;
        return ao - bo;
      }),
    [snapshot.teams],
  );

  const currentTeam = useMemo(
    () =>
      orderedTeams.find((t) => t.id === snapshot.draftSession?.currentTeamId) ??
      null,
    [orderedTeams, snapshot.draftSession?.currentTeamId],
  );

  const pickByTeamAndSlot = useMemo(() => {
    const map = new Map<string, DraftPickDTO>();
    for (const pick of snapshot.picks) {
      map.set(`${pick.teamId}:${pick.roundNumber + 1}`, pick);
    }
    return map;
  }, [snapshot.picks]);

  const filteredPool = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase();
    return snapshot.availablePool.filter((player) => {
      if (roleFilter !== "ALL" && !player.roles.includes(roleFilter)) {
        return false;
      }
      if (
        normalizedSearch.length > 0 &&
        !player.nickname.toLowerCase().includes(normalizedSearch)
      ) {
        return false;
      }
      return true;
    });
  }, [snapshot.availablePool, roleFilter, searchQuery]);

  const draftSession = snapshot.draftSession;
  const totalPicks = draftSession
    ? draftSession.totalTeams * draftSession.totalRounds
    : orderedTeams.length * 4;

  const currentPickDisplay = draftSession
    ? Math.min(draftSession.currentPickIndex + 1, totalPicks)
    : 0;

  return (
    <div className="space-y-6">
      {/* Barra de Broadcast ao Vivo & Cronômetro */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {connectionStatus === "open" ? (
                <Badge variant="live">
                  <Wifi className="h-3 w-3" />
                  Tempo Real Conectado
                </Badge>
              ) : connectionStatus === "connecting" ? (
                <Badge variant="sky">Conectando SSE...</Badge>
              ) : (
                <Badge variant="dire">
                  <WifiOff className="h-3 w-3" />
                  Reconectando...
                </Badge>
              )}

              <Button
                variant="ghost"
                size="sm"
                onClick={resync}
                title="Ressincronizar snapshot"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Ressincronizar
              </Button>
            </div>

            {!draftSession || draftSession.state === "PENDING" ? (
              <div className="space-y-0.5">
                <h2 className="text-lg font-bold text-white sm:text-xl">
                  Aguardando Início do Snake Draft
                </h2>
                <p className="text-xs text-slate-400">
                  {orderedTeams.length} times inscritos •{" "}
                  {snapshot.availablePool.length} jogadores disponíveis no pool
                </p>
              </div>
            ) : draftSession.state === "COMPLETED" ? (
              <div className="space-y-0.5">
                <h2 className="text-lg font-bold text-emerald-300 sm:text-xl">
                  Snake Draft Concluído
                </h2>
                <p className="text-xs text-slate-400 tabular-nums">
                  Todos os {totalPicks} picks foram confirmados para os{" "}
                  {orderedTeams.length} times.
                </p>
              </div>
            ) : (
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    {draftSession.state === "PAUSED"
                      ? "Draft Pausado"
                      : "Vez Atual"}
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums">
                    Rodada {draftSession.currentRound}/
                    {draftSession.totalRounds} • Pick #{currentPickDisplay}/
                    {totalPicks}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-white sm:text-2xl">
                  {currentTeam ? (
                    <>
                      <span className="mr-2 rounded bg-amber-500/20 px-2 py-0.5 font-mono text-sm text-amber-300 border border-amber-500/40">
                        {currentTeam.tag}
                      </span>
                      {currentTeam.name}
                    </>
                  ) : (
                    "Selecionando time..."
                  )}
                </h2>
              </div>
            )}
          </div>

          {/* Cronômetro Autoritativo */}
          {draftSession &&
          (draftSession.state === "ACTIVE" ||
            draftSession.state === "PAUSED") ? (
            <div
              className={cn(
                "flex items-center gap-3 self-start rounded-xl border px-4 py-3 lg:self-auto",
                draftSession.state === "PAUSED"
                  ? "border-slate-700 bg-slate-900/90 text-slate-300"
                  : countdown.isUrgent || countdown.isExpired
                    ? "border-rose-500/60 bg-rose-950/30 text-rose-200 animate-pulse"
                    : "border-amber-500/50 bg-amber-500/10 text-amber-200",
              )}
            >
              {draftSession.state === "PAUSED" ? (
                <PauseCircle className="h-6 w-6 text-slate-400" />
              ) : (
                <Clock className="h-6 w-6 text-amber-400" />
              )}
              <div>
                <span className="block text-[11px] uppercase tracking-wider opacity-80">
                  {draftSession.state === "PAUSED"
                    ? "Tempo Congelado"
                    : "Tempo Restante"}
                </span>
                <span className="block font-mono text-2xl font-bold leading-none tabular-nums">
                  {String(countdown.remainingSeconds).padStart(2, "0")}s
                </span>
              </div>
            </div>
          ) : null}
        </div>

        {/* Destaque temporário (5s) da Última Escolha */}
        {lastCommittedPick ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-400/60 bg-amber-500/15 px-4 py-2.5 animate-last-pick"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant="gold">
                <Sparkles className="h-3 w-3" />
                Última Escolha
              </Badge>
              <span className="font-bold text-white">
                {lastCommittedPick.playerNickname}
              </span>
              <PlayerRolesBadges roles={lastCommittedPick.playerRoles} />
              {formatPlayerSkillMeta(
                lastCommittedPick.playerMmr,
                lastCommittedPick.playerRankLabel,
              ) ? (
                <span className="text-xs text-amber-200/90 tabular-nums">
                  {formatPlayerSkillMeta(
                    lastCommittedPick.playerMmr,
                    lastCommittedPick.playerRankLabel,
                  )}
                </span>
              ) : null}
              <PickSourceBadge source={lastCommittedPick.pickSource} />
            </div>
            <span className="text-xs font-medium text-amber-200 tabular-nums">
              Rodada {lastCommittedPick.roundNumber} • Pick #
              {lastCommittedPick.pickIndex + 1}
            </span>
          </div>
        ) : null}
      </section>

      {/* Planilha Pública (N >= 4 Colunas com Scroll Horizontal Seguro) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <Radio className="h-4 w-4 text-amber-400" />
            Planilha do Draft ({orderedTeams.length} Times • 4 Rodadas Snake)
          </h3>
          <p className="text-xs text-slate-400 tabular-nums">
            R1 → • R2 ← • R3 → • R4 ←
          </p>
        </div>

        {orderedTeams.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-8 text-center text-sm text-slate-400">
            Nenhum time cadastrado neste campeonato ainda.
          </div>
        ) : (
          <div className="overflow-x-auto pb-2">
            <div className="flex gap-3 min-w-max">
              {orderedTeams.map((team, idx) => {
                const isTeamTurn =
                  draftSession !== null &&
                  (draftSession.state === "ACTIVE" ||
                    draftSession.state === "PAUSED") &&
                  draftSession.currentTeamId === team.id;

                const captain =
                  team.roster.find((p) => p.draftSlot === 1 || p.isCaptain) ??
                  null;

                return (
                  <div
                    key={team.id}
                    className={cn(
                      "w-[240px] shrink-0 rounded-xl border bg-[#0e1522] flex flex-col overflow-hidden transition-colors",
                      isTeamTurn
                        ? "border-amber-400 ring-1 ring-amber-400/50 bg-[#141c2c]"
                        : "border-slate-800",
                    )}
                  >
                    {/* Cabeçalho da Coluna do Time */}
                    <div
                      className={cn(
                        "border-b px-3.5 py-3 space-y-1",
                        isTeamTurn
                          ? "border-amber-500/40 bg-amber-500/15"
                          : "border-slate-800 bg-[#0a101b]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-300">
                          {team.tag}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                          Ordem #{team.draftOrder ?? idx + 1}
                        </span>
                      </div>
                      <h4 className="truncate text-sm font-bold text-white">
                        {team.name}
                      </h4>
                      {isTeamTurn ? (
                        <span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                          {draftSession?.state === "PAUSED"
                            ? "Turno Pausado"
                            : "Escolhendo agora"}
                        </span>
                      ) : null}
                    </div>

                    {/* Slot 1: Capitão Fixado */}
                    <div className="border-b border-slate-800/80 bg-[#0c1320] p-3">
                      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-amber-400 mb-1.5">
                        <span className="flex items-center gap-1">
                          <Crown className="h-3 w-3" />
                          Capitão (Slot 1)
                        </span>
                      </div>
                      {captain ? (
                        <div className="space-y-1.5">
                          <span className="block truncate text-sm font-semibold text-white">
                            {captain.nickname}
                          </span>
                          <PlayerRolesBadges roles={captain.roles} compact />
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            {formatPlayerSkillMeta(
                              captain.mmr,
                              captain.rankLabel,
                            ) ?? "Rank não informado"}
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs italic text-slate-500">
                          Sem capitão vinculado
                        </p>
                      )}
                    </div>

                    {/* 4 Rodadas de Picks (Slots 2..5) */}
                    <div className="divide-y divide-slate-800/70">
                      {[1, 2, 3, 4].map((roundNumber) => {
                        const slotNumber = roundNumber + 1;
                        const rosterPlayer =
                          team.roster.find((p) => p.draftSlot === slotNumber) ??
                          null;
                        const pickRecord =
                          pickByTeamAndSlot.get(`${team.id}:${slotNumber}`) ??
                          null;

                        const isCurrentCell =
                          isTeamTurn &&
                          draftSession?.currentRound === roundNumber;

                        const isRecentPick =
                          lastCommittedPick !== null &&
                          ((pickRecord &&
                            lastCommittedPick.id === pickRecord.id) ||
                            (lastCommittedPick.teamId === team.id &&
                              lastCommittedPick.roundNumber === roundNumber));

                        const skillText = rosterPlayer
                          ? formatPlayerSkillMeta(
                              rosterPlayer.mmr,
                              rosterPlayer.rankLabel,
                            )
                          : null;

                        return (
                          <div
                            key={slotNumber}
                            className={cn(
                              "min-h-[76px] p-3 transition-colors",
                              isRecentPick
                                ? "bg-amber-500/20 animate-last-pick"
                                : isCurrentCell
                                  ? "bg-amber-500/10 ring-1 ring-inset ring-amber-400/70"
                                  : rosterPlayer
                                    ? "bg-[#0e1522]"
                                    : "bg-[#0a0f19]",
                            )}
                          >
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 tabular-nums">
                                R{roundNumber} • Slot {slotNumber}
                              </span>
                              {isRecentPick ? (
                                <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                                  Última Escolha
                                </span>
                              ) : isCurrentCell ? (
                                <span className="text-[10px] font-bold text-amber-300 tabular-nums">
                                  {countdown.remainingSeconds}s
                                </span>
                              ) : pickRecord ? (
                                <PickSourceBadge
                                  source={pickRecord.pickSource}
                                />
                              ) : null}
                            </div>

                            {rosterPlayer ? (
                              <div className="space-y-1.5">
                                <span className="block truncate text-sm font-semibold text-slate-100">
                                  {rosterPlayer.nickname}
                                </span>
                                <PlayerRolesBadges
                                  roles={rosterPlayer.roles}
                                  compact
                                />
                                <p className="text-[11px] text-slate-400 tabular-nums">
                                  {skillText ?? "Sem MMR/Rank"}
                                </p>
                              </div>
                            ) : (
                              <p className="text-xs text-slate-500 pt-1">
                                {isCurrentCell
                                  ? "Escolhendo..."
                                  : "Aguardando escolha"}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Pool de Jogadores Disponíveis */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-white">
              Jogadores Disponíveis ({filteredPool.length} de{" "}
              {snapshot.availablePool.length})
            </h3>
            <p className="text-xs text-slate-400">
              Filtre por posição apta ou pesquise pelo nickname.
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar nickname..."
              aria-label="Buscar jogador por nickname"
              className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        <div
          role="group"
          aria-label="Filtrar por posição"
          className="flex flex-wrap gap-1.5"
        >
          {ROLE_FILTERS.map((filter) => {
            const active = roleFilter === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                onClick={() => setRoleFilter(filter.value)}
                aria-pressed={active}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  active
                    ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                    : "border-slate-800 bg-[#090d16] text-slate-300 hover:border-slate-700 hover:text-white",
                )}
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        {filteredPool.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-sm text-slate-400">
            Nenhum jogador disponível corresponde aos filtros atuais.
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredPool.map((player) => {
              const skillText = formatPlayerSkillMeta(
                player.mmr,
                player.rankLabel,
              );
              return (
                <div
                  key={player.id}
                  className="rounded-lg border border-slate-800 bg-[#090e18] p-3 space-y-1.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-white">
                      {player.nickname}
                    </span>
                    <PlayerRolesBadges roles={player.roles} compact />
                  </div>
                  <div className="text-xs text-slate-400 tabular-nums">
                    <span>{skillText ?? "MMR/Rank não informado"}</span>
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
