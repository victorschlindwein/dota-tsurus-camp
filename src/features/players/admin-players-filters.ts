import type { AdminPlayerDTO } from "../../types/domain.ts";

export type BotLobbyReadinessFilter = "ALL" | "READY" | "PENDING";

export interface AdminPlayersFilterCriteria {
  tournamentId: string;
  search: string;
  readiness: BotLobbyReadinessFilter;
}

export const DEFAULT_ADMIN_PLAYERS_FILTER_CRITERIA: AdminPlayersFilterCriteria =
  {
    tournamentId: "ALL",
    search: "",
    readiness: "ALL",
  };

export interface AdminPlayersSummary {
  total: number;
  ready: number;
  pending: number;
}

export type FilterableAdminPlayer = Pick<
  AdminPlayerDTO,
  | "tournamentId"
  | "nickname"
  | "steamPersonaName"
  | "steamId64"
  | "steamAccountId32"
  | "linkedUsername"
  | "linkedDisplayName"
  | "botLobbyReady"
>;

/**
 * Returns `true` when any tournament, readiness, or text filter is active.
 */
export function hasActiveAdminPlayersFilters(
  criteria: Partial<AdminPlayersFilterCriteria>,
): boolean {
  const hasTournament =
    typeof criteria.tournamentId === "string" &&
    criteria.tournamentId.trim().length > 0 &&
    criteria.tournamentId !== "ALL";
  const hasSearch = (criteria.search ?? "").trim().length > 0;
  const hasReadiness =
    criteria.readiness !== undefined && criteria.readiness !== "ALL";

  return hasTournament || hasSearch || hasReadiness;
}

function matchesAdminPlayerSearch(
  player: FilterableAdminPlayer,
  normalizedSearch: string,
): boolean {
  if (normalizedSearch.length === 0) {
    return true;
  }

  const normalizedHandleSearch = normalizedSearch.startsWith("@")
    ? normalizedSearch.slice(1)
    : normalizedSearch;

  const standardFields = [
    player.nickname,
    player.steamPersonaName,
    player.steamId64,
    player.steamAccountId32 !== null && player.steamAccountId32 !== undefined
      ? String(player.steamAccountId32)
      : null,
    player.linkedDisplayName,
  ];

  if (
    standardFields.some(
      (value) =>
        typeof value === "string" &&
        value.toLowerCase().includes(normalizedSearch),
    )
  ) {
    return true;
  }

  if (
    typeof player.linkedUsername === "string" &&
    normalizedHandleSearch.length > 0 &&
    player.linkedUsername.toLowerCase().includes(normalizedHandleSearch)
  ) {
    return true;
  }

  return false;
}

/**
 * Filters cross-tournament admin player records by tournament, Steam/Bot Lobby
 * readiness, and textual query (`nickname`, `steamPersonaName`, `steamId64`,
 * `steamAccountId32`, `username`, `displayName`).
 */
export function filterAdminPlayers<T extends FilterableAdminPlayer>(
  players: readonly T[],
  criteria?: Partial<AdminPlayersFilterCriteria>,
): T[] {
  const tournamentId = (criteria?.tournamentId ?? "ALL").trim();
  const readiness: BotLobbyReadinessFilter = criteria?.readiness ?? "ALL";
  const normalizedSearch = (criteria?.search ?? "").trim().toLowerCase();

  return players.filter((player) => {
    if (
      tournamentId.length > 0 &&
      tournamentId !== "ALL" &&
      player.tournamentId !== tournamentId
    ) {
      return false;
    }

    if (readiness === "READY" && !player.botLobbyReady) {
      return false;
    }
    if (readiness === "PENDING" && player.botLobbyReady) {
      return false;
    }

    return matchesAdminPlayerSearch(player, normalizedSearch);
  });
}

/**
 * Summarizes total, bot-lobby-ready, and pending-Steam player counts.
 */
export function summarizeAdminPlayers<
  T extends Pick<AdminPlayerDTO, "botLobbyReady">,
>(players: readonly T[]): AdminPlayersSummary {
  let ready = 0;
  for (const player of players) {
    if (player.botLobbyReady) {
      ready++;
    }
  }

  return {
    total: players.length,
    ready,
    pending: players.length - ready,
  };
}
