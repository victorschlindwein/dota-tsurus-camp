"use client";

import Link from "next/link";
import { useCallback, useId, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Eraser,
  Lock,
  LogIn,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trophy,
  UserCheck,
  Wand2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  PlayerRolesBadges,
  formatPlayerSkillMeta,
} from "@/features/draft/components/role-badge";
import {
  TOTAL_DRAFT_ROUNDS,
  buildPickOrderTeamIds,
} from "@/features/draft/draft-engine";
import { useTournamentStream } from "@/features/draft/hooks/use-tournament-stream";
import {
  canSaveMockDraft,
  type MockDraftPickInput,
  type MockDraftRankingResponseDTO,
  type MockDraftSimulationDTO,
  type MockDraftStateDTO,
} from "@/features/mock-draft/mock-draft-utils";
import { cn } from "@/lib/utils";
import type { PlayerDTO, PlayerRole, TeamDTO } from "@/types/domain";
import type { DraftPickDTO, TournamentSnapshotDTO } from "@/types/realtime";
import { MockDraftLeaderboard } from "./mock-draft-leaderboard";

type ViewMode = "ALL" | "SIMULATOR" | "RANKING";

const ROLE_FILTERS: Array<{ value: "ALL" | PlayerRole; label: string }> = [
  { value: "ALL", label: "Todas" },
  { value: "POS_1", label: "Pos 1 (HC)" },
  { value: "POS_2", label: "Pos 2 (Mid)" },
  { value: "POS_3", label: "Pos 3 (Off)" },
  { value: "POS_4", label: "Pos 4 (Sup)" },
  { value: "POS_5", label: "Pos 5 (Hard)" },
];

interface SnakeSlotInfo {
  pickOrder: number;
  pickIndex: number;
  roundNumber: number;
  rosterSlot: number;
  teamId: string;
}

function buildSlotPicksMap(
  simulation: MockDraftSimulationDTO | null,
): Record<number, string> {
  const map: Record<number, string> = {};
  if (!simulation) return map;
  for (const pick of simulation.picks) {
    map[pick.pickOrder] = pick.playerId;
  }
  return map;
}

function findNextEmptyPickOrder(
  picksMap: Record<number, string>,
  totalSlots: number,
  afterPickOrder: number,
): number | null {
  if (totalSlots <= 0) return null;
  for (let order = afterPickOrder + 1; order <= totalSlots; order += 1) {
    if (!picksMap[order]) return order;
  }
  for (let order = 1; order < afterPickOrder; order += 1) {
    if (!picksMap[order]) return order;
  }
  return null;
}

export function MockDraftBoardClient({
  initialSnapshot,
  allPlayers,
  initialMockState,
  initialRanking,
  isAuthenticated,
  currentUserId = null,
}: {
  initialSnapshot: TournamentSnapshotDTO;
  allPlayers: PlayerDTO[];
  initialMockState: MockDraftStateDTO;
  initialRanking: MockDraftRankingResponseDTO;
  isAuthenticated: boolean;
  currentUserId?: string | null;
}) {
  const slug = initialSnapshot.tournament.slug;
  const searchInputId = useId();
  const effectiveCurrentUserId =
    currentUserId ?? initialMockState.userSimulation?.userId ?? null;

  const [mockState, setMockState] =
    useState<MockDraftStateDTO>(initialMockState);
  const [rankingState, setRankingState] =
    useState<MockDraftRankingResponseDTO>(initialRanking);

  const [slotPicks, setSlotPicks] = useState<Record<number, string>>(() =>
    buildSlotPicksMap(initialMockState.userSimulation),
  );

  const [selectedPickOrder, setSelectedPickOrder] = useState<number | null>(
    () => {
      const initialMap = buildSlotPicksMap(initialMockState.userSimulation);
      const totalSlots = initialSnapshot.teams.length * TOTAL_DRAFT_ROUNDS;
      if (totalSlots <= 0) return null;
      return findNextEmptyPickOrder(initialMap, totalSlots, 0) ?? 1;
    },
  );

  const [viewMode, setViewMode] = useState<ViewMode>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | PlayerRole>("ALL");
  const [isSaving, setIsSaving] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const refreshMockDraftData = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [stateRes, rankingRes] = await Promise.all([
        fetch(`/api/tournaments/${encodeURIComponent(slug)}/mock-draft`, {
          cache: "no-store",
        }),
        fetch(
          `/api/tournaments/${encodeURIComponent(slug)}/mock-draft/ranking`,
          { cache: "no-store" },
        ),
      ]);

      if (stateRes.ok) {
        const statePayload = (await stateRes.json()) as {
          ok: boolean;
        } & Partial<MockDraftStateDTO>;
        if (
          statePayload.ok &&
          typeof statePayload.canSave === "boolean" &&
          typeof statePayload.totalSimulations === "number"
        ) {
          const nextState: MockDraftStateDTO = {
            canSave: statePayload.canSave,
            lockReason: statePayload.lockReason ?? null,
            draftState: statePayload.draftState ?? null,
            userSimulation: statePayload.userSimulation ?? null,
            totalSimulations: statePayload.totalSimulations,
          };
          setMockState(nextState);
          if (!nextState.canSave && nextState.userSimulation) {
            setSlotPicks(buildSlotPicksMap(nextState.userSimulation));
          }
        }
      }

      if (rankingRes.ok) {
        const rankingPayload = (await rankingRes.json()) as {
          ok: boolean;
        } & Partial<MockDraftRankingResponseDTO>;
        if (rankingPayload.ok && Array.isArray(rankingPayload.ranking)) {
          setRankingState({
            totalOfficialPicks: rankingPayload.totalOfficialPicks ?? 0,
            totalExpectedPicks: rankingPayload.totalExpectedPicks ?? 0,
            ranking: rankingPayload.ranking,
          });
        }
      }
    } catch {
      // Ignora falhas transitórias de rede
    } finally {
      setIsRefreshing(false);
    }
  }, [slug]);

  const { snapshot, connectionStatus, resync } = useTournamentStream(
    slug,
    initialSnapshot,
    { onDraftUpdated: refreshMockDraftData },
  );

  const handleManualRefresh = useCallback(() => {
    resync();
    void refreshMockDraftData();
  }, [resync, refreshMockDraftData]);

  const liveEligibility = canSaveMockDraft(
    snapshot.tournament.status,
    snapshot.draftSession?.state ?? null,
  );
  const canSave = mockState.canSave && liveEligibility.ok;
  const lockReason = !liveEligibility.ok
    ? liveEligibility.error
    : mockState.lockReason;

  const orderedTeams = useMemo<TeamDTO[]>(() => {
    return [...snapshot.teams].sort((a, b) => {
      const ao = a.draftOrder ?? 999;
      const bo = b.draftOrder ?? 999;
      if (ao !== bo) return ao - bo;
      return a.name.localeCompare(b.name, "pt-BR");
    });
  }, [snapshot.teams]);

  const teamById = useMemo(
    () => new Map(orderedTeams.map((t) => [t.id, t])),
    [orderedTeams],
  );

  const snakeSchedule = useMemo(() => {
    try {
      const pickOrderTeamIds = buildPickOrderTeamIds(orderedTeams);
      const totalTeams = orderedTeams.length;
      const slots: SnakeSlotInfo[] = pickOrderTeamIds.map((teamId, idx) => {
        const roundNumber = Math.floor(idx / totalTeams) + 1;
        return {
          pickOrder: idx + 1,
          pickIndex: idx,
          roundNumber,
          rosterSlot: roundNumber + 1,
          teamId,
        };
      });

      const byTeamAndRound = new Map<string, SnakeSlotInfo>();
      const byPickOrder = new Map<number, SnakeSlotInfo>();
      for (const slot of slots) {
        byTeamAndRound.set(`${slot.teamId}:${slot.roundNumber}`, slot);
        byPickOrder.set(slot.pickOrder, slot);
      }

      return {
        ready: true as const,
        slots,
        totalSlots: slots.length,
        byTeamAndRound,
        byPickOrder,
      };
    } catch {
      return {
        ready: false as const,
        slots: [] as SnakeSlotInfo[],
        totalSlots: 0,
        byTeamAndRound: new Map<string, SnakeSlotInfo>(),
        byPickOrder: new Map<number, SnakeSlotInfo>(),
      };
    }
  }, [orderedTeams]);

  const playerById = useMemo(() => {
    const map = new Map<string, PlayerDTO>();
    for (const p of allPlayers) {
      map.set(p.id, p);
    }
    for (const p of snapshot.availablePool) {
      map.set(p.id, p);
    }
    for (const team of snapshot.teams) {
      for (const p of team.roster) {
        map.set(p.id, p);
      }
    }
    return map;
  }, [allPlayers, snapshot.availablePool, snapshot.teams]);

  const eligiblePool = useMemo(() => {
    const list: PlayerDTO[] = [];
    for (const player of playerById.values()) {
      if (player.isCaptain) continue;
      if (
        canSave &&
        (player.status !== "AVAILABLE" || player.teamId !== null)
      ) {
        continue;
      }
      list.push(player);
    }
    list.sort((a, b) => {
      const mmrDiff = (b.mmr ?? -1) - (a.mmr ?? -1);
      if (mmrDiff !== 0) return mmrDiff;
      return a.nickname.localeCompare(b.nickname, "pt-BR");
    });
    return list;
  }, [playerById, canSave]);

  const allocatedSlotByPlayerId = useMemo(() => {
    const map = new Map<string, number>();
    for (const [pickOrderStr, playerId] of Object.entries(slotPicks)) {
      const pickOrder = Number(pickOrderStr);
      if (playerId && Number.isInteger(pickOrder)) {
        map.set(playerId, pickOrder);
      }
    }
    return map;
  }, [slotPicks]);

  const filteredPool = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase();
    return eligiblePool.filter((player) => {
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
  }, [eligiblePool, roleFilter, searchQuery]);

  const officialComparison = useMemo(() => {
    const teamPlayerPairs = new Set<string>();
    const exactSlotKeys = new Set<string>();
    const bySlot = new Map<number, DraftPickDTO>();
    const byPlayerId = new Map<string, DraftPickDTO>();

    for (const pick of snapshot.picks) {
      teamPlayerPairs.add(`${pick.teamId}\0${pick.playerId}`);
      exactSlotKeys.add(
        `${pick.pickIndex + 1}\0${pick.teamId}\0${pick.playerId}`,
      );
      bySlot.set(pick.pickIndex + 1, pick);
      byPlayerId.set(pick.playerId, pick);
    }

    return {
      teamPlayerPairs,
      exactSlotKeys,
      bySlot,
      byPlayerId,
    };
  }, [snapshot.picks]);

  const filledCount = useMemo(() => {
    if (!snakeSchedule.ready) return 0;
    let count = 0;
    for (const slot of snakeSchedule.slots) {
      if (slotPicks[slot.pickOrder]) {
        count += 1;
      }
    }
    return count;
  }, [snakeSchedule, slotPicks]);

  const userHitSummary = useMemo(() => {
    if (!snakeSchedule.ready || officialComparison.bySlot.size === 0) {
      return { exactTeamMatches: 0, exactSlotMatches: 0 };
    }
    let exactTeamMatches = 0;
    let exactSlotMatches = 0;
    for (const slot of snakeSchedule.slots) {
      const playerId = slotPicks[slot.pickOrder];
      if (!playerId) continue;
      if (
        officialComparison.teamPlayerPairs.has(`${slot.teamId}\0${playerId}`)
      ) {
        exactTeamMatches += 1;
      }
      if (
        officialComparison.exactSlotKeys.has(
          `${slot.pickOrder}\0${slot.teamId}\0${playerId}`,
        )
      ) {
        exactSlotMatches += 1;
      }
    }
    return { exactTeamMatches, exactSlotMatches };
  }, [snakeSchedule, slotPicks, officialComparison]);

  const activeSlotInfo =
    selectedPickOrder !== null
      ? (snakeSchedule.byPickOrder.get(selectedPickOrder) ?? null)
      : null;
  const activeSlotTeam = activeSlotInfo
    ? (teamById.get(activeSlotInfo.teamId) ?? null)
    : null;

  const isSimulationComplete =
    snakeSchedule.ready &&
    snakeSchedule.totalSlots > 0 &&
    filledCount === snakeSchedule.totalSlots;

  const handleSelectSlot = useCallback(
    (pickOrder: number) => {
      if (!canSave || !snakeSchedule.ready) return;
      setSelectedPickOrder(pickOrder);
    },
    [canSave, snakeSchedule.ready],
  );

  const handleSelectPlayer = useCallback(
    (playerId: string) => {
      if (!canSave || !snakeSchedule.ready) return;
      if (allocatedSlotByPlayerId.has(playerId)) return;

      const targetPickOrder =
        selectedPickOrder !== null &&
        snakeSchedule.byPickOrder.has(selectedPickOrder)
          ? selectedPickOrder
          : findNextEmptyPickOrder(slotPicks, snakeSchedule.totalSlots, 0);

      if (targetPickOrder === null) return;

      const nextPicks: Record<number, string> = {
        ...slotPicks,
        [targetPickOrder]: playerId,
      };
      setSlotPicks(nextPicks);
      setSelectedPickOrder(
        findNextEmptyPickOrder(
          nextPicks,
          snakeSchedule.totalSlots,
          targetPickOrder,
        ),
      );
      setSaveError(null);
      setSaveSuccess(null);
    },
    [
      canSave,
      snakeSchedule,
      allocatedSlotByPlayerId,
      selectedPickOrder,
      slotPicks,
    ],
  );

  const handleRemoveSlot = useCallback(
    (pickOrder: number) => {
      if (!canSave || !snakeSchedule.ready) return;
      setSlotPicks((prev) => {
        if (!prev[pickOrder]) return prev;
        const next = { ...prev };
        delete next[pickOrder];
        return next;
      });
      setSelectedPickOrder(pickOrder);
      setSaveError(null);
      setSaveSuccess(null);
    },
    [canSave, snakeSchedule.ready],
  );

  const handleFillRemainingByMmr = useCallback(() => {
    if (!canSave || !snakeSchedule.ready) return;

    const usedPlayerIds = new Set<string>();
    for (const slot of snakeSchedule.slots) {
      const assigned = slotPicks[slot.pickOrder];
      if (assigned) {
        usedPlayerIds.add(assigned);
      }
    }

    const availableByMmr = eligiblePool.filter(
      (player) => !usedPlayerIds.has(player.id),
    );

    const nextPicks: Record<number, string> = { ...slotPicks };
    let poolIndex = 0;
    for (const slot of snakeSchedule.slots) {
      if (!nextPicks[slot.pickOrder] && poolIndex < availableByMmr.length) {
        const nextPlayer = availableByMmr[poolIndex];
        if (nextPlayer) {
          nextPicks[slot.pickOrder] = nextPlayer.id;
          poolIndex += 1;
        }
      }
    }

    setSlotPicks(nextPicks);
    setSelectedPickOrder(
      findNextEmptyPickOrder(nextPicks, snakeSchedule.totalSlots, 0),
    );
    setSaveError(null);
    setSaveSuccess(null);
  }, [canSave, snakeSchedule, slotPicks, eligiblePool]);

  const handleClearAll = useCallback(() => {
    if (!canSave || !snakeSchedule.ready) return;
    setSlotPicks({});
    setSelectedPickOrder(snakeSchedule.totalSlots > 0 ? 1 : null);
    setSaveError(null);
    setSaveSuccess(null);
  }, [canSave, snakeSchedule.ready, snakeSchedule.totalSlots]);

  const handleSaveSimulation = useCallback(async () => {
    if (
      !isAuthenticated ||
      !canSave ||
      !snakeSchedule.ready ||
      !isSimulationComplete ||
      isSaving
    ) {
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    const picksPayload: MockDraftPickInput[] = [];
    for (const slot of snakeSchedule.slots) {
      const playerId = slotPicks[slot.pickOrder];
      if (!playerId) {
        setIsSaving(false);
        setSaveError(
          `Preencha todos os ${snakeSchedule.totalSlots} slots antes de salvar.`,
        );
        return;
      }
      picksPayload.push({
        pickOrder: slot.pickOrder,
        teamId: slot.teamId,
        playerId,
      });
    }

    try {
      const response = await fetch(
        `/api/tournaments/${encodeURIComponent(slug)}/mock-draft`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ picks: picksPayload }),
        },
      );

      const payload = (await response.json()) as {
        ok: boolean;
        error?: string;
        simulation?: MockDraftSimulationDTO;
      };

      if (!response.ok || !payload.ok || !payload.simulation) {
        setSaveError(
          payload.error ?? "Não foi possível salvar a sua simulação.",
        );
        if (response.status === 409) {
          void refreshMockDraftData();
        }
        return;
      }

      setMockState((prev) => ({
        ...prev,
        userSimulation: payload.simulation ?? prev.userSimulation,
      }));
      setSaveSuccess(
        "Simulação salva com sucesso! Sua pontuação já está vinculada ao ranking.",
      );
      void refreshMockDraftData();
    } catch {
      setSaveError("Falha de conexão ao salvar simulação. Tente novamente.");
    } finally {
      setIsSaving(false);
    }
  }, [
    isAuthenticated,
    canSave,
    snakeSchedule,
    isSimulationComplete,
    isSaving,
    slotPicks,
    slug,
    refreshMockDraftData,
  ]);

  const showSimulator = viewMode === "ALL" || viewMode === "SIMULATOR";
  const showRanking = viewMode === "ALL" || viewMode === "RANKING";

  return (
    <div className="space-y-6">
      {/* Barra de status SSE, alternância de visão e resumo */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {connectionStatus === "open" ? (
              <Badge variant="live">
                <Wifi className="h-3 w-3" aria-hidden="true" />
                Tempo Real (SSE)
              </Badge>
            ) : connectionStatus === "connecting" ? (
              <Badge variant="sky">Conectando SSE...</Badge>
            ) : (
              <Badge variant="dire">
                <WifiOff className="h-3 w-3" aria-hidden="true" />
                Reconectando...
              </Badge>
            )}

            <Badge variant={canSave ? "radiant" : "muted"}>
              {canSave ? (
                <>
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Simulador Aberto
                </>
              ) : (
                <>
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  Simulador Encerrado
                </>
              )}
            </Badge>

            {mockState.userSimulation ? (
              <Badge variant="gold">
                <UserCheck className="h-3 w-3" aria-hidden="true" />
                Simulação Salva
              </Badge>
            ) : null}

            <span className="text-xs text-slate-400 tabular-nums">
              {mockState.totalSimulations}{" "}
              {mockState.totalSimulations === 1
                ? "simulação registrada"
                : "simulações registradas"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Alternar visualização do Mock Draft"
              className="flex flex-wrap items-center gap-1"
            >
              {(
                [
                  { id: "ALL", label: "Tudo" },
                  { id: "SIMULATOR", label: "Simulador" },
                  {
                    id: "RANKING",
                    label: `Ranking (${rankingState.ranking.length})`,
                  },
                ] as const
              ).map((option) => {
                const active = viewMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setViewMode(option.id)}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400",
                      active
                        ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                        : "border-slate-800 bg-[#090e18] text-slate-300 hover:bg-slate-800/70 hover:text-white",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={handleManualRefresh}
              loading={isRefreshing}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Atualizar
            </Button>
          </div>
        </div>

        {/* Banner de trava pré-draft */}
        {!canSave ? (
          <div
            role="status"
            className="flex flex-col gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-100 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <Lock
                className="h-4 w-4 mt-0.5 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <p className="font-semibold text-amber-200">
                  {lockReason ??
                    "O simulador foi encerrado porque o draft oficial já iniciou ou foi concluído."}
                </p>
                {mockState.userSimulation ? (
                  <p className="text-xs text-amber-200/80 tabular-nums">
                    {snapshot.picks.length > 0
                      ? `Sua simulação salva acertou ${userHitSummary.exactTeamMatches} de ${snapshot.picks.length} picks oficiais por time (${userHitSummary.exactSlotMatches} no slot exato). Os acertos estão destacados em verde abaixo.`
                      : "Sua simulação salva está em modo somente leitura aguardando os picks oficiais."}
                  </p>
                ) : (
                  <p className="text-xs text-amber-200/80">
                    Você não registrou uma simulação antes do início do draft.
                    Acompanhe abaixo o ranking dos participantes.
                  </p>
                )}
              </div>
            </div>
            <Link
              href={`/t/${slug}/draft`}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-md border border-amber-400/50 bg-amber-500/20 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/30 transition-colors"
            >
              Ver Draft Oficial
            </Link>
          </div>
        ) : null}

        {/* Aviso se usuário não está autenticado */}
        {canSave && !isAuthenticated ? (
          <div className="flex flex-col gap-2.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 py-3 text-sm text-sky-100 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs sm:text-sm text-sky-100">
              Você pode montar sua simulação localmente à vontade. Para salvar e
              disputar o ranking oficial, entre na sua conta.
            </p>
            <Link
              href={`/login?next=${encodeURIComponent(`/t/${slug}/mock-draft`)}`}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-md border border-sky-400/50 bg-sky-500/20 px-3 text-xs font-semibold text-sky-100 hover:bg-sky-500/30 transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Entrar para Salvar
            </Link>
          </div>
        ) : null}
      </section>

      {showSimulator ? (
        <div className="space-y-6">
          {!snakeSchedule.ready ? (
            <section className="rounded-xl border border-amber-500/40 bg-[#0e1522] p-5 space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  className="h-5 w-5 shrink-0 text-amber-400 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-white">
                    Ordem oficial de Snake Draft ainda não configurada
                  </h2>
                  <p className="text-sm text-slate-300">
                    Para usar o Simulador de Draft, o administrador precisa
                    cadastrar pelo menos 4 times e definir a ordem oficial (
                    <code className="font-mono text-amber-300">
                      draftOrder 1..N
                    </code>
                    ) de todos os times no painel administrativo.
                  </p>
                </div>
              </div>
            </section>
          ) : (
            <>
              {/* Barra de ações e progresso do Simulador */}
              <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 sm:p-5 space-y-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-white flex items-center gap-2">
                        <Sparkles
                          className="h-5 w-5 text-amber-400"
                          aria-hidden="true"
                        />
                        Simulador de Snake Draft
                      </h2>
                      <Badge
                        variant={isSimulationComplete ? "radiant" : "gold"}
                        className="tabular-nums"
                      >
                        {filledCount} / {snakeSchedule.totalSlots} slots
                        preenchidos
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-400">
                      {canSave
                        ? activeSlotInfo && activeSlotTeam
                          ? `Slot ativo: Pick #${activeSlotInfo.pickOrder} (R${activeSlotInfo.roundNumber} • [${activeSlotTeam.tag}] ${activeSlotTeam.name}). Clique em um jogador abaixo para alocar.`
                          : isSimulationComplete
                            ? "Todos os slots estão preenchidos! Clique em qualquer slot para ajustar ou salve sua simulação."
                            : "Selecione um slot na grade ou na sequência abaixo para escolher o jogador."
                        : "Visualização da sua simulação comparada aos picks oficiais do torneio."}
                    </p>
                  </div>

                  {canSave ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleFillRemainingByMmr}
                        disabled={
                          isSimulationComplete ||
                          eligiblePool.length === 0 ||
                          isSaving
                        }
                      >
                        <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Preencher restantes (MMR)
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleClearAll}
                        disabled={filledCount === 0 || isSaving}
                      >
                        <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                        Limpar
                      </Button>

                      {isAuthenticated ? (
                        <Button
                          variant="gold"
                          size="sm"
                          onClick={handleSaveSimulation}
                          disabled={!isSimulationComplete || isSaving}
                          loading={isSaving}
                        >
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                          Salvar Simulação
                        </Button>
                      ) : (
                        <Link
                          href={`/login?next=${encodeURIComponent(`/t/${slug}/mock-draft`)}`}
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-400/70 bg-amber-500 px-3 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
                        >
                          <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                          Fazer login para salvar
                        </Link>
                      )}
                    </div>
                  ) : null}
                </div>

                {saveError ? (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
                  >
                    <AlertCircle
                      className="h-4 w-4 shrink-0 text-rose-400"
                      aria-hidden="true"
                    />
                    <span>{saveError}</span>
                  </div>
                ) : null}

                {saveSuccess ? (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-950/30 px-3.5 py-2.5 text-sm text-emerald-200"
                  >
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-emerald-400"
                      aria-hidden="true"
                    />
                    <span>{saveSuccess}</span>
                  </div>
                ) : null}

                {/* Sequência de Picks Snake Draft (1..4*N) */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="font-medium text-slate-300">
                      Sequência Oficial Snake Draft (1..
                      {snakeSchedule.totalSlots})
                    </span>
                    <span className="tabular-nums">
                      R1 → • R2 ← • R3 → • R4 ←
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {snakeSchedule.slots.map((slot) => {
                      const team = teamById.get(slot.teamId);
                      const playerId = slotPicks[slot.pickOrder];
                      const player = playerId
                        ? playerById.get(playerId)
                        : undefined;
                      const isActive =
                        canSave && selectedPickOrder === slot.pickOrder;
                      const isTeamHit =
                        !canSave &&
                        Boolean(playerId) &&
                        officialComparison.teamPlayerPairs.has(
                          `${slot.teamId}\0${playerId}`,
                        );
                      const isSlotHit =
                        !canSave &&
                        Boolean(playerId) &&
                        officialComparison.exactSlotKeys.has(
                          `${slot.pickOrder}\0${slot.teamId}\0${playerId}`,
                        );

                      return (
                        <button
                          key={slot.pickOrder}
                          type="button"
                          disabled={!canSave}
                          aria-pressed={isActive}
                          onClick={() => handleSelectSlot(slot.pickOrder)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-mono transition-colors tabular-nums",
                            canSave
                              ? "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                              : "cursor-default",
                            isTeamHit
                              ? "border-emerald-400/70 bg-emerald-500/20 text-emerald-200"
                              : isActive
                                ? "border-amber-400 bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/60"
                                : player
                                  ? "border-slate-700 bg-slate-800/80 text-slate-200 hover:border-slate-600"
                                  : "border-slate-800 bg-[#090e18] text-slate-400 hover:border-slate-700",
                          )}
                        >
                          <span className="font-bold">#{slot.pickOrder}</span>
                          <span className="text-amber-300">
                            {team?.tag ?? "?"}
                          </span>
                          {player ? (
                            <span className="max-w-[90px] truncate font-sans font-medium text-white">
                              {player.nickname}
                            </span>
                          ) : null}
                          {isSlotHit ? (
                            <Trophy
                              className="h-3 w-3 text-emerald-300"
                              aria-hidden="true"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Grade dos Times (1..N colunas com Capitão + 4 Rounds) */}
                <div className="overflow-x-auto pb-2">
                  <div className="flex gap-3 min-w-max">
                    {orderedTeams.map((team, idx) => {
                      const captain =
                        team.roster.find(
                          (p) => p.draftSlot === 1 || p.isCaptain,
                        ) ??
                        (team.captainPlayerId
                          ? (playerById.get(team.captainPlayerId) ?? null)
                          : null);

                      return (
                        <div
                          key={team.id}
                          className="w-[245px] shrink-0 rounded-xl border border-slate-800 bg-[#090e18] flex flex-col overflow-hidden"
                        >
                          <div className="border-b border-slate-800 bg-[#0a101b] px-3.5 py-3 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-300">
                                {team.tag}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                Ordem #{team.draftOrder ?? idx + 1}
                              </span>
                            </div>
                            <h3 className="truncate text-sm font-bold text-white">
                              {team.name}
                            </h3>
                          </div>

                          {/* Slot 1: Capitão Fixo */}
                          <div className="border-b border-slate-800/80 bg-[#0c1320] p-3">
                            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-amber-400 mb-1.5">
                              <Crown className="h-3 w-3" aria-hidden="true" />
                              Capitão (Slot 1)
                            </div>
                            {captain ? (
                              <div className="space-y-1">
                                <span className="block truncate text-sm font-semibold text-white">
                                  {captain.nickname}
                                </span>
                                <PlayerRolesBadges
                                  roles={captain.roles}
                                  compact
                                />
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

                          {/* Rounds 1..4 */}
                          <div className="divide-y divide-slate-800/70">
                            {[1, 2, 3, 4].map((roundNumber) => {
                              const slot = snakeSchedule.byTeamAndRound.get(
                                `${team.id}:${roundNumber}`,
                              );
                              if (!slot) return null;

                              const predictedPlayerId =
                                slotPicks[slot.pickOrder];
                              const predictedPlayer = predictedPlayerId
                                ? (playerById.get(predictedPlayerId) ?? null)
                                : null;

                              const isActive =
                                canSave && selectedPickOrder === slot.pickOrder;

                              const isTeamHit =
                                !canSave &&
                                Boolean(predictedPlayerId) &&
                                officialComparison.teamPlayerPairs.has(
                                  `${slot.teamId}\0${predictedPlayerId}`,
                                );

                              const isExactSlotHit =
                                !canSave &&
                                Boolean(predictedPlayerId) &&
                                officialComparison.exactSlotKeys.has(
                                  `${slot.pickOrder}\0${slot.teamId}\0${predictedPlayerId}`,
                                );

                              const officialSlotPick =
                                officialComparison.bySlot.get(slot.pickOrder);

                              const skillText = predictedPlayer
                                ? formatPlayerSkillMeta(
                                    predictedPlayer.mmr,
                                    predictedPlayer.rankLabel,
                                  )
                                : null;

                              return (
                                <div
                                  key={slot.pickOrder}
                                  className={cn(
                                    "min-h-[96px] p-3 transition-colors space-y-1.5",
                                    isTeamHit
                                      ? "bg-emerald-500/15 ring-1 ring-inset ring-emerald-400/60"
                                      : isActive
                                        ? "bg-amber-500/10 ring-2 ring-inset ring-amber-400/80"
                                        : predictedPlayer
                                          ? "bg-[#0e1522]"
                                          : "bg-[#080c15]",
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    {canSave ? (
                                      <button
                                        type="button"
                                        aria-pressed={isActive}
                                        onClick={() =>
                                          handleSelectSlot(slot.pickOrder)
                                        }
                                        className={cn(
                                          "text-left text-[11px] font-mono uppercase tracking-wider tabular-nums rounded px-1.5 py-0.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400",
                                          isActive
                                            ? "bg-amber-400/20 text-amber-200 font-bold"
                                            : "text-slate-400 hover:bg-slate-800 hover:text-white",
                                        )}
                                      >
                                        Pick #{slot.pickOrder} • R{roundNumber}
                                      </button>
                                    ) : (
                                      <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 tabular-nums">
                                        Pick #{slot.pickOrder} • R{roundNumber}
                                      </span>
                                    )}

                                    {canSave && predictedPlayer ? (
                                      <button
                                        type="button"
                                        aria-label={`Remover ${predictedPlayer.nickname} do Pick #${slot.pickOrder}`}
                                        onClick={() =>
                                          handleRemoveSlot(slot.pickOrder)
                                        }
                                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-400 hover:border-rose-500/50 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                                      >
                                        <X
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    ) : isExactSlotHit ? (
                                      <Badge
                                        variant="radiant"
                                        className="px-1.5 py-0 text-[10px]"
                                      >
                                        Slot Exato
                                      </Badge>
                                    ) : isTeamHit ? (
                                      <Badge
                                        variant="radiant"
                                        className="px-1.5 py-0 text-[10px]"
                                      >
                                        Acertou Time
                                      </Badge>
                                    ) : null}
                                  </div>

                                  {predictedPlayer ? (
                                    <div className="space-y-1">
                                      <span
                                        className={cn(
                                          "block truncate text-sm font-semibold",
                                          isTeamHit
                                            ? "text-emerald-200"
                                            : "text-slate-100",
                                        )}
                                      >
                                        {predictedPlayer.nickname}
                                      </span>
                                      <PlayerRolesBadges
                                        roles={predictedPlayer.roles}
                                        compact
                                      />
                                      <p className="text-[11px] text-slate-400 tabular-nums">
                                        {skillText ?? "Sem MMR/Rank"}
                                      </p>
                                    </div>
                                  ) : canSave ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSelectSlot(slot.pickOrder)
                                      }
                                      className="w-full rounded-md border border-dashed border-slate-700/80 py-2.5 text-center text-xs text-slate-400 hover:border-amber-400/60 hover:text-amber-300 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                                    >
                                      {isActive
                                        ? "Escolha no pool abaixo"
                                        : "Selecionar slot"}
                                    </button>
                                  ) : (
                                    <p className="text-xs italic text-slate-500 pt-1">
                                      Sem palpite salvo
                                    </p>
                                  )}

                                  {!canSave && officialSlotPick ? (
                                    <p className="text-[11px] text-slate-400 truncate border-t border-slate-800/80 pt-1">
                                      Oficial:{" "}
                                      <span className="text-slate-200 font-medium">
                                        {officialSlotPick.playerNickname}
                                      </span>
                                    </p>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Pool de Jogadores Elegíveis */}
              <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 sm:p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-0.5">
                    <h3 className="text-base font-semibold text-white">
                      Pool de Jogadores Elegíveis ({filteredPool.length} de{" "}
                      {eligiblePool.length})
                    </h3>
                    <p className="text-xs text-slate-400">
                      {canSave
                        ? "Clique em um jogador disponível para alocá-lo no slot ativo e avançar automaticamente."
                        : "Lista de jogadores não-capitães do campeonato para referência."}
                    </p>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <label htmlFor={searchInputId} className="sr-only">
                      Buscar jogador por nickname
                    </label>
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id={searchInputId}
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar nickname..."
                      className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div
                  role="group"
                  aria-label="Filtrar pool por posição"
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
                          "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400",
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
                    Nenhum jogador elegível corresponde aos filtros atuais.
                  </div>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filteredPool.map((player) => {
                      const allocatedPickOrder = allocatedSlotByPlayerId.get(
                        player.id,
                      );
                      const isAllocated = allocatedPickOrder !== undefined;
                      const allocatedSlot = isAllocated
                        ? snakeSchedule.byPickOrder.get(allocatedPickOrder)
                        : undefined;
                      const allocatedTeam = allocatedSlot
                        ? teamById.get(allocatedSlot.teamId)
                        : undefined;

                      const skillText = formatPlayerSkillMeta(
                        player.mmr,
                        player.rankLabel,
                      );

                      const isPickable =
                        canSave &&
                        !isAllocated &&
                        selectedPickOrder !== null &&
                        snakeSchedule.ready;

                      return (
                        <button
                          key={player.id}
                          type="button"
                          disabled={!isPickable}
                          onClick={() => handleSelectPlayer(player.id)}
                          className={cn(
                            "flex flex-col justify-between gap-2 rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400",
                            isAllocated
                              ? "border-emerald-500/35 bg-emerald-950/20 opacity-75 cursor-not-allowed"
                              : isPickable
                                ? "border-slate-800 bg-[#090e18] hover:border-amber-400/60 hover:bg-[#11192a] cursor-pointer"
                                : "border-slate-800 bg-[#090e18] opacity-75 cursor-default",
                          )}
                        >
                          <div className="w-full space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <span className="truncate text-sm font-semibold text-white">
                                {player.nickname}
                              </span>
                              {isAllocated ? (
                                <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 tabular-nums">
                                  #{allocatedPickOrder}{" "}
                                  {allocatedTeam?.tag ?? ""}
                                </span>
                              ) : null}
                            </div>
                            <PlayerRolesBadges roles={player.roles} compact />
                          </div>

                          <div className="flex w-full items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                            <span>{skillText ?? "MMR/Rank não informado"}</span>
                            {isPickable ? (
                              <span className="text-[11px] font-medium text-amber-300">
                                + Pick #{selectedPickOrder}
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      ) : null}

      {showRanking ? (
        <MockDraftLeaderboard
          ranking={rankingState.ranking}
          totalOfficialPicks={rankingState.totalOfficialPicks}
          totalExpectedPicks={rankingState.totalExpectedPicks}
          currentUserId={effectiveCurrentUserId}
        />
      ) : null}
    </div>
  );
}
