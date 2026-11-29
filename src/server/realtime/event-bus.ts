import "server-only";
import crypto from "node:crypto";
import type { TournamentLiveEvent } from "@/types/realtime";

type Listener = (event: TournamentLiveEvent) => void;

const globalForEventBus = globalThis as typeof globalThis & {
  __tsurusEventBus?: Map<string, Set<Listener>>;
};

function getChannelsMap(): Map<string, Set<Listener>> {
  if (!globalForEventBus.__tsurusEventBus) {
    globalForEventBus.__tsurusEventBus = new Map();
  }
  return globalForEventBus.__tsurusEventBus;
}

export const tournamentEventBus = {
  subscribe(tournamentId: string, listener: Listener): () => void {
    const channels = getChannelsMap();
    let listeners = channels.get(tournamentId);
    if (!listeners) {
      listeners = new Set();
      channels.set(tournamentId, listeners);
    }
    listeners.add(listener);

    return () => {
      const current = channels.get(tournamentId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        channels.delete(tournamentId);
      }
    };
  },

  publish(tournamentId: string, event: TournamentLiveEvent): void {
    const listeners = getChannelsMap().get(tournamentId);
    if (!listeners || listeners.size === 0) return;

    for (const listener of listeners) {
      try {
        listener(event);
      } catch (err) {
        console.error(
          "[event-bus] Listener failed while processing event:",
          err,
        );
      }
    }
  },
};

export function createEventHashPlaceholder(): string {
  return crypto.randomUUID();
}
