"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  ExternalLink,
  Gavel,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  Shield,
  Sliders,
  Trophy,
  Undo2,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  adminOverridePickAction,
  adminReplacePickAction,
  adminRevertLastPickAction,
  adminSetDraftStateAction,
  pauseDraftAction,
  resumeDraftAction,
  startDraftAction,
} from "@/features/draft/draft-actions";
import {
  adminResolveTiebreakAction,
  adminRevertToGroupStageAction,
  advanceToPlayoffsAction,
  updateTournamentSettingsAction,
} from "@/features/tournament/tournament-actions";
import { useTournamentStream } from "@/features/draft/hooks/use-tournament-stream";
import { useServerCountdown } from "@/features/draft/hooks/use-server-countdown";
import { DRAFT_SESSION_STATE_LABEL } from "@/features/draft/components/draft-session-state-label";
import { RosterManagerClient } from "@/features/roster/components/roster-manager-client";
import { MatchResultFormClient } from "@/features/match/components/match-result-form-client";
import { BotLobbyConfigCardClient } from "@/features/match/components/bot-lobby-config-card-client";
import { TournamentStatusBadge } from "./tournament-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn, formatPlayerRolesText } from "@/lib/utils";
import type { DraftPreconditionResult } from "@/features/draft/draft-engine";
import type {
  BOT_LOBBY_CONFIG_DEFAULTS,
  BotLobbyConfig,
  GroupSeriesBestOf,
  PlayoffSeriesBestOf,
} from "@/types/domain";
import type { TournamentSnapshotDTO } from "@/types/realtime";

type AdminTab = "overview" | "roster" | "draft" | "matches";

function computeLivePreconditions(
  teams: TournamentSnapshotDTO["teams"],
  availableCount: number,
): { ok: boolean; message: string } {
  const n = teams.length;
  if (n < 4) {
    return {
      ok: false,
      message: `São necessários pelo menos 4 times (atual: ${n}).`,
    };
  }
  const missingCaptain = teams.find((t) => !t.captainPlayerId);
  if (missingCaptain) {
    return {
      ok: false,
      message: `Time [${missingCaptain.tag}] ${missingCaptain.name} não possui capitão vinculado.`,
    };
  }
  const seenOrders = new Set<number>();
  for (const t of teams) {
    if (
      t.draftOrder === null ||
      t.draftOrder < 1 ||
      t.draftOrder > n ||
      seenOrders.has(t.draftOrder)
    ) {
      return {
        ok: false,
        message: `Ordem de draft deve ser única e contígua de 1 até ${n}.`,
      };
    }
    seenOrders.add(t.draftOrder);
  }
  const required = n * 4;
  if (availableCount < required) {
    return {
      ok: false,
      message: `Pool precisa de pelo menos ${required} jogadores disponíveis (atual: ${availableCount}).`,
    };
  }
  return {
    ok: true,
    message: `Pronto para iniciar (${n} times, ${required} picks).`,
  };
}

export function AdminTournamentPanelClient({
  initialSnapshot,
  initialPreconditions,
  initialBotLobbyConfig,
}: {
  initialSnapshot: TournamentSnapshotDTO;
  initialPreconditions: DraftPreconditionResult | null;
  initialBotLobbyConfig: BotLobbyConfig & typeof BOT_LOBBY_CONFIG_DEFAULTS;
}) {
  const { snapshot, connectionStatus, clockOffsetMs, resync } =
    useTournamentStream(initialSnapshot.tournament.slug, initialSnapshot);

  const countdown = useServerCountdown(snapshot.draftSession, clockOffsetMs);
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [botLeadMinutes, setBotLeadMinutes] = useState(
    initialBotLobbyConfig.leadMinutes,
  );
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  // Configurações do torneio
  const [name, setName] = useState(snapshot.tournament.name);
  const [draftPickSeconds, setDraftPickSeconds] = useState(
    snapshot.tournament.draftPickSeconds,
  );
  const [groupBestOf, setGroupBestOf] = useState<GroupSeriesBestOf>(
    snapshot.tournament.groupBestOf as GroupSeriesBestOf,
  );
  const [playoffBestOf, setPlayoffBestOf] = useState<PlayoffSeriesBestOf>(
    snapshot.tournament.playoffBestOf as PlayoffSeriesBestOf,
  );
  const [grandFinalBestOf, setGrandFinalBestOf] = useState<PlayoffSeriesBestOf>(
    snapshot.tournament.grandFinalBestOf as PlayoffSeriesBestOf,
  );

  // God Mode Draft controls
  const [overridePlayerId, setOverridePlayerId] = useState("");
  const [replacePickIndex, setReplacePickIndex] = useState<string>("");
  const [replaceNewPlayerId, setReplaceNewPlayerId] = useState("");
  const [customSeconds, setCustomSeconds] = useState(
    String(snapshot.tournament.draftPickSeconds),
  );
  const [customState, setCustomState] = useState<"ACTIVE" | "PAUSED">("PAUSED");
  const [confirmRevertDraftOpen, setConfirmRevertDraftOpen] = useState(false);

  // Desempate manual & Reversão de playoffs
  const [manualSeedOrder, setManualSeedOrder] = useState<string[] | null>(null);
  const [revertPlayoffsCascade, setRevertPlayoffsCascade] = useState<
    string[] | null
  >(null);

  const tournament = snapshot.tournament;
  const draftSession = snapshot.draftSession;
  const livePreconditions = computeLivePreconditions(
    snapshot.teams,
    snapshot.availablePool.length,
  );

  const groupMatches = useMemo(
    () => snapshot.matches.filter((m) => m.stage === "GROUP_STAGE"),
    [snapshot.matches],
  );
  const finishedGroupMatchesCount = useMemo(
    () => groupMatches.filter((m) => m.status === "FINISHED").length,
    [groupMatches],
  );
  const allGroupMatchesFinished =
    groupMatches.length > 0 &&
    finishedGroupMatchesCount === groupMatches.length;

  const effectiveSeedOrder = useMemo(() => {
    if (manualSeedOrder && manualSeedOrder.length === snapshot.teams.length) {
      return manualSeedOrder;
    }
    return snapshot.standings.map((s) => s.teamId);
  }, [manualSeedOrder, snapshot.standings, snapshot.teams.length]);

  const teamMap = useMemo(
    () => new Map(snapshot.teams.map((t) => [t.id, t])),
    [snapshot.teams],
  );

  const moveSeed = (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= effectiveSeedOrder.length) return;
    const next = [...effectiveSeedOrder];
    const currentItem = next[idx]!;
    next[idx] = next[targetIdx]!;
    next[targetIdx] = currentItem;
    setManualSeedOrder(next);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await updateTournamentSettingsAction({
        tournamentId: tournament.id,
        name,
        draftPickSeconds,
        ...(tournament.status === "DRAFT_PENDING" ||
        tournament.status === "DRAFT_ACTIVE"
          ? { groupBestOf }
          : {}),
        ...(tournament.status !== "PLAYOFFS" && tournament.status !== "FINISHED"
          ? { playoffBestOf, grandFinalBestOf }
          : {}),
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "ok", text: "Configurações atualizadas." });
    });
  };

  const handleSaveTiebreakSeeds = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await adminResolveTiebreakAction({
        tournamentId: tournament.id,
        orderedTeamIds: effectiveSeedOrder,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "ok",
        text: "Ordem manual de seeds salva com sucesso.",
      });
    });
  };

  const handleAdvanceToPlayoffs = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await advanceToPlayoffsAction({
        tournamentId: tournament.id,
        ...(manualSeedOrder ? { manualSeedOrder } : {}),
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setManualSeedOrder(null);
      setFeedback({
        type: "ok",
        text: "Playoffs Asymmetric Double Elimination gerados com sucesso!",
      });
    });
  };

  const handleRevertToGroupStage = (confirmCascade: boolean) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await adminRevertToGroupStageAction({
        tournamentId: tournament.id,
        confirmCascade,
      });
      if (!res.ok) {
        if (
          res.code === "CASCADE_CONFIRMATION_REQUIRED" &&
          res.impactedBracketSlots
        ) {
          setRevertPlayoffsCascade(res.impactedBracketSlots);
          return;
        }
        setRevertPlayoffsCascade(null);
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setRevertPlayoffsCascade(null);
      setFeedback({
        type: "ok",
        text: "Torneio revertido para GROUP_STAGE. Partidas de playoff removidas.",
      });
    });
  };

  const handleStartDraft = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await startDraftAction({ tournamentId: tournament.id });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "ok", text: "Snake Draft iniciado!" });
    });
  };

  const handlePauseDraft = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await pauseDraftAction({ tournamentId: tournament.id });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "ok", text: "Draft pausado." });
    });
  };

  const handleResumeDraft = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await resumeDraftAction({ tournamentId: tournament.id });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "ok", text: "Draft retomado!" });
    });
  };

  const handleSetDraftState = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await adminSetDraftStateAction({
        tournamentId: tournament.id,
        state: customState,
        remainingSeconds: Number(customSeconds),
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "ok",
        text: `Estado do draft ajustado (${customState}, ${customSeconds}s).`,
      });
    });
  };

  const handleOverridePick = () => {
    if (!overridePlayerId) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await adminOverridePickAction({
        tournamentId: tournament.id,
        playerId: overridePlayerId,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setOverridePlayerId("");
      setFeedback({ type: "ok", text: "Pick forçado no turno atual." });
    });
  };

  const executeRevertLastPick = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await adminRevertLastPickAction({
        tournamentId: tournament.id,
      });
      setConfirmRevertDraftOpen(false);
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "ok",
        text: "Último pick revertido. O draft foi pausado por segurança.",
      });
    });
  };

  const handleReplacePick = () => {
    if (replacePickIndex === "" || !replaceNewPlayerId) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await adminReplacePickAction({
        tournamentId: tournament.id,
        pickIndex: Number(replacePickIndex),
        newPlayerId: replaceNewPlayerId,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setReplacePickIndex("");
      setReplaceNewPlayerId("");
      setFeedback({
        type: "ok",
        text: "Pick substituído com sucesso e atualizado para todos em tempo real.",
      });
    });
  };

  const activeDraftTeam =
    snapshot.teams.find((t) => t.id === draftSession?.currentTeamId) ?? null;

  return (
    <div className="space-y-6">
      {/* Header do Painel Admin */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="gold">
                <Shield className="h-3 w-3" />
                God Mode Admin
              </Badge>
              <TournamentStatusBadge status={tournament.status} />
              {connectionStatus === "open" ? (
                <Badge variant="live">
                  <Wifi className="h-3 w-3" />
                  Sincronizado
                </Badge>
              ) : (
                <Badge variant="dire">
                  <WifiOff className="h-3 w-3" />
                  {connectionStatus === "connecting"
                    ? "Conectando..."
                    : "Reconectando..."}
                </Badge>
              )}
            </div>
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              {tournament.name}
            </h1>
            <p className="font-mono text-xs text-slate-400">
              /{tournament.slug} • {snapshot.teams.length} times •{" "}
              {snapshot.availablePool.length} disponíveis no pool
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/players"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Gerenciar Jogadores
            </Link>
            <Link
              href="/admin/users"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-semibold text-amber-300 hover:bg-amber-500/25"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Gerenciar Usuários
            </Link>
            <Link
              href={`/t/${tournament.slug}/draft`}
              target="_blank"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Planilha Pública
              <ExternalLink className="h-3 w-3" />
            </Link>
            <Link
              href={`/t/${tournament.slug}/bracket`}
              target="_blank"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Grupos &amp; Playoffs
              <ExternalLink className="h-3 w-3" />
            </Link>
            <Button variant="ghost" size="sm" onClick={resync}>
              <RefreshCw className="h-3.5 w-3.5" />
              Ressincronizar
            </Button>
          </div>
        </div>

        {/* Navegação de Abas do Admin */}
        <div
          role="tablist"
          aria-label="Seções do painel administrativo"
          className="flex flex-wrap gap-2 border-t border-slate-800 pt-3"
        >
          {(
            [
              {
                id: "overview",
                label: "Configurações & Fases",
                icon: Settings,
              },
              { id: "roster", label: "Elenco & Times", icon: Users },
              { id: "draft", label: "Controle do Draft", icon: Sliders },
              { id: "matches", label: "Partidas & Playoffs", icon: Trophy },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer",
                  active
                    ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                    : "border-slate-800 bg-[#090d16] text-slate-300 hover:border-slate-700 hover:text-white",
                )}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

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

      {/* ABA 1: Configurações & Transição de Fases */}
      {activeTab === "overview" ? (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveSettings}
            className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4"
          >
            <h2 className="text-base font-bold text-white">
              Configurações do Campeonato
            </h2>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <label className="text-xs text-slate-300" htmlFor="cfg-name">
                  Nome
                </label>
                <input
                  id="cfg-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-300" htmlFor="cfg-sec">
                  Tempo por Pick (seg ≥ 5)
                </label>
                <input
                  id="cfg-sec"
                  type="number"
                  min={5}
                  max={300}
                  required
                  value={draftPickSeconds}
                  onChange={(e) => setDraftPickSeconds(Number(e.target.value))}
                  className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 font-mono text-sm text-white tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-300" htmlFor="cfg-group">
                  Grupos Best-Of
                </label>
                <select
                  id="cfg-group"
                  disabled={
                    tournament.status !== "DRAFT_PENDING" &&
                    tournament.status !== "DRAFT_ACTIVE"
                  }
                  value={groupBestOf}
                  onChange={(e) =>
                    setGroupBestOf(Number(e.target.value) as GroupSeriesBestOf)
                  }
                  className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white disabled:opacity-50"
                >
                  <option value={1}>Md1</option>
                  <option value={2}>Md2</option>
                  <option value={3}>Md3</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-300" htmlFor="cfg-po">
                  Playoffs Best-Of
                </label>
                <select
                  id="cfg-po"
                  disabled={
                    tournament.status === "PLAYOFFS" ||
                    tournament.status === "FINISHED"
                  }
                  value={playoffBestOf}
                  onChange={(e) =>
                    setPlayoffBestOf(
                      Number(e.target.value) as PlayoffSeriesBestOf,
                    )
                  }
                  className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white disabled:opacity-50"
                >
                  <option value={1}>Md1</option>
                  <option value={3}>Md3</option>
                  <option value={5}>Md5</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-300" htmlFor="cfg-gf">
                  Grand Final Best-Of
                </label>
                <select
                  id="cfg-gf"
                  disabled={
                    tournament.status === "PLAYOFFS" ||
                    tournament.status === "FINISHED"
                  }
                  value={grandFinalBestOf}
                  onChange={(e) =>
                    setGrandFinalBestOf(
                      Number(e.target.value) as PlayoffSeriesBestOf,
                    )
                  }
                  className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white disabled:opacity-50"
                >
                  <option value={1}>Md1</option>
                  <option value={3}>Md3</option>
                  <option value={5}>Md5</option>
                </select>
              </div>
            </div>

            <Button type="submit" variant="gold" loading={isPending}>
              Salvar Configurações
            </Button>
          </form>

          <BotLobbyConfigCardClient
            tournamentId={tournament.id}
            initialConfig={initialBotLobbyConfig}
            onSaved={(cfg) => setBotLeadMinutes(cfg.leadMinutes)}
          />

          {/* Transição de Fases & Desempate Manual */}
          <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
            <h2 className="text-base font-bold text-white">
              Transição de Fases &amp; Desempate Manual
            </h2>

            {tournament.status === "DRAFT_PENDING" ||
            tournament.status === "DRAFT_ACTIVE" ? (
              <p className="text-sm text-slate-400">
                Conclua o Snake Draft na aba <strong>Controle do Draft</strong>{" "}
                para iniciar automaticamente a Fase de Grupos.
              </p>
            ) : tournament.status === "GROUP_STAGE" ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090e18] p-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-white tabular-nums">
                      Progresso da Fase de Grupos: {finishedGroupMatchesCount} /{" "}
                      {groupMatches.length} partidas finalizadas
                    </p>
                    <p className="text-xs text-slate-400">
                      Quando todas as partidas terminarem, avance para gerar a
                      chave Asymmetric Double Elimination (Seeds 1–4 Upper,
                      Seeds 5+ Lower).
                    </p>
                  </div>

                  <Button
                    variant="primary"
                    disabled={!allGroupMatchesFinished || isPending}
                    loading={isPending}
                    onClick={handleAdvanceToPlayoffs}
                  >
                    <Trophy className="h-4 w-4" />
                    Avançar para Playoffs
                  </Button>
                </div>

                {snapshot.hasUnresolvedTie ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-amber-500/60 bg-amber-950/30 p-4 text-sm text-amber-200 flex items-start gap-2.5"
                  >
                    <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400 mt-0.5" />
                    <div>
                      <p className="font-bold">
                        Empate Absoluto Detectado (hasUnresolvedTie)
                      </p>
                      <p className="text-xs text-amber-200/80 mt-0.5">
                        Dois ou mais times empataram em Pontos, Confronto Direto
                        e Total de Kills. Ajuste a ordem manual dos seeds abaixo
                        e clique em Salvar Seeds antes de avançar para os
                        Playoffs.
                      </p>
                    </div>
                  </div>
                ) : null}

                {allGroupMatchesFinished ? (
                  <div className="rounded-lg border border-slate-800 bg-[#090e18] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-white">
                          Definição de Seeds para os Playoffs
                        </h3>
                        <p className="text-xs text-slate-400">
                          Reordene manualmente se houver empate absoluto ou se
                          desejar ajustar os seeds.
                        </p>
                      </div>
                      <Button
                        variant="gold"
                        size="sm"
                        disabled={isPending}
                        onClick={handleSaveTiebreakSeeds}
                      >
                        Salvar Ordem de Seeds
                      </Button>
                    </div>

                    <div className="space-y-1.5">
                      {effectiveSeedOrder.map((teamId, idx) => {
                        const team = teamMap.get(teamId);
                        if (!team) return null;
                        return (
                          <div
                            key={teamId}
                            className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0e1522] px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="font-mono font-bold text-amber-300 tabular-nums w-14">
                                Seed #{idx + 1}
                              </span>
                              <span className="font-semibold text-white">
                                [{team.tag}] {team.name}
                              </span>
                              <Badge variant={idx < 4 ? "sky" : "muted"}>
                                {idx < 4 ? "Upper" : "Lower"}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={idx === 0}
                                onClick={() => moveSeed(idx, -1)}
                                title="Subir seed"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={idx === effectiveSeedOrder.length - 1}
                                onClick={() => moveSeed(idx, 1)}
                                title="Descer seed"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-rose-500/30 bg-rose-950/20 p-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-white">
                    God Mode: Reverter Playoffs para Fase de Grupos
                  </p>
                  <p className="text-xs text-slate-300">
                    Remove as partidas de playoff, limpa os seeds e permite
                    editar resultados ou desempates da fase de grupos.
                  </p>
                </div>
                <Button
                  variant="danger"
                  disabled={isPending}
                  onClick={() => handleRevertToGroupStage(false)}
                >
                  <RotateCcw className="h-4 w-4" />
                  Reverter para Grupos
                </Button>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* ABA 2: Elenco & Times */}
      {activeTab === "roster" ? (
        <RosterManagerClient
          tournamentId={tournament.id}
          tournamentSlug={tournament.slug}
          tournamentStatus={tournament.status}
          teams={snapshot.teams}
          availablePool={snapshot.availablePool}
        />
      ) : null}

      {/* ABA 3: Controle God Mode do Draft */}
      {activeTab === "draft" ? (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Gavel className="h-4 w-4 text-amber-400" />
                  Controle do Snake Draft
                </h2>
                <p className="text-xs text-slate-400">
                  Estado atual:{" "}
                  <strong className="text-white">
                    {
                      DRAFT_SESSION_STATE_LABEL[
                        draftSession?.state ?? "PENDING"
                      ]
                    }
                  </strong>
                  {activeDraftTeam
                    ? ` • Vez de [${activeDraftTeam.tag}] ${activeDraftTeam.name} (Rodada ${draftSession?.currentRound})`
                    : ""}
                </p>
              </div>

              {draftSession &&
              (draftSession.state === "ACTIVE" ||
                draftSession.state === "PAUSED") ? (
                <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-amber-200">
                  <Clock className="h-4 w-4" />
                  <span className="font-mono text-lg font-bold tabular-nums">
                    {String(countdown.remainingSeconds).padStart(2, "0")}s
                  </span>
                </div>
              ) : null}
            </div>

            {/* Pré-condições para iniciar */}
            {tournament.status === "DRAFT_PENDING" ? (
              <div
                className={cn(
                  "rounded-lg border p-3.5 text-xs flex flex-wrap items-center justify-between gap-3",
                  livePreconditions.ok
                    ? "border-emerald-500/40 bg-emerald-950/25 text-emerald-200"
                    : "border-amber-500/40 bg-amber-950/25 text-amber-200",
                )}
              >
                <span>
                  {livePreconditions.ok
                    ? livePreconditions.message
                    : initialPreconditions &&
                        !initialPreconditions.ok &&
                        snapshot.teams.length === initialSnapshot.teams.length
                      ? initialPreconditions.error
                      : livePreconditions.message}
                </span>
                <Button
                  variant="gold"
                  disabled={!livePreconditions.ok || isPending}
                  loading={isPending}
                  onClick={handleStartDraft}
                >
                  <Play className="h-4 w-4" />
                  Iniciar Snake Draft
                </Button>
              </div>
            ) : null}

            {/* Controles Pausar / Retomar / Desfazer */}
            {draftSession ? (
              <div className="flex flex-wrap items-center gap-2">
                {draftSession.state === "ACTIVE" ? (
                  <Button
                    variant="secondary"
                    disabled={isPending}
                    onClick={handlePauseDraft}
                  >
                    <Pause className="h-4 w-4" />
                    Pausar Draft
                  </Button>
                ) : null}

                {draftSession.state === "PAUSED" ? (
                  <Button
                    variant="primary"
                    disabled={isPending}
                    onClick={handleResumeDraft}
                  >
                    <Play className="h-4 w-4" />
                    Retomar Draft
                  </Button>
                ) : null}

                {draftSession.currentPickIndex > 0 &&
                tournament.status !== "PLAYOFFS" &&
                tournament.status !== "FINISHED" ? (
                  <Button
                    variant="danger"
                    disabled={isPending}
                    onClick={() => {
                      if (
                        draftSession.state === "COMPLETED" ||
                        tournament.status === "GROUP_STAGE"
                      ) {
                        setConfirmRevertDraftOpen(true);
                      } else {
                        executeRevertLastPick();
                      }
                    }}
                  >
                    <Undo2 className="h-4 w-4" />
                    Desfazer Último Pick (#{draftSession.currentPickIndex})
                  </Button>
                ) : null}
              </div>
            ) : null}
          </section>

          {/* Ajustar Timer / Estado + Forçar Pick */}
          {draftSession &&
          (draftSession.state === "ACTIVE" ||
            draftSession.state === "PAUSED") ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <form
                onSubmit={handleSetDraftState}
                className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4"
              >
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                  Ajustar Timer &amp; Estado (God Mode)
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="gm-draft-state"
                      className="text-xs text-slate-300"
                    >
                      Estado
                    </label>
                    <select
                      id="gm-draft-state"
                      value={customState}
                      onChange={(e) =>
                        setCustomState(e.target.value as "ACTIVE" | "PAUSED")
                      }
                      className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white"
                    >
                      <option value="ACTIVE">Em andamento (rodando)</option>
                      <option value="PAUSED">Pausado (congelado)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="gm-draft-sec"
                      className="text-xs text-slate-300"
                    >
                      Tempo Restante (seg ≥ 5)
                    </label>
                    <input
                      id="gm-draft-sec"
                      type="number"
                      min={5}
                      max={600}
                      value={customSeconds}
                      onChange={(e) => setCustomSeconds(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 font-mono text-sm text-white tabular-nums"
                    />
                  </div>
                </div>
                <Button type="submit" variant="secondary" disabled={isPending}>
                  Aplicar Estado &amp; Timer
                </Button>
              </form>

              <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                  Forçar Pick no Turno Atual
                </h3>
                <p className="text-xs text-slate-400">
                  Escolhe imediatamente um jogador disponível para{" "}
                  <strong className="text-amber-300">
                    {activeDraftTeam
                      ? `[${activeDraftTeam.tag}] ${activeDraftTeam.name}`
                      : "o time atual"}
                  </strong>
                  .
                </p>
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Selecionar jogador para forçar pick"
                    value={overridePlayerId}
                    onChange={(e) => setOverridePlayerId(e.target.value)}
                    className="h-9 flex-1 min-w-[200px] rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white"
                  >
                    <option value="">Selecionar jogador disponível...</option>
                    {snapshot.availablePool.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nickname} ({formatPlayerRolesText(p.roles)})
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="gold"
                    disabled={!overridePlayerId || isPending}
                    onClick={handleOverridePick}
                  >
                    Forçar Pick
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Substituir Pick já realizado */}
          {snapshot.picks.length > 0 ? (
            <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                  Substituir Pick Realizado (God Mode)
                </h3>
                <p className="text-xs text-slate-400">
                  Troca o jogador de um pick já efetuado por outro jogador
                  disponível no pool.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end">
                <div className="space-y-1">
                  <label
                    htmlFor="replace-pick-idx"
                    className="text-xs text-slate-300"
                  >
                    Pick a Substituir
                  </label>
                  <select
                    id="replace-pick-idx"
                    value={replacePickIndex}
                    onChange={(e) => setReplacePickIndex(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white"
                  >
                    <option value="">Selecione o pick...</option>
                    {snapshot.picks.map((pick) => {
                      const tm = teamMap.get(pick.teamId);
                      return (
                        <option key={pick.id} value={String(pick.pickIndex)}>
                          #{pick.pickIndex + 1} (R{pick.roundNumber}) • [
                          {tm?.tag ?? "?"}] {pick.playerNickname}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="replace-new-player"
                    className="text-xs text-slate-300"
                  >
                    Novo Jogador (Pool Disponível)
                  </label>
                  <select
                    id="replace-new-player"
                    value={replaceNewPlayerId}
                    onChange={(e) => setReplaceNewPlayerId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white"
                  >
                    <option value="">Selecione o novo jogador...</option>
                    {snapshot.availablePool.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nickname} ({formatPlayerRolesText(p.roles)})
                      </option>
                    ))}
                  </select>
                </div>

                <Button
                  variant="gold"
                  disabled={
                    replacePickIndex === "" || !replaceNewPlayerId || isPending
                  }
                  onClick={handleReplacePick}
                >
                  Substituir Pick
                </Button>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* ABA 4: Partidas & God Mode Playoffs */}
      {activeTab === "matches" ? (
        <MatchResultFormClient
          tournamentId={tournament.id}
          tournamentStatus={tournament.status}
          teams={snapshot.teams}
          matches={snapshot.matches}
          leadMinutes={botLeadMinutes}
          clockOffsetMs={clockOffsetMs}
        />
      ) : null}

      {/* Confirmação de Reabertura do Draft */}
      <ConfirmDialog
        open={confirmRevertDraftOpen}
        title="Reabrir Snake Draft?"
        description="O draft já foi concluído e as partidas da Fase de Grupos foram geradas. Desfazer o último pick apagará as partidas de grupo ainda não iniciadas e retornará o torneio para o Draft ao Vivo, com o draft pausado."
        confirmLabel="Desfazer e Reabrir Draft"
        confirmVariant="danger"
        loading={isPending}
        onCancel={() => setConfirmRevertDraftOpen(false)}
        onConfirm={executeRevertLastPick}
      />

      {/* Confirmação de Cascata DAG ao Reverter Playoffs -> Grupos */}
      <ConfirmDialog
        open={revertPlayoffsCascade !== null}
        title="Confirmar Reversão dos Playoffs (Cascata DAG)"
        description="Existem partidas de playoffs em andamento ou finalizadas que serão removidas permanentemente ao retornar à Fase de Grupos:"
        confirmLabel="Confirmar Reversão"
        confirmVariant="danger"
        loading={isPending}
        onCancel={() => setRevertPlayoffsCascade(null)}
        onConfirm={() => handleRevertToGroupStage(true)}
      >
        {revertPlayoffsCascade ? (
          <ul className="flex flex-wrap gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/25 p-3">
            {revertPlayoffsCascade.map((slot) => (
              <li
                key={slot}
                className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-xs text-amber-200"
              >
                {slot}
              </li>
            ))}
          </ul>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
