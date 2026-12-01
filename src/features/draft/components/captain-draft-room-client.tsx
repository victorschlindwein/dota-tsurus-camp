"use client";

import Link from "next/link";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Crown,
  LayoutDashboard,
  PauseCircle,
  Radio,
  Search,
  UserPlus,
  Wifi,
  WifiOff,
} from "lucide-react";
import { submitCaptainPickAction } from "@/features/draft/draft-actions";
import { useTournamentStream } from "@/features/draft/hooks/use-tournament-stream";
import { useServerCountdown } from "@/features/draft/hooks/use-server-countdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PlayerRolesBadges, formatPlayerSkillMeta } from "./role-badge";
import {
  DotaMedalBadge,
  SteamAvatar,
} from "@/features/steam/components/steam-badges";
import type { PlayerRole } from "@/types/domain";
import type { TournamentSnapshotDTO } from "@/types/realtime";

const ROLE_FILTERS: Array<{ value: "ALL" | PlayerRole; label: string }> = [
  { value: "ALL", label: "Todas" },
  { value: "POS_1", label: "Pos 1" },
  { value: "POS_2", label: "Pos 2" },
  { value: "POS_3", label: "Pos 3" },
  { value: "POS_4", label: "Pos 4" },
  { value: "POS_5", label: "Pos 5" },
];

export function CaptainDraftRoomClient({
  initialSnapshot,
  authorizedTeamId,
  teamName,
  teamTag,
}: {
  initialSnapshot: TournamentSnapshotDTO;
  authorizedTeamId: string;
  teamName: string;
  teamTag: string;
}) {
  const { snapshot, connectionStatus, clockOffsetMs } = useTournamentStream(
    initialSnapshot.tournament.slug,
    initialSnapshot,
  );
  const countdown = useServerCountdown(snapshot.draftSession, clockOffsetMs);

  const [roleFilter, setRoleFilter] = useState<"ALL" | PlayerRole>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [isPending, startTransition] = useTransition();
  const [optimisticPickedId, addOptimisticPick] = useOptimistic<
    string | null,
    string | null
  >(null, (_current, nextPlayerId) => nextPlayerId);

  const draftSession = snapshot.draftSession;
  const myTeam = useMemo(
    () => snapshot.teams.find((t) => t.id === authorizedTeamId) ?? null,
    [snapshot.teams, authorizedTeamId],
  );

  const currentTurnTeam = useMemo(
    () =>
      snapshot.teams.find((t) => t.id === draftSession?.currentTeamId) ?? null,
    [snapshot.teams, draftSession?.currentTeamId],
  );

  const isMyTurn =
    draftSession !== null &&
    draftSession.state === "ACTIVE" &&
    draftSession.currentTeamId === authorizedTeamId &&
    snapshot.tournament.status === "DRAFT_ACTIVE";

  const filteredPool = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.availablePool.filter((player) => {
      if (player.id === optimisticPickedId) return false;
      if (roleFilter !== "ALL" && !player.roles.includes(roleFilter)) {
        return false;
      }
      if (q.length > 0 && !player.nickname.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [snapshot.availablePool, roleFilter, searchQuery, optimisticPickedId]);

  const handlePick = (playerId: string, nickname: string) => {
    if (!isMyTurn || isPending) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    startTransition(async () => {
      addOptimisticPick(playerId);
      const res = await submitCaptainPickAction({
        tournamentId: snapshot.tournament.id,
        teamId: authorizedTeamId,
        playerId,
      });

      if (!res.ok) {
        setErrorMessage(res.error);
      } else {
        setSuccessMessage(`Pick confirmado: ${nickname}`);
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Barra de Turno Exclusiva do Capitão */}
      <section
        className={cn(
          "rounded-xl border p-5 transition-colors",
          isMyTurn
            ? "border-emerald-400/70 bg-emerald-950/25"
            : draftSession?.state === "PAUSED"
              ? "border-slate-700 bg-[#0e1522]"
              : "border-slate-800 bg-[#0e1522]",
        )}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="gold">
                <Crown className="h-3 w-3" aria-hidden="true" />
                Sala do Capitão • [{teamTag}] {teamName}
              </Badge>
              {connectionStatus === "open" ? (
                <Badge variant="live">
                  <Wifi className="h-3 w-3" aria-hidden="true" />
                  SSE Conectado
                </Badge>
              ) : (
                <Badge variant="dire">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  {connectionStatus === "connecting"
                    ? "Conectando..."
                    : "Reconectando..."}
                </Badge>
              )}
              <Link
                href={`/t/${snapshot.tournament.slug}/draft`}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
              >
                <Radio className="h-3 w-3 text-amber-400" aria-hidden="true" />
                Planilha ao Vivo
              </Link>
              <Link
                href="/portal"
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-300 transition-colors"
              >
                <LayoutDashboard
                  className="h-3 w-3 text-sky-400"
                  aria-hidden="true"
                />
                Meu Portal
              </Link>
            </div>

            {!draftSession || draftSession.state === "PENDING" ? (
              <h2 className="text-lg font-bold text-white">
                Draft ainda não iniciado pelo Administrador
              </h2>
            ) : draftSession.state === "COMPLETED" ? (
              <h2 className="text-lg font-bold text-emerald-300">
                Draft finalizado! Seu elenco está completo.
              </h2>
            ) : draftSession.state === "PAUSED" ? (
              <h2 className="text-lg font-bold text-slate-200">
                Draft pausado pelo Administrador
              </h2>
            ) : isMyTurn ? (
              <div>
                <h2 className="text-xl font-extrabold text-emerald-300">
                  É A SUA VEZ DE ESCOLHER!
                </h2>
                <p className="text-xs text-emerald-200/80 tabular-nums">
                  Rodada {draftSession.currentRound} de{" "}
                  {draftSession.totalRounds} • Selecione um jogador abaixo antes
                  do tempo zerar.
                </p>
              </div>
            ) : (
              <div>
                <h2 className="text-lg font-bold text-white">
                  Aguardando escolha de{" "}
                  <span className="text-amber-300">
                    {currentTurnTeam
                      ? `[${currentTurnTeam.tag}] ${currentTurnTeam.name}`
                      : "outro capitão"}
                  </span>
                </h2>
                <p className="text-xs text-slate-400 tabular-nums">
                  Rodada {draftSession.currentRound}/{draftSession.totalRounds}{" "}
                  • Pick #{draftSession.currentPickIndex + 1}
                </p>
              </div>
            )}
          </div>

          {draftSession &&
          (draftSession.state === "ACTIVE" ||
            draftSession.state === "PAUSED") ? (
            <div
              className={cn(
                "flex items-center gap-3 self-start rounded-xl border px-4 py-3 sm:self-auto",
                draftSession.state === "PAUSED"
                  ? "border-slate-700 bg-slate-900"
                  : countdown.isUrgent || countdown.isExpired
                    ? "border-rose-500/60 bg-rose-950/40 text-rose-200 animate-pulse"
                    : isMyTurn
                      ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-200",
              )}
            >
              {draftSession.state === "PAUSED" ? (
                <PauseCircle
                  className="h-6 w-6 text-slate-400"
                  aria-hidden="true"
                />
              ) : (
                <Clock className="h-6 w-6" aria-hidden="true" />
              )}
              <div>
                <span className="block text-[11px] uppercase tracking-wider opacity-80">
                  Cronômetro
                </span>
                <span className="block font-mono text-2xl font-bold leading-none tabular-nums">
                  {String(countdown.remainingSeconds).padStart(2, "0")}s
                </span>
              </div>
            </div>
          ) : null}
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
          >
            <AlertCircle
              className="h-4 w-4 shrink-0 text-rose-400"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {successMessage ? (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-950/30 px-3.5 py-2.5 text-sm text-emerald-200"
          >
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
            <span>{successMessage}</span>
          </div>
        ) : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        {/* Elenco Atual do Meu Time */}
        <aside className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Seu Elenco ({myTeam?.roster.length ?? 0}/5)
            </h3>
            {myTeam?.draftOrder !== null && myTeam?.draftOrder !== undefined ? (
              <Badge variant="muted" className="tabular-nums">
                Ordem #{myTeam.draftOrder}
              </Badge>
            ) : null}
          </div>

          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((slot) => {
              const member =
                myTeam?.roster.find((p) => p.draftSlot === slot) ?? null;
              return (
                <div
                  key={slot}
                  className={cn(
                    "rounded-lg border p-2.5 text-xs",
                    slot === 1
                      ? "border-amber-500/40 bg-amber-500/10"
                      : member
                        ? "border-slate-700 bg-[#090e18]"
                        : "border-dashed border-slate-800 bg-[#080c14]",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <span className="font-mono text-[10px] uppercase text-slate-400">
                      {slot === 1
                        ? "Slot 1 • Capitão"
                        : `Slot ${slot} • Rodada ${slot - 1}`}
                    </span>
                    {member ? (
                      <PlayerRolesBadges roles={member.roles} compact />
                    ) : null}
                  </div>
                  {member ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {member.steamAvatarUrl ? (
                          <SteamAvatar
                            avatarUrl={member.steamAvatarUrl}
                            size="xs"
                            alt=""
                          />
                        ) : null}
                        <span className="truncate font-semibold text-white text-sm">
                          {member.nickname}
                        </span>
                      </div>
                      <DotaMedalBadge rankTier={member.dotaRankTier} compact />
                    </div>
                  ) : (
                    <div className="text-slate-500">Vaga aberta</div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Pool de Jogadores para Draftar */}
        <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-white">
                Pool Disponível ({filteredPool.length})
              </h3>
              <p className="text-xs text-slate-400">
                {isMyTurn
                  ? "Clique em Draftar para confirmar sua escolha imediatamente."
                  : "O botão Draftar será liberado quando for a vez do seu time."}
              </p>
            </div>

            <div className="relative w-full sm:w-60">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar jogador..."
                aria-label="Buscar jogador no pool"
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
                  aria-pressed={active}
                  onClick={() => setRoleFilter(filter.value)}
                  className={cn(
                    "rounded-lg border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                    active
                      ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                      : "border-slate-800 bg-[#090d16] text-slate-300 hover:border-slate-700",
                  )}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>

          {filteredPool.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
              Nenhum jogador disponível com os filtros selecionados.
            </div>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {filteredPool.map((player) => {
                const skillMeta = formatPlayerSkillMeta(
                  player.mmr,
                  player.rankLabel,
                );
                return (
                  <div
                    key={player.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090e18] p-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {player.steamAvatarUrl ? (
                          <SteamAvatar
                            avatarUrl={player.steamAvatarUrl}
                            size="sm"
                            alt=""
                          />
                        ) : null}
                        <span className="truncate font-semibold text-white text-sm">
                          {player.nickname}
                        </span>
                        <DotaMedalBadge
                          rankTier={player.dotaRankTier}
                          compact
                        />
                        <PlayerRolesBadges roles={player.roles} compact />
                      </div>
                      <p className="text-xs text-slate-400 tabular-nums">
                        {skillMeta ?? "MMR/Rank não informado"}
                      </p>
                    </div>

                    <Button
                      variant={isMyTurn ? "primary" : "secondary"}
                      size="sm"
                      disabled={!isMyTurn || isPending}
                      loading={isPending && optimisticPickedId === player.id}
                      onClick={() => handlePick(player.id, player.nickname)}
                    >
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Draftar
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
