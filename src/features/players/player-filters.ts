import { normalizePlayerRoles } from "../../lib/utils.ts";
import type { PlayerRole, PlayerStatus } from "../../types/domain.ts";

export type RoleMatchMode = "OR" | "AND";

/**
 * Minimal player shape required for client/server filtering.
 * Structurally compatible with `PlayerDTO`.
 */
export interface FilterablePlayer {
  nickname: string;
  roles: readonly PlayerRole[];
  status: PlayerStatus;
  name?: string | null;
  displayName?: string | null;
  steamPersonaName?: string | null;
}

export interface PlayerFilterCriteria {
  roles: readonly PlayerRole[];
  roleMode: RoleMatchMode;
  search: string;
  onlyAvailable: boolean;
}

export const DEFAULT_PLAYER_FILTER_CRITERIA: PlayerFilterCriteria = {
  roles: [],
  roleMode: "OR",
  search: "",
  onlyAvailable: false,
};

/**
 * Returns true when at least one effective filter (roles, non-empty search, or onlyAvailable) is active.
 */
export function hasActivePlayerFilters(
  criteria: Partial<PlayerFilterCriteria>,
): boolean {
  const hasRoles = normalizePlayerRoles(criteria.roles ?? []).length > 0;
  const hasSearch = (criteria.search ?? "").trim().length > 0;
  const onlyAvailable = criteria.onlyAvailable === true;

  return hasRoles || hasSearch || onlyAvailable;
}

function matchesRoleFilter(
  playerRoles: readonly PlayerRole[],
  selectedRoles: readonly PlayerRole[],
  roleMode: RoleMatchMode,
): boolean {
  if (selectedRoles.length === 0) {
    return true;
  }

  if (roleMode === "AND") {
    return selectedRoles.every((role) => playerRoles.includes(role));
  }

  return selectedRoles.some((role) => playerRoles.includes(role));
}

function matchesSearchFilter(
  player: FilterablePlayer,
  normalizedSearch: string,
): boolean {
  if (normalizedSearch.length === 0) {
    return true;
  }

  const searchableFields = [
    player.nickname,
    player.name,
    player.displayName,
    player.steamPersonaName,
  ];

  return searchableFields.some(
    (field) =>
      typeof field === "string" &&
      field.toLowerCase().includes(normalizedSearch),
  );
}

/**
 * Filters a list of players by roles (OR/AND), textual search, and availability.
 * Pure function: preserves input order and never mutates the input array.
 */
export function filterPlayers<T extends FilterablePlayer>(
  players: readonly T[],
  criteria?: Partial<PlayerFilterCriteria>,
): T[] {
  const selectedRoles = normalizePlayerRoles(criteria?.roles ?? []);
  const roleMode: RoleMatchMode =
    criteria?.roleMode ?? DEFAULT_PLAYER_FILTER_CRITERIA.roleMode;
  const normalizedSearch = (criteria?.search ?? "").trim().toLowerCase();
  const onlyAvailable = criteria?.onlyAvailable === true;

  return players.filter((player) => {
    if (onlyAvailable && player.status !== "AVAILABLE") {
      return false;
    }

    if (!matchesRoleFilter(player.roles, selectedRoles, roleMode)) {
      return false;
    }

    if (!matchesSearchFilter(player, normalizedSearch)) {
      return false;
    }

    return true;
  });
}
