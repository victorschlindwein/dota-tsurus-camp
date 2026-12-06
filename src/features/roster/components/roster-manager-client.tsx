"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Edit3,
  ExternalLink,
  ListOrdered,
  Plus,
  Shield,
  Trash2,
  UserPlus,
} from "lucide-react";
import {
  assignCaptainAction,
  createPlayerAction,
  createTeamAction,
  deletePlayerAction,
  deleteTeamAction,
  setTeamDraftOrdersAction,
  updatePlayerAction,
  updateTeamAction,
} from "@/features/roster/roster-actions";
import {
  PlayerRolesBadges,
  formatPlayerSkillMeta,
} from "@/features/draft/components/role-badge";
import {
  BotLobbyReadyBadge,
  DotaMedalBadge,
  SteamAvatar,
} from "@/features/steam/components/steam-badges";
import { PlayerFilterBar } from "@/features/players/components/player-filter-bar";
import {
  DEFAULT_PLAYER_FILTER_CRITERIA,
  filterPlayers,
  type PlayerFilterCriteria,
} from "@/features/players/player-filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  PLAYER_ROLE_LABELS,
  PLAYER_ROLE_SHORT_LABELS,
  cn,
  formatPlayerRolesText,
  normalizePlayerRoles,
} from "@/lib/utils";
import {
  PLAYER_ROLE_ORDER,
  type PlayerDTO,
  type PlayerRole,
  type TeamDTO,
  type TournamentStatus,
} from "@/types/domain";

function toggleRoleSelection(
  current: ReadonlyArray<PlayerRole>,
  role: PlayerRole,
): PlayerRole[] {
  if (current.includes(role)) {
    return current.filter((r) => r !== role);
  }
  return normalizePlayerRoles([...current, role]);
}

function toggleAllRolesSelection(
  current: ReadonlyArray<PlayerRole>,
): PlayerRole[] {
  return current.length === PLAYER_ROLE_ORDER.length
    ? ["POS_1"]
    : [...PLAYER_ROLE_ORDER];
}

export function RosterManagerClient({
  tournamentId,
  tournamentSlug,
  tournamentStatus,
  teams,
  availablePool,
}: {
  tournamentId: string;
  tournamentSlug: string;
  tournamentStatus: TournamentStatus;
  teams: TeamDTO[];
  availablePool: PlayerDTO[];
}) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  // Novo jogador
  const [nickname, setNickname] = useState("");
  const [roles, setRoles] = useState<PlayerRole[]>(["POS_1"]);
  const [mmr, setMmr] = useState("");
  const [rankLabel, setRankLabel] = useState("");
  const [steamIdentifier, setSteamIdentifier] = useState("");

  // Edição inline de jogador
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [editNickname, setEditNickname] = useState("");
  const [editRoles, setEditRoles] = useState<PlayerRole[]>(["POS_1"]);
  const [editMmr, setEditMmr] = useState("");
  const [editRankLabel, setEditRankLabel] = useState("");
  const [editSteamIdentifier, setEditSteamIdentifier] = useState("");
  const [editClearSteam, setEditClearSteam] = useState(false);

  // Novo time
  const [teamName, setTeamName] = useState("");
  const [teamTag, setTeamTag] = useState("");
  const [teamDraftOrder, setTeamDraftOrder] = useState("");
  const [teamCaptainId, setTeamCaptainId] = useState("");

  // Edição inline de time
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editTeamName, setEditTeamName] = useState("");
  const [editTeamTag, setEditTeamTag] = useState("");

  // Seleção de capitão por time
  const [captainSelections, setCaptainSelections] = useState<
    Record<string, string>
  >({});

  // Ordem do draft (mapa teamId -> order string)
  const [draftOrderInputs, setDraftOrderInputs] = useState<
    Record<string, string>
  >({});

  // Filtro da lista de jogadores
  const [filterCriteria, setFilterCriteria] = useState<PlayerFilterCriteria>(
    DEFAULT_PLAYER_FILTER_CRITERIA,
  );

  // Confirmação de remoção
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { kind: "team"; id: string; label: string }
    | { kind: "player"; id: string; label: string }
    | null
  >(null);

  const canModifyTeams = tournamentStatus === "DRAFT_PENDING";
  const canAddPlayers =
    tournamentStatus === "DRAFT_PENDING" || tournamentStatus === "DRAFT_ACTIVE";

  const allPlayers = useMemo(() => {
    const map = new Map<string, PlayerDTO>();
    for (const p of availablePool) map.set(p.id, p);
    for (const t of teams) {
      for (const p of t.roster) map.set(p.id, p);
    }
    return Array.from(map.values()).sort((a, b) =>
      a.nickname.localeCompare(b.nickname),
    );
  }, [availablePool, teams]);

  const filteredPlayers = useMemo(
    () => filterPlayers(allPlayers, filterCriteria),
    [allPlayers, filterCriteria],
  );

  const handleCreatePlayer = (e: React.FormEvent) => {
    e.preventDefault();
    if (roles.length === 0) {
      setFeedback({ type: "error", text: "Selecione pelo menos 1 posição." });
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const trimmedSteam = steamIdentifier.trim();
      const res = await createPlayerAction({
        tournamentId,
        nickname,
        roles,
        mmr: mmr.trim() === "" ? null : Number(mmr),
        rankLabel: rankLabel.trim() === "" ? null : rankLabel.trim(),
        steamIdentifier: trimmedSteam === "" ? null : trimmedSteam,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setNickname("");
      setRoles(["POS_1"]);
      setMmr("");
      setRankLabel("");
      setSteamIdentifier("");
      setFeedback({ type: "ok", text: "Jogador cadastrado com sucesso." });
    });
  };

  const startEditPlayer = (p: PlayerDTO) => {
    setEditingPlayerId(p.id);
    setEditNickname(p.nickname);
    setEditRoles(normalizePlayerRoles(p.roles));
    setEditMmr(p.mmr !== null ? String(p.mmr) : "");
    setEditRankLabel(p.rankLabel ?? "");
    setEditSteamIdentifier("");
    setEditClearSteam(false);
  };

  const handleSavePlayer = (playerId: string) => {
    if (editRoles.length === 0) {
      setFeedback({ type: "error", text: "Selecione pelo menos 1 posição." });
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const trimmedSteam = editSteamIdentifier.trim();
      const res = await updatePlayerAction({
        tournamentId,
        playerId,
        nickname: editNickname,
        roles: editRoles,
        mmr: editMmr.trim() === "" ? null : Number(editMmr),
        rankLabel: editRankLabel.trim() === "" ? null : editRankLabel.trim(),
        ...(editClearSteam
          ? { clearSteam: true }
          : trimmedSteam.length > 0
            ? { steamIdentifier: trimmedSteam }
            : {}),
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setEditingPlayerId(null);
      setEditSteamIdentifier("");
      setEditClearSteam(false);
      setFeedback({ type: "ok", text: "Jogador atualizado." });
    });
  };

  const handleCreateTeam = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createTeamAction({
        tournamentId,
        name: teamName,
        tag: teamTag.toUpperCase(),
        draftOrder:
          teamDraftOrder.trim() === "" ? null : Number(teamDraftOrder),
        captainPlayerId: teamCaptainId || null,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setTeamName("");
      setTeamTag("");
      setTeamDraftOrder("");
      setTeamCaptainId("");
      setFeedback({
        type: "ok",
        text: "Time cadastrado! Vincule a conta do capitão em Gerenciar Usuários para liberar a Sala do Capitão.",
      });
    });
  };

  const handleSaveTeamEdit = (teamId: string) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateTeamAction({
        tournamentId,
        teamId,
        name: editTeamName,
        tag: editTeamTag.toUpperCase(),
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setEditingTeamId(null);
      setFeedback({ type: "ok", text: "Time atualizado." });
    });
  };

  const handleAssignCaptain = (teamId: string) => {
    const playerId = captainSelections[teamId];
    if (!playerId) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await assignCaptainAction({
        tournamentId,
        teamId,
        playerId,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setCaptainSelections((prev) => ({ ...prev, [teamId]: "" }));
      setFeedback({ type: "ok", text: "Capitão vinculado ao time." });
    });
  };

  const handleSaveDraftOrders = () => {
    setFeedback(null);
    const teamOrders = teams.map((team, idx) => {
      const raw = draftOrderInputs[team.id];
      const parsed =
        raw !== undefined && raw.trim() !== ""
          ? Number(raw)
          : (team.draftOrder ?? idx + 1);
      return { teamId: team.id, draftOrder: parsed };
    });

    startTransition(async () => {
      const res = await setTeamDraftOrdersAction({
        tournamentId,
        teamOrders,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setDraftOrderInputs({});
      setFeedback({ type: "ok", text: "Ordem do Snake Draft atualizada." });
    });
  };

  const handleAutoNumberOrders = () => {
    const next: Record<string, string> = {};
    teams.forEach((team, idx) => {
      next[team.id] = String(idx + 1);
    });
    setDraftOrderInputs(next);
  };

  const executeDeleteConfirm = () => {
    if (!deleteConfirm) return;
    const target = deleteConfirm;
    setFeedback(null);
    startTransition(async () => {
      const res =
        target.kind === "team"
          ? await deleteTeamAction({ tournamentId, teamId: target.id })
          : await deletePlayerAction({ tournamentId, playerId: target.id });

      setDeleteConfirm(null);
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "ok",
        text:
          target.kind === "team"
            ? `Time "${target.label}" removido.`
            : `Jogador "${target.label}" removido.`,
      });
    });
  };

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "error"
              ? "flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-4 py-2.5 text-sm text-rose-200"
              : "flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-200"
          }
        >
          {feedback.type === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* Formulários de Criação */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Novo Time */}
        <form
          onSubmit={handleCreateTeam}
          className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Plus className="h-4 w-4 text-amber-400" />
              Cadastrar Time
            </h3>
            {!canModifyTeams ? (
              <Badge variant="muted">Travado após início do Draft</Badge>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs text-slate-300" htmlFor="new-team-name">
                Nome do Time
              </label>
              <input
                id="new-team-name"
                type="text"
                required
                disabled={!canModifyTeams}
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Ex.: Tsurus Radiant"
                className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white disabled:opacity-50"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-300" htmlFor="new-team-tag">
                Tag (2–8 chars)
              </label>
              <input
                id="new-team-tag"
                type="text"
                required
                minLength={2}
                maxLength={8}
                disabled={!canModifyTeams}
                value={teamTag}
                onChange={(e) => setTeamTag(e.target.value.toUpperCase())}
                placeholder="TSR"
                className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 font-mono text-sm uppercase text-white disabled:opacity-50"
              />
            </div>

            <div className="space-y-1">
              <label
                className="text-xs text-slate-300"
                htmlFor="new-team-order"
              >
                Ordem do Draft (opcional)
              </label>
              <input
                id="new-team-order"
                type="number"
                min={1}
                disabled={!canModifyTeams}
                value={teamDraftOrder}
                onChange={(e) => setTeamDraftOrder(e.target.value)}
                placeholder="1..N"
                className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 font-mono text-sm text-white tabular-nums disabled:opacity-50"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-300" htmlFor="new-team-cap">
                Capitão Inicial (opcional)
              </label>
              <select
                id="new-team-cap"
                disabled={!canModifyTeams}
                value={teamCaptainId}
                onChange={(e) => setTeamCaptainId(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white disabled:opacity-50"
              >
                <option value="">Selecionar depois...</option>
                {availablePool.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nickname} ({formatPlayerRolesText(p.roles)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <Button
            type="submit"
            variant="gold"
            disabled={!canModifyTeams || isPending}
            loading={isPending}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Cadastrar Time
          </Button>
        </form>

        {/* Novo Jogador */}
        <form
          onSubmit={handleCreatePlayer}
          className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-emerald-400" />
              Cadastrar Jogador no Pool
            </h3>
            {!canAddPlayers ? (
              <Badge variant="muted">Draft concluído</Badge>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                className="text-xs text-slate-300"
                htmlFor="new-player-nick"
              >
                Nickname
              </label>
              <input
                id="new-player-nick"
                type="text"
                required
                disabled={!canAddPlayers}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Ex.: BrusqueCarry"
                className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white disabled:opacity-50"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label
                  className="text-xs text-slate-300"
                  htmlFor="new-player-mmr"
                >
                  MMR (opcional)
                </label>
                <input
                  id="new-player-mmr"
                  type="number"
                  min={0}
                  max={20000}
                  disabled={!canAddPlayers}
                  value={mmr}
                  onChange={(e) => setMmr(e.target.value)}
                  placeholder="4500"
                  className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 font-mono text-sm text-white tabular-nums disabled:opacity-50"
                />
              </div>

              <div className="space-y-1">
                <label
                  className="text-xs text-slate-300"
                  htmlFor="new-player-rank"
                >
                  Rank/Tier (opcional)
                </label>
                <input
                  id="new-player-rank"
                  type="text"
                  maxLength={40}
                  disabled={!canAddPlayers}
                  value={rankLabel}
                  onChange={(e) => setRankLabel(e.target.value)}
                  placeholder="Divine II"
                  className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white disabled:opacity-50"
                />
              </div>
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label
                className="text-xs text-slate-300"
                htmlFor="new-player-steam"
              >
                Steam (ID64, AccountID32 ou URL) — opcional
              </label>
              <input
                id="new-player-steam"
                name="steamIdentifier"
                type="text"
                maxLength={300}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={!canAddPlayers}
                value={steamIdentifier}
                onChange={(e) => setSteamIdentifier(e.target.value)}
                placeholder="Ex.: 76561198012345678, 52079950 ou steamcommunity.com/id/..."
                className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white placeholder:text-slate-500 disabled:opacity-50"
              />
            </div>

            <fieldset
              disabled={!canAddPlayers}
              className="sm:col-span-2 space-y-2 rounded-lg border border-slate-800 bg-[#090d16] p-3 disabled:opacity-50"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <legend className="px-1 text-xs font-medium text-slate-300">
                  Posições Aptas (1 a 5)
                </legend>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {roles.length === PLAYER_ROLE_ORDER.length
                      ? "Todas (5/5)"
                      : `${roles.length}/5 selecionada(s)`}
                  </span>
                  <button
                    type="button"
                    disabled={!canAddPlayers}
                    aria-pressed={roles.length === PLAYER_ROLE_ORDER.length}
                    onClick={() =>
                      setRoles((curr) => toggleAllRolesSelection(curr))
                    }
                    className={cn(
                      "rounded border px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed",
                      roles.length === PLAYER_ROLE_ORDER.length
                        ? "border-violet-400/60 bg-violet-500/20 text-violet-200"
                        : "border-slate-700 bg-[#0e1522] text-slate-300 hover:border-slate-500 hover:text-white",
                    )}
                  >
                    Todas as posições
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {PLAYER_ROLE_ORDER.map((role) => {
                  const checked = roles.includes(role);
                  return (
                    <label
                      key={role}
                      className={cn(
                        "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer select-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-amber-400",
                        checked
                          ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                          : "border-slate-800 bg-[#0e1522] text-slate-300 hover:border-slate-700",
                        !canAddPlayers && "cursor-not-allowed",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!canAddPlayers}
                        onChange={() =>
                          setRoles((curr) => toggleRoleSelection(curr, role))
                        }
                        className="h-3.5 w-3.5 accent-amber-400"
                      />
                      <span className="truncate">
                        {PLAYER_ROLE_LABELS[role]}
                      </span>
                    </label>
                  );
                })}
              </div>

              {roles.length === 0 ? (
                <p role="alert" className="text-xs text-rose-400">
                  Selecione pelo menos 1 posição.
                </p>
              ) : null}
            </fieldset>
          </div>

          <Button
            type="submit"
            variant="primary"
            disabled={!canAddPlayers || isPending || roles.length === 0}
            loading={isPending}
          >
            <UserPlus className="h-4 w-4" />
            Adicionar Jogador
          </Button>
        </form>
      </div>

      {/* Ordem do Draft + Times Cadastrados */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ListOrdered className="h-4 w-4 text-amber-400" />
              Times, Capitães &amp; Ordem do Draft ({teams.length})
            </h3>
            <p className="text-xs text-slate-400">
              Cada time precisa de um capitão vinculado e ordem única de 1 até{" "}
              {Math.max(teams.length, 4)}.
            </p>
          </div>

          {canModifyTeams && teams.length >= 4 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleAutoNumberOrders}
                disabled={isPending}
              >
                Numerar 1..{teams.length}
              </Button>
              <Button
                variant="gold"
                size="sm"
                onClick={handleSaveDraftOrders}
                loading={isPending}
              >
                Salvar Ordem do Draft
              </Button>
            </div>
          ) : null}
        </div>

        {teams.length === 0 ? (
          <p className="text-sm text-slate-400">
            Nenhum time cadastrado ainda.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {teams.map((team, idx) => {
              const captain = team.roster.find((p) => p.isCaptain) ?? null;
              const orderValue =
                draftOrderInputs[team.id] ??
                (team.draftOrder !== null
                  ? String(team.draftOrder)
                  : String(idx + 1));

              return (
                <div
                  key={team.id}
                  className="rounded-xl border border-slate-800 bg-[#090e18] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    {editingTeamId === team.id ? (
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={editTeamTag}
                          onChange={(e) =>
                            setEditTeamTag(e.target.value.toUpperCase())
                          }
                          className="h-8 w-20 rounded border border-slate-700 bg-[#0e1522] px-2 font-mono text-xs uppercase text-white"
                        />
                        <input
                          type="text"
                          value={editTeamName}
                          onChange={(e) => setEditTeamName(e.target.value)}
                          className="h-8 flex-1 rounded border border-slate-700 bg-[#0e1522] px-2 text-sm text-white"
                        />
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => handleSaveTeamEdit(team.id)}
                          disabled={isPending}
                        >
                          Salvar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingTeamId(null)}
                        >
                          Cancelar
                        </Button>
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-300">
                            {team.tag}
                          </span>
                          <h4 className="truncate font-bold text-white">
                            {team.name}
                          </h4>
                        </div>
                        <p className="text-xs text-slate-400 tabular-nums mt-0.5">
                          Elenco: {team.roster.length}/5 • Ordem atual:{" "}
                          {team.draftOrder !== null
                            ? `#${team.draftOrder}`
                            : "Não definida"}
                        </p>
                      </div>
                    )}

                    {canModifyTeams && editingTeamId !== team.id ? (
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Editar time"
                          onClick={() => {
                            setEditingTeamId(team.id);
                            setEditTeamName(team.name);
                            setEditTeamTag(team.tag);
                          }}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Remover time"
                          onClick={() =>
                            setDeleteConfirm({
                              kind: "team",
                              id: team.id,
                              label: `[${team.tag}] ${team.name}`,
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {/* Ordem do Draft input */}
                  {canModifyTeams ? (
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor={`order-${team.id}`}
                        className="text-xs text-slate-400"
                      >
                        Ordem Draft:
                      </label>
                      <input
                        id={`order-${team.id}`}
                        type="number"
                        min={1}
                        max={Math.max(teams.length, 4)}
                        value={orderValue}
                        onChange={(e) =>
                          setDraftOrderInputs((prev) => ({
                            ...prev,
                            [team.id]: e.target.value,
                          }))
                        }
                        className="h-8 w-20 rounded border border-slate-700 bg-[#0e1522] px-2 font-mono text-xs text-white tabular-nums"
                      />
                    </div>
                  ) : null}

                  {/* Capitão */}
                  <div className="rounded-lg border border-slate-800 bg-[#0e1522] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-amber-300">
                        <Crown className="h-3.5 w-3.5" />
                        Capitão:
                      </span>
                      {captain ? (
                        <span className="flex items-center gap-1.5 font-semibold text-white min-w-0">
                          {captain.steamAvatarUrl ? (
                            <SteamAvatar
                              avatarUrl={captain.steamAvatarUrl}
                              size="xs"
                              alt=""
                            />
                          ) : null}
                          <span className="truncate">{captain.nickname}</span>
                          <DotaMedalBadge
                            rankTier={captain.dotaRankTier}
                            compact
                          />
                        </span>
                      ) : (
                        <span className="text-rose-300">Sem capitão</span>
                      )}
                    </div>

                    {canModifyTeams ? (
                      <div className="flex gap-2">
                        <select
                          aria-label={`Selecionar capitão para ${team.name}`}
                          value={captainSelections[team.id] ?? ""}
                          onChange={(e) =>
                            setCaptainSelections((prev) => ({
                              ...prev,
                              [team.id]: e.target.value,
                            }))
                          }
                          className="h-8 flex-1 rounded border border-slate-700 bg-[#090d16] px-2 text-xs text-slate-100"
                        >
                          <option value="">
                            {captain
                              ? "Trocar capitão..."
                              : "Vincular capitão..."}
                          </option>
                          {availablePool.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.nickname} ({formatPlayerRolesText(p.roles)})
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!captainSelections[team.id] || isPending}
                          onClick={() => handleAssignCaptain(team.id)}
                        >
                          Vincular
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {/* Acesso à Sala do Capitão por Conta Autenticada */}
                  <div className="rounded-lg border border-slate-800 bg-[#0e1522] p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs text-slate-300">
                        <Shield
                          className="h-3.5 w-3.5 text-amber-400"
                          aria-hidden="true"
                        />
                        Acesso do Capitão (Sessão)
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href="/admin/users"
                          className="inline-flex h-7 items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
                        >
                          Vincular em Usuários
                        </Link>
                        <Link
                          href={`/t/${tournamentSlug}/captain`}
                          className="inline-flex h-7 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                        >
                          Sala
                          <ExternalLink
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                        </Link>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      O capitão acessa{" "}
                      <code className="text-amber-300">
                        /t/{tournamentSlug}/captain
                      </code>{" "}
                      após fazer login com sua conta vinculada a este time em{" "}
                      <Link
                        href="/admin/users"
                        className="text-amber-300 underline hover:text-amber-200"
                      >
                        Gerenciar Usuários
                      </Link>
                      .
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Lista de Jogadores */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
        <h3
          id="roster-all-players-heading"
          className="text-base font-bold text-white"
        >
          Todos os Jogadores ({allPlayers.length})
        </h3>

        {allPlayers.length === 0 ? (
          <p className="text-sm text-slate-400">
            Nenhum jogador cadastrado neste campeonato.
          </p>
        ) : (
          <div className="space-y-4">
            <PlayerFilterBar
              criteria={filterCriteria}
              onChange={setFilterCriteria}
              totalCount={allPlayers.length}
              filteredCount={filteredPlayers.length}
              showAvailabilityToggle
            />

            {filteredPlayers.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-sm text-slate-400">
                Nenhum jogador encontrado com os filtros atuais.
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="roster-all-players-heading"
                className="overflow-x-auto"
              >
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-3">Nickname</th>
                      <th className="py-2 px-3">Posição</th>
                      <th className="py-2 px-3">MMR / Rank</th>
                      <th className="py-2 px-3">Steam / Bot Lobby</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 pl-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredPlayers.map((player) => {
                      const isEditing = editingPlayerId === player.id;
                      const team = player.teamId
                        ? teams.find((t) => t.id === player.teamId)
                        : null;

                      return (
                        <tr key={player.id} className="hover:bg-slate-800/20">
                          <td className="py-2 pr-3 font-semibold text-white">
                            {isEditing ? (
                              <input
                                type="text"
                                aria-label={`Nickname de ${player.nickname}`}
                                value={editNickname}
                                onChange={(e) =>
                                  setEditNickname(e.target.value)
                                }
                                className="h-7 w-36 rounded border border-slate-700 bg-[#090d16] px-2 text-xs text-white"
                              />
                            ) : (
                              <div className="flex items-center gap-2">
                                {player.steamAvatarUrl ? (
                                  <SteamAvatar
                                    avatarUrl={player.steamAvatarUrl}
                                    size="xs"
                                    alt=""
                                  />
                                ) : null}
                                <span>{player.nickname}</span>
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            {isEditing ? (
                              <div className="space-y-1">
                                <div
                                  role="group"
                                  aria-label={`Posições de ${player.nickname}`}
                                  className="flex flex-wrap items-center gap-1"
                                >
                                  {PLAYER_ROLE_ORDER.map((r) => {
                                    const selected = editRoles.includes(r);
                                    return (
                                      <button
                                        key={r}
                                        type="button"
                                        aria-pressed={selected}
                                        title={PLAYER_ROLE_LABELS[r]}
                                        onClick={() =>
                                          setEditRoles((curr) =>
                                            toggleRoleSelection(curr, r),
                                          )
                                        }
                                        className={cn(
                                          "rounded border px-1.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer",
                                          selected
                                            ? "border-amber-500/60 bg-amber-500/20 text-amber-200"
                                            : "border-slate-700 bg-[#090d16] text-slate-400 hover:text-white",
                                        )}
                                      >
                                        {PLAYER_ROLE_SHORT_LABELS[r]}
                                      </button>
                                    );
                                  })}
                                  <button
                                    type="button"
                                    aria-pressed={
                                      editRoles.length ===
                                      PLAYER_ROLE_ORDER.length
                                    }
                                    onClick={() =>
                                      setEditRoles((curr) =>
                                        toggleAllRolesSelection(curr),
                                      )
                                    }
                                    className={cn(
                                      "rounded border px-1.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer",
                                      editRoles.length ===
                                        PLAYER_ROLE_ORDER.length
                                        ? "border-violet-400/60 bg-violet-500/20 text-violet-200"
                                        : "border-slate-700 bg-[#090d16] text-slate-300 hover:text-white",
                                    )}
                                  >
                                    Todas
                                  </button>
                                </div>
                                {editRoles.length === 0 ? (
                                  <p
                                    role="alert"
                                    className="text-[11px] text-rose-400"
                                  >
                                    Selecione pelo menos 1 posição.
                                  </p>
                                ) : null}
                              </div>
                            ) : (
                              <PlayerRolesBadges roles={player.roles} compact />
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-300 tabular-nums">
                            {isEditing ? (
                              <div className="flex gap-1">
                                <input
                                  type="number"
                                  aria-label={`MMR de ${player.nickname}`}
                                  value={editMmr}
                                  onChange={(e) => setEditMmr(e.target.value)}
                                  placeholder="MMR"
                                  className="h-7 w-20 rounded border border-slate-700 bg-[#090d16] px-1.5 font-mono text-xs text-white"
                                />
                                <input
                                  type="text"
                                  aria-label={`Rank de ${player.nickname}`}
                                  value={editRankLabel}
                                  onChange={(e) =>
                                    setEditRankLabel(e.target.value)
                                  }
                                  placeholder="Rank"
                                  className="h-7 w-24 rounded border border-slate-700 bg-[#090d16] px-1.5 text-xs text-white"
                                />
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <DotaMedalBadge
                                  rankTier={player.dotaRankTier}
                                  compact
                                />
                                {formatPlayerSkillMeta(
                                  player.mmr,
                                  player.rankLabel,
                                ) ? (
                                  <span>
                                    {formatPlayerSkillMeta(
                                      player.mmr,
                                      player.rankLabel,
                                    )}
                                  </span>
                                ) : !player.dotaRankTier ? (
                                  <span className="text-slate-500">—</span>
                                ) : null}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            {isEditing ? (
                              <div className="space-y-1.5 min-w-48">
                                <input
                                  type="text"
                                  aria-label={`Steam de ${player.nickname}`}
                                  autoCorrect="off"
                                  autoCapitalize="none"
                                  spellCheck={false}
                                  disabled={editClearSteam}
                                  value={editSteamIdentifier}
                                  onChange={(e) =>
                                    setEditSteamIdentifier(e.target.value)
                                  }
                                  placeholder={
                                    player.steamId64
                                      ? "Novo ID64, ID32 ou URL..."
                                      : "ID64, AccountID32 ou URL..."
                                  }
                                  className="h-7 w-full rounded border border-slate-700 bg-[#090d16] px-2 text-xs text-white placeholder:text-slate-500 disabled:opacity-50"
                                />
                                {player.steamId64 ? (
                                  <label className="inline-flex items-center gap-1.5 text-[11px] text-rose-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={editClearSteam}
                                      onChange={(e) =>
                                        setEditClearSteam(e.target.checked)
                                      }
                                      className="h-3.5 w-3.5 accent-rose-500"
                                    />
                                    <span>Limpar Steam</span>
                                  </label>
                                ) : null}
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <BotLobbyReadyBadge
                                  ready={Boolean(player.botLobbyReady)}
                                  compact
                                />
                                {player.steamAccountId32 !== null &&
                                player.steamAccountId32 !== undefined ? (
                                  <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                                    ID32: {player.steamAccountId32}
                                  </p>
                                ) : null}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            {player.isCaptain ? (
                              <Badge variant="gold">
                                Capitão {team ? `[${team.tag}]` : ""}
                              </Badge>
                            ) : player.status === "DRAFTED" ? (
                              <Badge variant="sky">
                                Draftado {team ? `[${team.tag}]` : ""}
                              </Badge>
                            ) : (
                              <Badge variant="radiant">Disponível</Badge>
                            )}
                          </td>
                          <td className="py-2 pl-3 text-right">
                            {isEditing ? (
                              <div className="inline-flex gap-1">
                                <Button
                                  size="sm"
                                  variant="primary"
                                  disabled={isPending || editRoles.length === 0}
                                  onClick={() => handleSavePlayer(player.id)}
                                >
                                  Salvar
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setEditingPlayerId(null)}
                                >
                                  Cancelar
                                </Button>
                              </div>
                            ) : (
                              <div className="inline-flex gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => startEditPlayer(player)}
                                  title="Editar jogador"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </Button>
                                {canModifyTeams ? (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    title="Remover jogador"
                                    onClick={() =>
                                      setDeleteConfirm({
                                        kind: "player",
                                        id: player.id,
                                        label: player.nickname,
                                      })
                                    }
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                                  </Button>
                                ) : null}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={deleteConfirm !== null}
        title={
          deleteConfirm?.kind === "team"
            ? "Remover time do campeonato?"
            : "Remover jogador do campeonato?"
        }
        description={
          deleteConfirm
            ? `Tem certeza que deseja remover "${deleteConfirm.label}"? Esta ação não pode ser desfeita.`
            : undefined
        }
        confirmLabel="Remover"
        loading={isPending}
        onCancel={() => setDeleteConfirm(null)}
        onConfirm={executeDeleteConfirm}
      />
    </div>
  );
}
