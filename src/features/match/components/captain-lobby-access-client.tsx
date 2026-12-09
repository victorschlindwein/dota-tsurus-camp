"use client";

import { useEffect, useState } from "react";
import { DoorOpen, KeyRound } from "lucide-react";
import { fetchCaptainLobbyAccessAction } from "@/features/match/match-actions";
import type { CaptainLobbyAccessDTO } from "@/types/realtime";

const REFRESH_MS = 20_000;

/**
 * Nome e senha da sala para o capitão (Spec 09 D5), buscados sob demanda —
 * nunca pelo canal público ao vivo. Atualiza a cada 20s com a página visível,
 * para a senha aparecer assim que o bot cria a sala.
 */
export function CaptainLobbyAccessClient({
  games,
}: {
  games: ReadonlyArray<{ gameId: string; label: string }>;
}) {
  const [access, setAccess] = useState<CaptainLobbyAccessDTO[] | null>(null);
  const gameIdsKey = games.map((g) => g.gameId).join(",");

  useEffect(() => {
    if (!gameIdsKey) return;
    let cancelled = false;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetchCaptainLobbyAccessAction();
        if (!cancelled && res.ok) setAccess(res.data);
      } catch {
        // Falha transitória: tenta de novo no próximo ciclo.
      }
    };
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [gameIdsKey]);

  const labelById = new Map(games.map((g) => [g.gameId, g.label]));
  const mine = (access ?? []).filter((a) => labelById.has(a.gameId));

  return (
    <div className="space-y-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-100">
      {mine.length > 0 ? (
        <ul className="space-y-1" aria-live="polite">
          {mine.map((a) => (
            <li key={a.gameId} className="flex flex-wrap items-center gap-3">
              <span className="font-semibold text-white">
                {labelById.get(a.gameId)}
              </span>
              <span className="inline-flex items-center gap-1">
                <DoorOpen className="h-3 w-3" aria-hidden="true" />
                Sala:{" "}
                <span className="font-mono text-white">
                  {a.lobbyName ?? "—"}
                </span>
              </span>
              <span className="inline-flex items-center gap-1">
                <KeyRound className="h-3 w-3" aria-hidden="true" />
                Senha:{" "}
                <span className="font-mono text-amber-200">
                  {a.lobbyPassword ?? "sem senha"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-amber-200/80">
          O nome e a senha da sala aparecem aqui quando o bot criar a sala.
        </p>
      )}
      <p>
        Capitão: digite <code className="font-mono text-white">!pdg</code> no
        chat da sala quando seu time estiver pronto;{" "}
        <code className="font-mono text-white">!cancelar</code> interrompe a
        contagem.
      </p>
    </div>
  );
}
