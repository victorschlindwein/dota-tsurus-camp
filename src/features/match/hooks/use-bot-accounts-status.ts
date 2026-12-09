"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchBotAccountsStatusAction } from "@/features/match/match-actions";
import type { BotAccountStatusDTO } from "@/types/realtime";

const REFRESH_MS = 30_000;

export interface BotAccountsStatusState {
  accounts: BotAccountStatusDTO[] | null;
  anyOnline: boolean;
  error: string | null;
  refresh: () => void;
}

/** Estado das contas do bot, atualizado a cada 30s enquanto a aba está visível. */
export function useBotAccountsStatus(enabled = true): BotAccountsStatusState {
  const [accounts, setAccounts] = useState<BotAccountStatusDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);

  const refresh = useCallback(() => setGeneration((g) => g + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetchBotAccountsStatusAction();
        if (cancelled) return;
        if (res.ok) {
          setAccounts(res.data);
          setError(null);
        } else {
          setError(res.error);
        }
      } catch {
        if (!cancelled) setError("Não foi possível consultar o bot.");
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
  }, [enabled, generation]);

  return {
    accounts,
    anyOnline: (accounts ?? []).some((a) => a.online),
    error,
    refresh,
  };
}
