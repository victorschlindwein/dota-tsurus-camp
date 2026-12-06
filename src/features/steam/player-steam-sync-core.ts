import { z } from "zod";
import { playerRolesSchema } from "../roster/roster-schemas.ts";
import {
  buildCanonicalSteamProfileUrl,
  isPlayerReadyForBotLobby,
  isSteamSyncStale,
  parseSteamIdentifier,
  trySteamId64ToAccountId,
} from "./steam-utils.ts";
import type { SteamProfileResult } from "./steam-resolver.ts";
import type {
  AdminPlayerDTO,
  PlayerRole,
  SteamSyncProfileDTO,
  UserRole,
} from "../../types/domain.ts";

export const steamSyncBodySchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Informe um SteamID64, AccountID ou URL do perfil Steam.")
    .max(300, "O identificador Steam é muito longo.")
    .optional(),
  forceRefresh: z.boolean().optional(),
});

const optionalMmrPatchSchema = z.preprocess((val) => {
  if (val === "" || val === undefined || val === null) return null;
  return val;
}, z.coerce.number().int().min(0, "MMR deve ser >= 0.").max(20000).nullable());

const optionalRankLabelPatchSchema = z.preprocess((val) => {
  if (typeof val !== "string") return val ?? null;
  const trimmed = val.trim();
  return trimmed.length === 0 ? null : trimmed;
}, z.string().max(40).nullable());

const optionalSteamIdentifierPatchSchema = z.preprocess((val) => {
  if (typeof val !== "string") return val ?? null;
  const trimmed = val.trim();
  return trimmed.length === 0 ? null : trimmed;
}, z.string().max(300, "O identificador Steam é muito longo.").nullable());

export const adminPlayerUpdateSchema = z.object({
  nickname: z
    .string()
    .trim()
    .min(1, "Nickname obrigatório.")
    .max(40, "Nickname deve ter no máximo 40 caracteres.")
    .optional(),
  mmr: optionalMmrPatchSchema.optional(),
  rankLabel: optionalRankLabelPatchSchema.optional(),
  roles: playerRolesSchema.optional(),
  steamIdentifier: optionalSteamIdentifierPatchSchema.optional(),
  userId: z
    .preprocess((val) => {
      if (typeof val !== "string") return val ?? null;
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    }, z.string().min(1).nullable())
    .optional(),
});

export type AdminPlayerUpdateInput = {
  nickname?: string;
  mmr?: number | null;
  rankLabel?: string | null;
  roles?: PlayerRole[];
  steamIdentifier?: string | null;
  userId?: string | null;
};

export interface SteamPersistenceFields {
  steamId64: string;
  steamAccountId32: number;
  steamProfileUrl: string;
  steamPersonaName: string | null;
  steamAvatarUrl: string | null;
  dotaRankTier: number | null;
  steamSyncedAt: Date;
}

export const CLEARED_STEAM_PERSISTENCE_FIELDS = {
  steamId64: null,
  steamAccountId32: null,
  steamProfileUrl: null,
  steamPersonaName: null,
  steamAvatarUrl: null,
  dotaRankTier: null,
  steamSyncedAt: null,
} as const;

export function toSteamPersistenceFields(
  profile: SteamProfileResult,
  syncedAt: Date = new Date(),
): SteamPersistenceFields {
  return {
    steamId64: profile.steamId64,
    steamAccountId32: profile.steamAccountId32,
    steamProfileUrl:
      profile.steamProfileUrl ||
      buildCanonicalSteamProfileUrl(profile.steamId64),
    steamPersonaName: profile.steamPersonaName,
    steamAvatarUrl: profile.steamAvatarUrl,
    dotaRankTier: profile.dotaRankTier,
    steamSyncedAt: syncedAt,
  };
}

export function toSteamSyncProfileDTO(params: {
  steamId64: string;
  steamAccountId32?: number | null;
  steamProfileUrl?: string | null;
  steamPersonaName?: string | null;
  steamAvatarUrl?: string | null;
  dotaRankTier?: number | null;
  steamSyncedAt?: Date | number | null;
}): SteamSyncProfileDTO {
  const steamAccountId32 =
    params.steamAccountId32 ?? trySteamId64ToAccountId(params.steamId64) ?? 0;
  const steamProfileUrl =
    params.steamProfileUrl ?? buildCanonicalSteamProfileUrl(params.steamId64);
  const steamSyncedAt =
    params.steamSyncedAt instanceof Date
      ? params.steamSyncedAt.getTime()
      : typeof params.steamSyncedAt === "number"
        ? params.steamSyncedAt
        : null;

  return {
    steamId64: params.steamId64,
    steamAccountId32,
    steamProfileUrl,
    steamPersonaName: params.steamPersonaName ?? null,
    steamAvatarUrl: params.steamAvatarUrl ?? null,
    dotaRankTier: params.dotaRankTier ?? null,
    steamSyncedAt,
    botLobbyReady: isPlayerReadyForBotLobby({
      steamId64: params.steamId64,
      steamAccountId32,
    }),
  };
}

export function canUseCachedSteamProfile(params: {
  currentSteamId64: string | null;
  currentSteamSyncedAt: Date | number | null;
  requestedIdentifier?: string;
  forceRefresh?: boolean;
  nowMs?: number;
}): boolean {
  if (
    params.forceRefresh ||
    !params.currentSteamId64 ||
    isSteamSyncStale(params.currentSteamSyncedAt, params.nowMs)
  ) {
    return false;
  }

  if (!params.requestedIdentifier) {
    return true;
  }

  const parsed = parseSteamIdentifier(params.requestedIdentifier);
  return (
    parsed.ok &&
    parsed.parsed.kind !== "vanity" &&
    parsed.parsed.steamId64 === params.currentSteamId64
  );
}

export type SteamSyncErrorStatus = 400 | 401 | 403 | 404 | 409 | 502;

export type SteamSyncServiceResult<T> =
  | ({ ok: true } & T)
  | {
      ok: false;
      status: SteamSyncErrorStatus;
      code: string;
      error: string;
    };

export interface SyncUserSteamPlanInput {
  userId: string;
  targetSteamId64: string;
  hasUserConflict: boolean;
  linkedPlayers: Array<{ id: string; tournamentId: string }>;
  conflictingTournamentIdsForLinkedPlayers: ReadonlySet<string>;
  unlinkedMatchingPlayers: Array<{ id: string; tournamentId: string }>;
}

export type SyncUserSteamPlanResult =
  | {
      ok: true;
      updateLinkedPlayerIds: string[];
      autoLinkPlayerIds: string[];
      affectedTournamentIds: string[];
      syncedPlayerIds: string[];
    }
  | {
      ok: false;
      status: 409;
      code: "STEAM_CONFLICT";
      error: string;
    };

/**
 * Pure planner for bidirectional `user -> players` Steam synchronization and
 * automatic claiming of unlinked `players` with matching `steamId64`.
 */
export function planUserSteamSync(
  input: SyncUserSteamPlanInput,
): SyncUserSteamPlanResult {
  if (input.hasUserConflict) {
    return {
      ok: false,
      status: 409,
      code: "STEAM_CONFLICT",
      error: "Esta conta Steam já está vinculada a outro usuário.",
    };
  }

  const linkedTournamentIds = new Set<string>();
  const updateLinkedPlayerIds: string[] = [];

  for (const player of input.linkedPlayers) {
    if (
      input.conflictingTournamentIdsForLinkedPlayers.has(player.tournamentId)
    ) {
      return {
        ok: false,
        status: 409,
        code: "STEAM_CONFLICT",
        error:
          "Esta conta Steam já está vinculada a outro jogador no mesmo campeonato.",
      };
    }
    linkedTournamentIds.add(player.tournamentId);
    updateLinkedPlayerIds.push(player.id);
  }

  const autoLinkPlayerIds: string[] = [];
  const affectedTournamentIds = new Set<string>(linkedTournamentIds);

  for (const candidate of input.unlinkedMatchingPlayers) {
    if (linkedTournamentIds.has(candidate.tournamentId)) {
      continue;
    }
    linkedTournamentIds.add(candidate.tournamentId);
    autoLinkPlayerIds.push(candidate.id);
    affectedTournamentIds.add(candidate.tournamentId);
  }

  return {
    ok: true,
    updateLinkedPlayerIds,
    autoLinkPlayerIds,
    affectedTournamentIds: Array.from(affectedTournamentIds),
    syncedPlayerIds: [...updateLinkedPlayerIds, ...autoLinkPlayerIds],
  };
}

export interface SyncAdminPlayerSteamPlanInput {
  player: {
    id: string;
    tournamentId: string;
    userId: string | null;
  };
  hasTournamentSteamConflict: boolean;
  matchedUserBySteam: {
    id: string;
    alreadyLinkedInTournament: boolean;
  } | null;
}

export type SyncAdminPlayerSteamPlanResult =
  | {
      ok: true;
      nextPlayerUserId: string | null;
      updateUserId: string | null;
    }
  | {
      ok: false;
      status: 409;
      code: "STEAM_CONFLICT";
      error: string;
    };

/**
 * Pure planner for admin-driven Steam synchronization on a `player` row,
 * handling same-tournament uniqueness, user account claiming, and user sync.
 */
export function planAdminPlayerSteamSync(
  input: SyncAdminPlayerSteamPlanInput,
): SyncAdminPlayerSteamPlanResult {
  if (input.hasTournamentSteamConflict) {
    return {
      ok: false,
      status: 409,
      code: "STEAM_CONFLICT",
      error:
        "Esta conta Steam já está vinculada a outro jogador neste campeonato.",
    };
  }

  if (input.matchedUserBySteam) {
    if (
      input.player.userId !== null &&
      input.player.userId !== input.matchedUserBySteam.id
    ) {
      return {
        ok: false,
        status: 409,
        code: "STEAM_CONFLICT",
        error: "Esta conta Steam já pertence a outro usuário cadastrado.",
      };
    }

    const nextPlayerUserId =
      input.player.userId === null &&
      !input.matchedUserBySteam.alreadyLinkedInTournament
        ? input.matchedUserBySteam.id
        : input.player.userId;

    return {
      ok: true,
      nextPlayerUserId,
      updateUserId: input.matchedUserBySteam.id,
    };
  }

  return {
    ok: true,
    nextPlayerUserId: input.player.userId,
    updateUserId: input.player.userId,
  };
}

export interface LinkSteamPropagationInput {
  userSteamId64: string | null;
  playerSteamId64: string | null;
  hasOtherPlayerWithUserSteamInTournament: boolean;
  hasOtherUserWithPlayerSteam: boolean;
}

export type LinkSteamPropagationPlan =
  | { ok: true; direction: "NONE" | "USER_TO_PLAYER" | "PLAYER_TO_USER" }
  | { ok: false; error: string };

/**
 * Pure planner for propagating Steam identity when an admin links `user <-> player`.
 */
export function planUserToPlayerSteamPropagation(
  input: LinkSteamPropagationInput,
): LinkSteamPropagationPlan {
  if (
    input.userSteamId64 &&
    input.playerSteamId64 &&
    input.userSteamId64 !== input.playerSteamId64
  ) {
    return {
      ok: false,
      error:
        "Usuário e jogador possuem contas Steam diferentes vinculadas. Desvincule uma delas antes de associar.",
    };
  }

  if (input.userSteamId64 && !input.playerSteamId64) {
    if (input.hasOtherPlayerWithUserSteamInTournament) {
      return {
        ok: false,
        error:
          "A conta Steam deste usuário já está vinculada a outro jogador neste campeonato.",
      };
    }
    return { ok: true, direction: "USER_TO_PLAYER" };
  }

  if (input.playerSteamId64 && !input.userSteamId64) {
    if (input.hasOtherUserWithPlayerSteam) {
      return {
        ok: false,
        error: "A conta Steam deste jogador já está vinculada a outro usuário.",
      };
    }
    return { ok: true, direction: "PLAYER_TO_USER" };
  }

  return { ok: true, direction: "NONE" };
}

export type AdminSessionLike = {
  userId: string;
  role: UserRole;
} | null;

export type AdminAccessGuardResult<
  TSession extends { userId: string; role: UserRole },
> =
  | { ok: true; session: TSession }
  | {
      ok: false;
      status: 401 | 403;
      code: "UNAUTHORIZED" | "FORBIDDEN";
      error: string;
    };

/**
 * Evaluates RBAC for admin-only Steam/player management endpoints.
 */
export function evaluateAdminAccess<
  TSession extends { userId: string; role: UserRole },
>(session: TSession | null): AdminAccessGuardResult<TSession> {
  if (!session) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Autenticação necessária.",
    };
  }

  if (session.role !== "ADMIN") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Acesso restrito a administradores.",
    };
  }

  return { ok: true, session };
}

export interface AdminPlayerSteamRouteDeps {
  getSession: () => Promise<{ userId: string; role: UserRole } | null>;
  syncSteamForAdminPlayer: (
    playerId: string,
    input: { identifier?: string; forceRefresh?: boolean },
  ) => Promise<
    SteamSyncServiceResult<{ cached: boolean; player: AdminPlayerDTO }>
  >;
  unlinkSteamForAdminPlayer: (
    playerId: string,
  ) => Promise<SteamSyncServiceResult<{ player: AdminPlayerDTO }>>;
}

export interface RouteJsonResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Testable RBAC + validation + dispatch handler for `POST /api/admin/players/[playerId]/steam`.
 */
export async function handleAdminPlayerSteamPost(
  playerId: string,
  rawBody: unknown,
  deps: Pick<
    AdminPlayerSteamRouteDeps,
    "getSession" | "syncSteamForAdminPlayer"
  >,
): Promise<RouteJsonResult> {
  const access = evaluateAdminAccess(await deps.getSession());
  if (!access.ok) {
    return {
      status: access.status,
      body: { ok: false, code: access.code, error: access.error },
    };
  }

  const parsed = steamSyncBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        ok: false,
        code: "VALIDATION_ERROR",
        error:
          parsed.error.issues[0]?.message ??
          "Informe um SteamID64, AccountID ou URL do perfil Steam.",
      },
    };
  }

  const result = await deps.syncSteamForAdminPlayer(playerId, parsed.data);
  if (!result.ok) {
    return {
      status: result.status,
      body: { ok: false, code: result.code, error: result.error },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      cached: result.cached,
      player: result.player,
    },
  };
}

/**
 * Testable RBAC + dispatch handler for `DELETE /api/admin/players/[playerId]/steam`.
 */
export async function handleAdminPlayerSteamDelete(
  playerId: string,
  deps: Pick<
    AdminPlayerSteamRouteDeps,
    "getSession" | "unlinkSteamForAdminPlayer"
  >,
): Promise<RouteJsonResult> {
  const access = evaluateAdminAccess(await deps.getSession());
  if (!access.ok) {
    return {
      status: access.status,
      body: { ok: false, code: access.code, error: access.error },
    };
  }

  const result = await deps.unlinkSteamForAdminPlayer(playerId);
  if (!result.ok) {
    return {
      status: result.status,
      body: { ok: false, code: result.code, error: result.error },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      player: result.player,
    },
  };
}
