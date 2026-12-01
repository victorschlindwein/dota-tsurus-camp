"use client";

import { useEffect, useState } from "react";
import type { DraftSessionDTO } from "@/types/realtime";

export interface UseServerCountdownResult {
  remainingMs: number;
  remainingSeconds: number;
  isUrgent: boolean;
  isExpired: boolean;
}

export function useServerCountdown(
  draftSession: DraftSessionDTO | null,
  clockOffsetMs: number,
): UseServerCountdownResult {
  const [sample, setSample] = useState<{
    turnEndsAt: number;
    nowMs: number;
  } | null>(null);

  const state = draftSession?.state ?? null;
  const turnStartedAt = draftSession?.turnStartedAt ?? null;
  const turnEndsAt = draftSession?.turnEndsAt ?? null;
  const pausedRemainingMs = draftSession?.pausedRemainingMs ?? null;

  useEffect(() => {
    if (state !== "ACTIVE" || turnEndsAt === null) {
      return;
    }

    const tick = () => {
      setSample({ turnEndsAt, nowMs: Date.now() });
    };

    const immediate = setTimeout(tick, 0);
    const timer = setInterval(tick, 125);

    return () => {
      clearTimeout(immediate);
      clearInterval(timer);
    };
  }, [state, turnEndsAt]);

  if (!draftSession) {
    return {
      remainingMs: 0,
      remainingSeconds: 0,
      isUrgent: false,
      isExpired: false,
    };
  }

  if (state === "PAUSED") {
    const ms = Math.max(0, pausedRemainingMs ?? 0);
    return {
      remainingMs: ms,
      remainingSeconds: Math.ceil(ms / 1000),
      isUrgent: false,
      isExpired: false,
    };
  }

  if (state === "ACTIVE" && turnEndsAt !== null) {
    const activeNowMs =
      sample && sample.turnEndsAt === turnEndsAt ? sample.nowMs : null;
    const serverNow =
      activeNowMs !== null
        ? activeNowMs + clockOffsetMs
        : (turnStartedAt ?? turnEndsAt);
    const ms = Math.max(0, turnEndsAt - serverNow);
    const seconds = Math.ceil(ms / 1000);
    return {
      remainingMs: ms,
      remainingSeconds: seconds,
      isUrgent: seconds <= 10 && ms > 0,
      isExpired: ms === 0,
    };
  }

  return {
    remainingMs: 0,
    remainingSeconds: 0,
    isUrgent: false,
    isExpired: false,
  };
}
