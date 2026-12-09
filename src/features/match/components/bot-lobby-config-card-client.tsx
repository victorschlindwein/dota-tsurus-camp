"use client";

import { useId, useState, useTransition } from "react";
import { AlertCircle, Bot, CheckCircle2, Save } from "lucide-react";
import { updateBotLobbyConfigAction } from "@/features/match/match-actions";
import { Button } from "@/components/ui/button";
import type { BotLobbyConfig } from "@/types/domain";
import { friendlyActionError } from "./match-game-display";

/** Regiões de servidor do Dota oferecidas (id do enum `ServerRegion`). */
const SERVER_REGIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 10, label: "Brasil" },
  { value: 14, label: "Chile" },
  { value: 15, label: "Peru" },
  { value: 2, label: "EUA (Leste)" },
];
const DEFAULT_SERVER_REGION = 10;

type FullConfig = Required<Omit<BotLobbyConfig, "serverRegion">> & {
  serverRegion?: number;
};

const fieldClass =
  "h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white";

/**
 * Card "Sala automática" (Spec 09 §10.1 / F3): padrões da sala do bot para o
 * campeonato inteiro (`BotLobbyConfig`).
 */
export function BotLobbyConfigCardClient({
  tournamentId,
  initialConfig,
  onSaved,
}: {
  tournamentId: string;
  initialConfig: FullConfig;
  onSaved?: (config: FullConfig) => void;
}) {
  const id = useId();
  const [config, setConfig] = useState<FullConfig>(initialConfig);
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const patch = <K extends keyof FullConfig>(key: K, value: FullConfig[K]) => {
    setFeedback(null);
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const warningInvalid =
    config.noShowWarningMinutes >= config.noShowWalkoverMinutes;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    if (warningInvalid) {
      setFeedback({
        type: "error",
        text: "O aviso no chat precisa vir antes do prazo do W.O.",
      });
      return;
    }
    startTransition(async () => {
      const saved: FullConfig = {
        ...config,
        serverRegion: config.serverRegion ?? DEFAULT_SERVER_REGION,
      };
      const res = await updateBotLobbyConfigAction({
        tournamentId,
        config: saved,
      });
      if (res.ok) onSaved?.(saved);
      setFeedback(
        res.ok
          ? { type: "ok", text: "Configurações da sala automática salvas." }
          : { type: "error", text: friendlyActionError(res) },
      );
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4"
    >
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-base font-bold text-white">
          <Bot className="h-4 w-4 text-sky-400" aria-hidden="true" />
          Sala automática
        </h2>
        <p className="text-xs text-slate-400">
          Como o bot monta a sala no Dota 2 para as partidas com &quot;Usar bot
          de sala&quot; ligado. Vale para todas as partidas deste campeonato.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1">
          <label className="text-xs text-slate-300" htmlFor={`${id}-lead`}>
            Criar a sala quantos minutos antes
          </label>
          <input
            id={`${id}-lead`}
            type="number"
            min={0}
            max={60}
            required
            value={config.leadMinutes}
            onChange={(e) => patch("leadMinutes", Number(e.target.value))}
            className={`${fieldClass} font-mono tabular-nums`}
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-slate-300" htmlFor={`${id}-wo`}>
            Tolerância para W.O. (minutos)
          </label>
          <input
            id={`${id}-wo`}
            type="number"
            min={5}
            max={60}
            required
            value={config.noShowWalkoverMinutes}
            onChange={(e) =>
              patch("noShowWalkoverMinutes", Number(e.target.value))
            }
            className={`${fieldClass} font-mono tabular-nums`}
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-slate-300" htmlFor={`${id}-warn`}>
            Aviso no chat antes do W.O. (min, 0 = sem aviso)
          </label>
          <input
            id={`${id}-warn`}
            type="number"
            min={0}
            max={59}
            required
            value={config.noShowWarningMinutes}
            aria-invalid={warningInvalid || undefined}
            onChange={(e) =>
              patch("noShowWarningMinutes", Number(e.target.value))
            }
            className={`${fieldClass} font-mono tabular-nums aria-invalid:border-rose-500`}
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-slate-300" htmlFor={`${id}-region`}>
            Região do servidor
          </label>
          <select
            id={`${id}-region`}
            value={config.serverRegion ?? DEFAULT_SERVER_REGION}
            onChange={(e) => patch("serverRegion", Number(e.target.value))}
            className={fieldClass}
          >
            {SERVER_REGIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
            {config.serverRegion !== undefined &&
            !SERVER_REGIONS.some((r) => r.value === config.serverRegion) ? (
              <option value={config.serverRegion}>
                Outra ({config.serverRegion})
              </option>
            ) : null}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-slate-300" htmlFor={`${id}-pause`}>
            Pausas
          </label>
          <select
            id={`${id}-pause`}
            value={config.pauseSetting}
            onChange={(e) =>
              patch(
                "pauseSetting",
                e.target.value as FullConfig["pauseSetting"],
              )
            }
            className={fieldClass}
          >
            <option value="UNLIMITED">Ilimitadas</option>
            <option value="LIMITED">Limitadas</option>
            <option value="DISABLED">Desativadas</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-slate-300" htmlFor={`${id}-tv`}>
            Atraso da transmissão (DotaTV)
          </label>
          <select
            id={`${id}-tv`}
            value={config.dotaTvDelay}
            onChange={(e) =>
              patch(
                "dotaTvDelay",
                Number(e.target.value) as FullConfig["dotaTvDelay"],
              )
            }
            className={fieldClass}
          >
            <option value={10}>10 segundos</option>
            <option value={120}>2 minutos</option>
            <option value={300}>5 minutos</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-slate-300" htmlFor={`${id}-vis`}>
            Quem vê a sala na lista do Dota
          </label>
          <select
            id={`${id}-vis`}
            value={config.visibility}
            onChange={(e) =>
              patch("visibility", e.target.value as FullConfig["visibility"])
            }
            className={fieldClass}
          >
            <option value="UNLISTED">Ninguém (só com convite ou senha)</option>
            <option value="FRIENDS">Amigos do bot</option>
            <option value="PUBLIC">Todos</option>
          </select>
        </div>

        <label className="flex items-center gap-2 self-end text-sm text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={config.allowSpectating}
            onChange={(e) => patch("allowSpectating", e.target.checked)}
            className="h-4 w-4 accent-amber-500"
          />
          Permitir espectadores
        </label>

        <label className="flex items-center gap-2 self-end text-sm text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={config.usePassword}
            onChange={(e) => patch("usePassword", e.target.checked)}
            className="h-4 w-4 accent-amber-500"
          />
          Sala com senha (capitães veem no portal)
        </label>
      </div>

      {feedback ? (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "error"
              ? "flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
              : "flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200"
          }
        >
          {feedback.type === "error" ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          {feedback.text}
        </p>
      ) : null}

      <Button type="submit" variant="gold" loading={isPending}>
        <Save className="h-4 w-4" />
        Salvar sala automática
      </Button>
    </form>
  );
}
