import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { PLAYER_ROLE_ORDER, type PlayerRole } from "../types/domain.ts";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const PLAYER_ROLE_LABELS: Record<PlayerRole, string> = {
  POS_1: "Pos 1 (HC)",
  POS_2: "Pos 2 (Mid)",
  POS_3: "Pos 3 (Off)",
  POS_4: "Pos 4 (Sup 4)",
  POS_5: "Pos 5 (Hard Sup)",
} as const;

export const PLAYER_ROLE_SHORT_LABELS: Record<PlayerRole, string> = {
  POS_1: "P1",
  POS_2: "P2",
  POS_3: "P3",
  POS_4: "P4",
  POS_5: "P5",
} as const;

const PLAYER_ROLE_SET: ReadonlySet<string> = new Set(PLAYER_ROLE_ORDER);

/**
 * Type guard verifying whether a runtime value is a valid PlayerRole (POS_1..POS_5).
 */
export function isValidPlayerRole(value: unknown): value is PlayerRole {
  return typeof value === "string" && PLAYER_ROLE_SET.has(value);
}

/**
 * Deduplicates and sorts player roles into canonical POS_1..POS_5 order.
 */
export function normalizePlayerRoles(
  roles: ReadonlyArray<PlayerRole>,
): PlayerRole[] {
  const unique = new Set<PlayerRole>();
  for (const role of roles) {
    if (isValidPlayerRole(role)) {
      unique.add(role);
    }
  }
  return PLAYER_ROLE_ORDER.filter((role) => unique.has(role));
}

/**
 * Safely parses a JSON-encoded roles array into canonical PlayerRole[], falling back to ["POS_1"].
 */
export function parseRolesJson(raw: string): PlayerRole[] {
  if (typeof raw !== "string") {
    return ["POS_1"];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return ["POS_1"];
    }
    const valid = parsed.filter(isValidPlayerRole);
    const normalized = normalizePlayerRoles(valid);
    return normalized.length > 0 ? normalized : ["POS_1"];
  } catch {
    return ["POS_1"];
  }
}

/**
 * Formats a player's roles list for compact text display in select options and accessible labels.
 */
export function formatPlayerRolesText(
  roles: ReadonlyArray<PlayerRole>,
): string {
  const normalized = normalizePlayerRoles(roles);
  if (normalized.length === 5) {
    return "Todas (P1–P5)";
  }
  if (normalized.length === 0) {
    return PLAYER_ROLE_SHORT_LABELS.POS_1;
  }
  return normalized.map((role) => PLAYER_ROLE_SHORT_LABELS[role]).join(", ");
}
