"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Crown,
  Edit3,
  ExternalLink,
  Link2,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Unlink,
  UserCheck,
  Users,
} from "lucide-react";
import {
  DEFAULT_ADMIN_PLAYERS_FILTER_CRITERIA,
  filterAdminPlayers,
  hasActiveAdminPlayersFilters,
  summarizeAdminPlayers,
  type AdminPlayersFilterCriteria,
  type BotLobbyReadinessFilter,
} from "@/features/players/admin-players-filters";
import {
  PlayerRolesBadges,
  formatPlayerSkillMeta,
} from "@/features/draft/components/role-badge";
import {
  BotLobbyReadyBadge,
  DotaMedalBadge,
  SteamAvatar,
} from "@/features/steam/components/steam-badges";
import { TournamentStatusBadge } from "@/features/tournament/components/tournament-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AdminPlayersListData } from "@/server/steam/player-steam-sync";
import type { AdminPlayerDTO } from "@/types/domain";

const READINESS_FILTERS: ReadonlyArray<{
  value: BotLobbyReadinessFilter;
  label: string;
}> = [
  { value: "ALL", label: "Todos" },
  { value: "READY", label: "Pronto para Lobby Bot" },
  { value: "PENDING", label: "Steam pendente" },
];

interface AdminPlayerApiResponse {
  ok?: boolean;
  cached?: boolean;
  player?: AdminPlayerDTO;
  error?: string;
}

export function AdminPlayersManagerClient({
  initialData,
}: {
  initialData: AdminPlayersListData;
}) {
  const router = useRouter();
  const [isRefreshingRouter, startRouterTransition] = useTransition();

  const [overridesById, setOverridesById] = useState<
    Record<string, AdminPlayerDTO>
  >({});
  const [criteria, setCriteria] = useState<AdminPlayersFilterCriteria>(
    DEFAULT_ADMIN_PLAYERS_FILTER_CRITERIA,
  );
  const [steamInputs, setSteamInputs] = useState<Record<string, string>>({});
  const [busyAction, setBusyAction] = useState<{
    playerId: string;
    kind: "steam-link" | "steam-refresh" | "steam-unlink" | "edit-save";
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  // Edição rápida de nickname / MMR / rankLabel
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [editNickname, setEditNickname] = useState("");
  const [editMmr, setEditMmr] = useState("");
  const [editRankLabel, setEditRankLabel] = useState("");

  const players = useMemo(
    () => initialData.players.map((p) => overridesById[p.id] ?? p),
    [initialData.players, overridesById],
  );

  const tournamentScopedPlayers = useMemo(() => {
    if (criteria.tournamentId === "ALL") {
      return players;
    }
    return players.filter((p) => p.tournamentId === criteria.tournamentId);
  }, [players, criteria.tournamentId]);

  const summary = useMemo(
    () => summarizeAdminPlayers(tournamentScopedPlayers),
    [tournamentScopedPlayers],
  );

  const filteredPlayers = useMemo(
    () => filterAdminPlayers(players, criteria),
    [players, criteria],
  );

  const filtersActive = hasActiveAdminPlayersFilters(criteria);

  const applyUpdatedPlayer = (updated: AdminPlayerDTO) => {
    setOverridesById((prev) => ({
      ...prev,
      [updated.id]: updated,
    }));
    startRouterTransition(() => {
      router.refresh();
    });
  };

  const handleSteamLink = async (
    e: React.FormEvent<HTMLFormElement>,
    player: AdminPlayerDTO,
  ) => {
    e.preventDefault();
    if (busyAction !== null) return;

    const identifier = (steamInputs[player.id] ?? "").trim();
    if (!identifier) {
      setFeedback({
        type: "error",
        text: `Informe um SteamID64, AccountID32 ou URL para ${player.nickname}.`,
      });
      return;
    }

    setFeedback(null);
    setBusyAction({ playerId: player.id, kind: "steam-link" });

    try {
      const response = await fetch(`/api/admin/players/${player.id}/steam`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier }),
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as AdminPlayerApiResponse;

      if (!response.ok || !data.ok || !data.player) {
        setFeedback({
          type: "error",
          text:
            data.error ??
            `Não foi possível vincular a Steam de ${player.nickname}.`,
        });
        return;
      }

      setSteamInputs((prev) => ({ ...prev, [player.id]: "" }));
      applyUpdatedPlayer(data.player);
      setFeedback({
        type: "ok",
        text: `Steam de ${data.player.nickname} vinculada e sincronizada (AccountID32: ${data.player.steamAccountId32 ?? "—"}).`,
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de conexão ao vincular perfil Steam.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSteamRefresh = async (player: AdminPlayerDTO) => {
    if (busyAction !== null || !player.steamId64) return;

    setFeedback(null);
    setBusyAction({ playerId: player.id, kind: "steam-refresh" });

    try {
      const response = await fetch(`/api/admin/players/${player.id}/steam`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceRefresh: true }),
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as AdminPlayerApiResponse;

      if (!response.ok || !data.ok || !data.player) {
        setFeedback({
          type: "error",
          text:
            data.error ??
            `Não foi possível atualizar a Steam de ${player.nickname}.`,
        });
        return;
      }

      applyUpdatedPlayer(data.player);
      setFeedback({
        type: "ok",
        text: `Dados Steam de ${data.player.nickname} atualizados.`,
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de conexão ao atualizar dados Steam.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSteamUnlink = async (player: AdminPlayerDTO) => {
    if (busyAction !== null || !player.steamId64) return;

    setFeedback(null);
    setBusyAction({ playerId: player.id, kind: "steam-unlink" });

    try {
      const response = await fetch(`/api/admin/players/${player.id}/steam`, {
        method: "DELETE",
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as AdminPlayerApiResponse;

      if (!response.ok || !data.ok || !data.player) {
        setFeedback({
          type: "error",
          text:
            data.error ??
            `Não foi possível desvincular a Steam de ${player.nickname}.`,
        });
        return;
      }

      setSteamInputs((prev) => ({ ...prev, [player.id]: "" }));
      applyUpdatedPlayer(data.player);
      setFeedback({
        type: "ok",
        text: `Steam de ${data.player.nickname} desvinculada.`,
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de conexão ao desvincular perfil Steam.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const startEditPlayer = (player: AdminPlayerDTO) => {
    setEditingPlayerId(player.id);
    setEditNickname(player.nickname);
    setEditMmr(player.mmr !== null ? String(player.mmr) : "");
    setEditRankLabel(player.rankLabel ?? "");
  };

  const handleSaveMetadata = async (
    e: React.FormEvent<HTMLFormElement>,
    player: AdminPlayerDTO,
  ) => {
    e.preventDefault();
    if (busyAction !== null) return;

    const trimmedNickname = editNickname.trim();
    if (!trimmedNickname) {
      setFeedback({
        type: "error",
        text: "Nickname é obrigatório.",
      });
      return;
    }

    setFeedback(null);
    setBusyAction({ playerId: player.id, kind: "edit-save" });

    try {
      const response = await fetch(`/api/admin/players/${player.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nickname: trimmedNickname,
          mmr: editMmr.trim() === "" ? null : Number(editMmr),
          rankLabel: editRankLabel.trim() === "" ? null : editRankLabel.trim(),
        }),
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as AdminPlayerApiResponse;

      if (!response.ok || !data.ok || !data.player) {
        setFeedback({
          type: "error",
          text:
            data.error ??
            `Não foi possível atualizar os dados de ${player.nickname}.`,
        });
        return;
      }

      setEditingPlayerId(null);
      applyUpdatedPlayer(data.player);
      setFeedback({
        type: "ok",
        text: `Dados de ${data.player.nickname} atualizados.`,
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de conexão ao atualizar jogador.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
              <Shield className="h-4 w-4" aria-hidden="true" />
              Administração Global • Preparação Bot Lobby
            </div>
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              Jogadores &amp; Sincronização Steam
            </h1>
            <p className="text-xs text-slate-400">
              Gerencie SteamID64, AccountID32, medalhas e prontidão de convite
              para Lobby Bot de todos os jogadores inscritos nos campeonatos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/users"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Gerenciar Usuários
            </Link>
            <Link
              href="/admin"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Voltar para Campeonatos
            </Link>
          </div>
        </div>

        {/* Contadores Resumidos */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-[#090e18] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Total de Jogadores
            </p>
            <p className="mt-1 text-2xl font-bold text-white tabular-nums">
              {summary.total}
            </p>
          </div>
          <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-300">
              Prontos para Lobby Bot
            </p>
            <p className="mt-1 text-2xl font-bold text-emerald-200 tabular-nums">
              {summary.ready}
            </p>
          </div>
          <div className="rounded-lg border border-amber-500/35 bg-amber-950/20 px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-amber-300">
              Steam Pendente
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-200 tabular-nums">
              {summary.pending}
            </p>
          </div>
        </div>
      </section>

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          aria-live={feedback.type === "error" ? "assertive" : "polite"}
          className={
            feedback.type === "error"
              ? "flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-4 py-2.5 text-sm text-rose-200"
              : "flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-200"
          }
        >
          {feedback.type === "error" ? (
            <AlertCircle
              className="h-4 w-4 shrink-0 text-rose-400"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* Filtros e Listagem */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-amber-400" aria-hidden="true" />
            Jogadores Cadastrados ({filteredPlayers.length} de {players.length})
          </h2>
          {isRefreshingRouter ? (
            <span className="text-xs text-slate-400">Sincronizando...</span>
          ) : null}
        </div>

        <search
          aria-label="Filtrar jogadores e prontidão Steam"
          className="rounded-lg border border-slate-800 bg-[#090d16]/80 p-3.5 space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[260px_1fr]">
            <div className="space-y-1">
              <label
                htmlFor="admin-players-tournament-filter"
                className="block text-xs font-medium text-slate-300"
              >
                Campeonato
              </label>
              <select
                id="admin-players-tournament-filter"
                value={criteria.tournamentId}
                onChange={(e) =>
                  setCriteria((prev) => ({
                    ...prev,
                    tournamentId: e.target.value,
                  }))
                }
                className="h-9 w-full rounded-lg border border-slate-700 bg-[#0e1522] px-3 text-sm text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="ALL">Todos os campeonatos</option>
                {initialData.tournaments.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="admin-players-search"
                className="block text-xs font-medium text-slate-300"
              >
                Buscar jogador ou conta
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="admin-players-search"
                  type="search"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={criteria.search}
                  onChange={(e) =>
                    setCriteria((prev) => ({
                      ...prev,
                      search: e.target.value,
                    }))
                  }
                  placeholder="Nickname, nome Steam, SteamID64, AccountID32 ou @username..."
                  className="h-9 w-full rounded-lg border border-slate-700 bg-[#0e1522] pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Filtrar por prontidão para Lobby Bot"
              className="flex flex-wrap gap-1.5"
            >
              {READINESS_FILTERS.map((filter) => {
                const active = criteria.readiness === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setCriteria((prev) => ({
                        ...prev,
                        readiness: filter.value,
                      }))
                    }
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                      active
                        ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                        : "border-slate-800 bg-[#0e1522] text-slate-300 hover:border-slate-700 hover:text-white",
                    )}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>

            {filtersActive ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setCriteria(DEFAULT_ADMIN_PLAYERS_FILTER_CRITERIA)
                }
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Limpar filtros
              </Button>
            ) : null}
          </div>
        </search>

        {filteredPlayers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
            Nenhum jogador encontrado com os filtros selecionados.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredPlayers.map((player) => {
              const isEditing = editingPlayerId === player.id;
              const isPlayerBusy = busyAction?.playerId === player.id;
              const steamInputValue = steamInputs[player.id] ?? "";
              const skillMeta = formatPlayerSkillMeta(
                player.mmr,
                player.rankLabel,
              );

              return (
                <article
                  key={player.id}
                  className="rounded-xl border border-slate-800 bg-[#090e18] p-4 space-y-3"
                >
                  {/* Linha Principal: Identidade + Contexto + Ação Rápida */}
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex items-start gap-3 min-w-0">
                      <SteamAvatar
                        avatarUrl={player.steamAvatarUrl}
                        size="md"
                        alt={
                          player.steamPersonaName
                            ? `Avatar Steam de ${player.steamPersonaName}`
                            : ""
                        }
                      />

                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">
                            {player.nickname}
                          </span>
                          <DotaMedalBadge
                            rankTier={player.dotaRankTier}
                            compact
                          />
                          <BotLobbyReadyBadge
                            ready={player.botLobbyReady}
                            compact
                          />
                          {player.isCaptain ? (
                            <Badge variant="gold">
                              <Crown className="h-3 w-3" aria-hidden="true" />
                              Capitão
                            </Badge>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                          <span>
                            Campeonato:{" "}
                            <Link
                              href={`/admin/t/${player.tournamentSlug}`}
                              className="font-semibold text-amber-300 hover:underline"
                            >
                              {player.tournamentName}
                            </Link>
                          </span>
                          <TournamentStatusBadge
                            status={player.tournamentStatus}
                          />
                          <span>
                            Time:{" "}
                            {player.teamTag && player.teamName ? (
                              <strong className="text-slate-200">
                                [{player.teamTag}] {player.teamName}
                              </strong>
                            ) : (
                              <span>Pool (Sem time)</span>
                            )}
                          </span>
                          <span>
                            Conta:{" "}
                            {player.linkedUsername ? (
                              <span className="font-mono text-sky-300">
                                @{player.linkedUsername}
                              </span>
                            ) : (
                              <span>Sem conta vinculada</span>
                            )}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                          <PlayerRolesBadges roles={player.roles} compact />
                          {skillMeta ? (
                            <span className="tabular-nums">{skillMeta}</span>
                          ) : null}
                          {player.steamPersonaName ? (
                            <span>
                              Steam:{" "}
                              <strong className="text-slate-300">
                                {player.steamPersonaName}
                              </strong>
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {player.steamProfileUrl ? (
                        <a
                          href={player.steamProfileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700 bg-[#0e1522] px-2.5 text-xs font-medium text-sky-300 hover:border-sky-400/50 hover:text-sky-200 transition-colors"
                        >
                          <span>Abrir na Steam</span>
                          <ExternalLink
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                        </a>
                      ) : null}

                      <Button
                        type="button"
                        size="sm"
                        variant={isEditing ? "secondary" : "outline"}
                        disabled={busyAction !== null}
                        onClick={() =>
                          isEditing
                            ? setEditingPlayerId(null)
                            : startEditPlayer(player)
                        }
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        {isEditing ? "Fechar edição" : "Editar dados"}
                      </Button>
                    </div>
                  </div>

                  {/* Identificadores Canônicos Steam */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-slate-800/90 bg-[#0e1522] px-3 py-2 text-xs">
                    <span className="font-mono tabular-nums text-slate-300">
                      SteamID64:{" "}
                      <strong className="text-white">
                        {player.steamId64 ?? "—"}
                      </strong>
                    </span>
                    <span className="font-mono tabular-nums text-slate-300">
                      AccountID32:{" "}
                      <strong className="text-white">
                        {player.steamAccountId32 ?? "—"}
                      </strong>
                    </span>
                  </div>

                  {/* Formulário Inline de Vinculação/Sync Steam */}
                  <form
                    onSubmit={(e) => handleSteamLink(e, player)}
                    className="flex flex-col gap-2 sm:flex-row sm:items-center"
                  >
                    <label
                      htmlFor={`steam-input-${player.id}`}
                      className="sr-only"
                    >
                      SteamID64, AccountID32 ou URL para {player.nickname}
                    </label>
                    <input
                      id={`steam-input-${player.id}`}
                      name="steamIdentifier"
                      type="text"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={steamInputValue}
                      onChange={(e) =>
                        setSteamInputs((prev) => ({
                          ...prev,
                          [player.id]: e.target.value,
                        }))
                      }
                      placeholder={
                        player.steamId64
                          ? "Alterar Steam (ID64, AccountID32 ou URL)..."
                          : "Vincular Steam (ID64, AccountID32 ou URL)..."
                      }
                      className="h-8 flex-1 rounded-md border border-slate-700 bg-[#0e1522] px-2.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        type="submit"
                        size="sm"
                        variant="gold"
                        loading={
                          isPlayerBusy && busyAction?.kind === "steam-link"
                        }
                        disabled={busyAction !== null}
                      >
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {player.steamId64 ? "Salvar Steam" : "Vincular Steam"}
                      </Button>

                      {player.steamId64 ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={
                              isPlayerBusy &&
                              busyAction?.kind === "steam-refresh"
                            }
                            disabled={busyAction !== null}
                            onClick={() => handleSteamRefresh(player)}
                          >
                            <RefreshCw
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Atualizar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            loading={
                              isPlayerBusy &&
                              busyAction?.kind === "steam-unlink"
                            }
                            disabled={busyAction !== null}
                            onClick={() => handleSteamUnlink(player)}
                            className="border-rose-500/35 text-rose-200 hover:bg-rose-950/40 hover:border-rose-400/50"
                          >
                            <Unlink
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Desvincular
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </form>

                  {/* Edição Rápida de Metadados (nickname / mmr / rankLabel) */}
                  {isEditing ? (
                    <form
                      onSubmit={(e) => handleSaveMetadata(e, player)}
                      className="grid gap-2.5 rounded-lg border border-slate-800 bg-[#0e1522] p-3 sm:grid-cols-4 sm:items-end"
                    >
                      <div className="space-y-1">
                        <label
                          htmlFor={`edit-nick-${player.id}`}
                          className="block text-[11px] text-slate-300"
                        >
                          Nickname
                        </label>
                        <input
                          id={`edit-nick-${player.id}`}
                          type="text"
                          required
                          maxLength={40}
                          value={editNickname}
                          onChange={(e) => setEditNickname(e.target.value)}
                          className="h-8 w-full rounded border border-slate-700 bg-[#090d16] px-2 text-xs text-white"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`edit-mmr-${player.id}`}
                          className="block text-[11px] text-slate-300"
                        >
                          MMR (opcional)
                        </label>
                        <input
                          id={`edit-mmr-${player.id}`}
                          type="number"
                          min={0}
                          max={20000}
                          value={editMmr}
                          onChange={(e) => setEditMmr(e.target.value)}
                          placeholder="Ex.: 4500"
                          className="h-8 w-full rounded border border-slate-700 bg-[#090d16] px-2 font-mono text-xs text-white tabular-nums"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`edit-rank-${player.id}`}
                          className="block text-[11px] text-slate-300"
                        >
                          Rank / Tier (opcional)
                        </label>
                        <input
                          id={`edit-rank-${player.id}`}
                          type="text"
                          maxLength={40}
                          value={editRankLabel}
                          onChange={(e) => setEditRankLabel(e.target.value)}
                          placeholder="Ex.: Divine II"
                          className="h-8 w-full rounded border border-slate-700 bg-[#090d16] px-2 text-xs text-white"
                        />
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="submit"
                          size="sm"
                          variant="primary"
                          loading={
                            isPlayerBusy && busyAction?.kind === "edit-save"
                          }
                          disabled={busyAction !== null}
                        >
                          Salvar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busyAction !== null}
                          onClick={() => setEditingPlayerId(null)}
                        >
                          Cancelar
                        </Button>
                      </div>
                    </form>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
