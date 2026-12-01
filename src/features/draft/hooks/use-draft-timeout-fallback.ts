"use client";

import { useEffect, useRef } from "react";
import type { DraftSessionDTO } from "@/types/realtime";
import type { StreamConnectionStatus } from "./use-tournament-stream";

export interface UseDraftTimeoutFallbackParams {
  slug: string;
  draftSession: DraftSessionDTO | null;
  clockOffsetMs: number;
  connectionStatus: StreamConnectionStatus;
  onReconciled?: () => void;
}

interface ReconcileResponse {
  reconciled: boolean;
  reason?: string;
  activeTurnEndsAt?: number | null;
}

const TURN_GRACE_MS = 1000;
const MIN_RETRY_DELAY_MS = 500;
const RETRY_BUFFER_MS = 500;

export function useDraftTimeoutFallback({
  slug,
  draftSession,
  clockOffsetMs,
  connectionStatus,
  onReconciled,
}: UseDraftTimeoutFallbackParams): void {
  const connectionStatusRef = useRef<StreamConnectionStatus>(connectionStatus);
  const onReconciledRef = useRef<(() => void) | undefined>(onReconciled);
  const clockOffsetMsRef = useRef<number>(clockOffsetMs);
  const dispatchedTurnKeyRef = useRef<string | null>(null);

  useEffect(() => {
    connectionStatusRef.current = connectionStatus;
  }, [connectionStatus]);

  useEffect(() => {
    onReconciledRef.current = onReconciled;
  }, [onReconciled]);

  useEffect(() => {
    clockOffsetMsRef.current = clockOffsetMs;
  }, [clockOffsetMs]);

  const state = draftSession?.state ?? null;
  const currentPickIndex = draftSession?.currentPickIndex ?? null;
  const turnEndsAt = draftSession?.turnEndsAt ?? null;

  useEffect(() => {
    if (
      state !== "ACTIVE" ||
      currentPickIndex === null ||
      turnEndsAt === null
    ) {
      return;
    }

    const turnKey = `${currentPickIndex}:${turnEndsAt}`;
    if (dispatchedTurnKeyRef.current === turnKey) {
      return;
    }

    let disposed = false;
    let initialTimerId: ReturnType<typeof setTimeout> | null = null;
    let retryTimerId: ReturnType<typeof setTimeout> | null = null;
    const abortController = new AbortController();

    const runReconcile = async (isRetry: boolean): Promise<void> => {
      if (disposed || abortController.signal.aborted) {
        return;
      }

      if (!isRetry) {
        if (dispatchedTurnKeyRef.current === turnKey) {
          return;
        }
        dispatchedTurnKeyRef.current = turnKey;
      }

      try {
        const res = await fetch(
          `/api/tournaments/${encodeURIComponent(slug)}/draft/reconcile`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              expectedPickIndex: currentPickIndex,
            }),
            signal: abortController.signal,
          },
        );

        if (disposed || abortController.signal.aborted || !res.ok) {
          return;
        }

        const data = (await res.json()) as Partial<ReconcileResponse> | null;
        if (
          disposed ||
          abortController.signal.aborted ||
          !data ||
          typeof data !== "object"
        ) {
          return;
        }

        if (
          data.reconciled === false &&
          data.reason === "NOT_EXPIRED" &&
          typeof data.activeTurnEndsAt === "number"
        ) {
          if (!isRetry) {
            const retryDelayMs = Math.max(
              MIN_RETRY_DELAY_MS,
              data.activeTurnEndsAt -
                (Date.now() + clockOffsetMsRef.current) +
                RETRY_BUFFER_MS,
            );
            retryTimerId = setTimeout(() => {
              void runReconcile(true);
            }, retryDelayMs);
          }
          return;
        }

        if (
          data.reconciled === true &&
          connectionStatusRef.current !== "open"
        ) {
          onReconciledRef.current?.();
        }
      } catch {
        // Falhas de rede ou AbortError durante cleanup são ignoradas silenciosamente
      }
    };

    const initialDelayMs = Math.max(
      0,
      turnEndsAt + TURN_GRACE_MS - (Date.now() + clockOffsetMsRef.current),
    );

    initialTimerId = setTimeout(() => {
      void runReconcile(false);
    }, initialDelayMs);

    return () => {
      disposed = true;
      if (initialTimerId !== null) {
        clearTimeout(initialTimerId);
      }
      if (retryTimerId !== null) {
        clearTimeout(retryTimerId);
      }
      abortController.abort();
    };
  }, [slug, state, currentPickIndex, turnEndsAt]);
}
