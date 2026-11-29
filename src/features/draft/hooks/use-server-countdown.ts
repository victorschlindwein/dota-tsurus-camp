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
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const state = draftSession?.state ?? null;
  const turnEndsAt = draftSession?.turnEndsAt ?? null;
  const pausedRemainingMs = draftSession?.pausedRemainingMs ?? null;

  useEffect(() => {
    if (state !== "ACTIVE" || turnEndsAt === null) {
      return;
    }

    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 125);

    return () => {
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
    const serverNow = nowMs + clockOffsetMs;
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
