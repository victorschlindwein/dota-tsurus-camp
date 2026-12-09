"use client";

import { Bot, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatSaoPaulo } from "@/lib/datetime";
import type { BotAccountStatusDTO, MatchDTO } from "@/types/realtime";

const STATE_LABEL: Record<BotAccountStatusDTO["state"], string> = {
  OFFLINE: "desligado",
  CONNECTING: "conectando",
  IDLE: "livre",
  BUSY: "ocupado",
  GC_UNAVAILABLE: "Dota 2 fora do ar",
};

function describeCurrentGame(
  gameId: string | null,
  matches: ReadonlyArray<MatchDTO>,
): string | null {
  if (!gameId) return null;
  for (const m of matches) {
    const game = (m.games ?? []).find((g) => g.id === gameId);
    if (game) {
      const label = m.bracketSlot ?? `R${m.roundNumber} M${m.matchOrder}`;
      return `Jogo ${game.gameNumber} de ${label}`;
    }
  }
  return "um jogo de outro campeonato";
}

/** Indicador do bot no topo da aba Partidas & Playoffs (Spec 09 §10.1). */
export function BotStatusIndicator({
  accounts,
  error,
  matches,
  onRefresh,
}: {
  accounts: BotAccountStatusDTO[] | null;
  error: string | null;
  matches: ReadonlyArray<MatchDTO>;
  onRefresh: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-[#0e1522] px-4 py-2.5 text-xs text-slate-300">
      <span className="flex items-center gap-1.5 font-semibold text-slate-200">
        <Bot className="h-4 w-4 text-sky-400" aria-hidden="true" />
        Bot de sala
      </span>
      {accounts === null && !error ? (
        <span className="text-slate-500">consultando...</span>
      ) : null}
      {error ? <span className="text-rose-300">{error}</span> : null}
      {accounts !== null && accounts.length === 0 ? (
        <Badge variant="muted">Nenhuma conta do bot cadastrada</Badge>
      ) : null}
      {(accounts ?? []).map((a) => {
        const current = describeCurrentGame(a.currentGameId, matches);
        return (
          <span key={a.id} className="flex flex-wrap items-center gap-1.5">
            <Badge variant={a.online ? "live" : "dire"}>
              {a.online ? "Online" : "Offline"}
            </Badge>
            <span className="text-slate-200">{a.personaName ?? a.id}</span>
            {a.online ? (
              <span className="text-slate-400">
                — {STATE_LABEL[a.state]}
                {current ? ` com ${current}` : ""}
              </span>
            ) : null}
            {a.lastHeartbeatAt !== null ? (
              <span className="text-[11px] text-slate-500">
                (último sinal{" "}
                {formatSaoPaulo(a.lastHeartbeatAt, "short-seconds")})
              </span>
            ) : null}
          </span>
        );
      })}
      <Button
        size="sm"
        variant="ghost"
        className="ml-auto"
        onClick={onRefresh}
        aria-label="Atualizar estado do bot"
      >
        <RefreshCw className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
