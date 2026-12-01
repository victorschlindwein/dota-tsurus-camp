import "server-only";

import { revalidatePath } from "next/cache";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import {
  canUseCachedSteamProfile,
  CLEARED_STEAM_PERSISTENCE_FIELDS,
  planAdminPlayerSteamSync,
  planUserSteamSync,
  planUserToPlayerSteamPropagation,
  toSteamPersistenceFields,
  toSteamSyncProfileDTO,
  type AdminPlayerUpdateInput,
  type SteamPersistenceFields,
  type SteamSyncServiceResult,
} from "@/features/steam/player-steam-sync-core";
import { resolveEffectivePlayerSteamFields } from "@/features/steam/steam-utils";
import { isValidPlayerRole, normalizePlayerRoles } from "@/lib/utils";
import { db, type DbExecutor } from "@/server/db/client";
import { players, teams, tournaments, users } from "@/server/db/schema";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";
import { recordRosterUpdatedEventInTx } from "@/server/realtime/snapshot-builder";
import {
  resolveAndFetchSteamProfile,
  SteamServiceError,
  type SteamProfileResult,
} from "@/server/steam/steam-service";
import type {
  AdminPlayerDTO,
  PlayerRole,
  PlayerStatus,
  SteamSyncProfileDTO,
  TournamentStatus,
  UserRole,
} from "@/types/domain";
import type { TournamentLiveEvent } from "@/types/realtime";

interface EmittedTournamentEvent {
  tournamentId: string;
  slug: string;
  event: TournamentLiveEvent;
}

function normalizeRolesColumn(roles: unknown): PlayerRole[] {
  if (!Array.isArray(roles)) return ["POS_1"];
  const normalized = normalizePlayerRoles(roles.filter(isValidPlayerRole));
  return normalized.length > 0 ? normalized : ["POS_1"];
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const record = error as { code?: unknown; cause?: unknown };
  if (record.code === "23505") {
    return true;
  }
  if (record.cause && typeof record.cause === "object") {
    return (record.cause as { code?: unknown }).code === "23505";
  }
  return false;
}

class SyncConflictAbortError extends Error {
  readonly code: string;
  readonly status: 404 | 409;

  constructor(status: 404 | 409, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function mapSteamResolverError(error: unknown): {
  status: 400 | 502;
  code: string;
  error: string;
} {
  if (error instanceof SteamServiceError) {
    return {
      status: error.code === "UPSTREAM_UNAVAILABLE" ? 502 : 400,
      code: error.code,
      error: error.message,
    };
  }
  return {
    status: 502,
    code: "UPSTREAM_UNAVAILABLE",
    error: "Não foi possível consultar o perfil Steam no momento.",
  };
}

function revalidateSteamAffectedPaths(slugs: Iterable<string>): void {
  revalidatePath("/", "layout");
  revalidatePath("/");
  revalidatePath("/portal");
  revalidatePath("/admin");
  revalidatePath("/admin/players");
  revalidatePath("/admin/users");

  const seen = new Set<string>();
  for (const slug of slugs) {
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    revalidatePath(`/t/${slug}`);
    revalidatePath(`/t/${slug}/draft`);
    revalidatePath(`/admin/t/${slug}`);
  }
}

async function emitAndRevalidateTournamentEvents(
  emittedEvents: EmittedTournamentEvent[],
): Promise<void> {
  for (const item of emittedEvents) {
    await publishTournamentEvent(item.tournamentId, item.event);
  }
  revalidateSteamAffectedPaths(emittedEvents.map((e) => e.slug));
}

async function recordEventsForTournamentsInTx(
  tx: DbExecutor,
  tournamentIds: string[],
  now: number,
): Promise<EmittedTournamentEvent[]> {
  if (tournamentIds.length === 0) {
    return [];
  }

  const uniqueIds = Array.from(new Set(tournamentIds));
  const tRows = await tx
    .select({ id: tournaments.id, slug: tournaments.slug })
    .from(tournaments)
    .where(inArray(tournaments.id, uniqueIds));

  const slugById = new Map(tRows.map((t) => [t.id, t.slug]));
  const emitted: EmittedTournamentEvent[] = [];

  for (const tournamentId of uniqueIds) {
    const slug = slugById.get(tournamentId);
    if (!slug) continue;
    const event = await recordRosterUpdatedEventInTx(tx, tournamentId, now);
    emitted.push({ tournamentId, slug, event });
  }

  return emitted;
}

async function queryAdminPlayers(
  executor: DbExecutor,
  options?: { playerId?: string; tournamentId?: string },
): Promise<AdminPlayerDTO[]> {
  const conditions = [];
  if (options?.playerId) {
    conditions.push(eq(players.id, options.playerId));
  }
  if (options?.tournamentId) {
    conditions.push(eq(players.tournamentId, options.tournamentId));
  }

  const baseQuery = executor
    .select({
      id: players.id,
      tournamentId: players.tournamentId,
      tournamentSlug: tournaments.slug,
      tournamentName: tournaments.name,
      tournamentStatus: tournaments.status,
      userId: players.userId,
      linkedUsername: users.username,
      linkedDisplayName: users.displayName,
      nickname: players.nickname,
      mmr: players.mmr,
      rankLabel: players.rankLabel,
      roles: players.roles,
      status: players.status,
      teamId: players.teamId,
      teamName: teams.name,
      teamTag: teams.tag,
      isCaptain: players.isCaptain,
      draftSlot: players.draftSlot,
      createdAt: players.createdAt,
      playerSteamId64: players.steamId64,
      playerSteamAccountId32: players.steamAccountId32,
      playerSteamProfileUrl: players.steamProfileUrl,
      playerSteamPersonaName: players.steamPersonaName,
      playerSteamAvatarUrl: players.steamAvatarUrl,
      playerDotaRankTier: players.dotaRankTier,
      playerSteamSyncedAt: players.steamSyncedAt,
      userSteamId64: users.steamId64,
      userSteamAccountId32: users.steamAccountId32,
      userSteamProfileUrl: users.steamProfileUrl,
      userSteamPersonaName: users.steamPersonaName,
      userSteamAvatarUrl: users.steamAvatarUrl,
      userDotaRankTier: users.dotaRankTier,
      userSteamSyncedAt: users.steamSyncedAt,
    })
    .from(players)
    .innerJoin(tournaments, eq(players.tournamentId, tournaments.id))
    .leftJoin(teams, eq(players.teamId, teams.id))
    .leftJoin(users, eq(players.userId, users.id));

  const rows =
    conditions.length === 1
      ? await baseQuery
          .where(conditions[0]!)
          .orderBy(desc(tournaments.createdAt), asc(players.nickname))
      : conditions.length > 1
        ? await baseQuery
            .where(and(...conditions))
            .orderBy(desc(tournaments.createdAt), asc(players.nickname))
        : await baseQuery.orderBy(
            desc(tournaments.createdAt),
            asc(players.nickname),
          );

  return rows.map((row) => {
    const steam = resolveEffectivePlayerSteamFields(
      {
        steamId64: row.playerSteamId64,
        steamAccountId32: row.playerSteamAccountId32,
        steamProfileUrl: row.playerSteamProfileUrl,
        steamPersonaName: row.playerSteamPersonaName,
        steamAvatarUrl: row.playerSteamAvatarUrl,
        dotaRankTier: row.playerDotaRankTier,
        steamSyncedAt: row.playerSteamSyncedAt,
      },
      {
        steamId64: row.userSteamId64,
        steamAccountId32: row.userSteamAccountId32,
        steamProfileUrl: row.userSteamProfileUrl,
        steamPersonaName: row.userSteamPersonaName,
        steamAvatarUrl: row.userSteamAvatarUrl,
        dotaRankTier: row.userDotaRankTier,
        steamSyncedAt: row.userSteamSyncedAt,
      },
    );

    return {
      id: row.id,
      tournamentId: row.tournamentId,
      tournamentSlug: row.tournamentSlug,
      tournamentName: row.tournamentName,
      tournamentStatus: row.tournamentStatus as TournamentStatus,
      userId: row.userId,
      linkedUsername: row.linkedUsername ?? null,
      linkedDisplayName: row.linkedDisplayName ?? null,
      nickname: row.nickname,
      mmr: row.mmr,
      rankLabel: row.rankLabel,
      roles: normalizeRolesColumn(row.roles),
      status: row.status as PlayerStatus,
      teamId: row.teamId,
      teamName: row.teamName ?? null,
      teamTag: row.teamTag ?? null,
      isCaptain: row.isCaptain,
      draftSlot: row.draftSlot,
      ...steam,
      createdAt: row.createdAt,
    };
  });
}

export async function getAdminPlayerById(
  playerId: string,
  executor: DbExecutor = db,
): Promise<AdminPlayerDTO | null> {
  const [player] = await queryAdminPlayers(executor, { playerId });
  return player ?? null;
}

export interface AdminPlayersListData {
  players: AdminPlayerDTO[];
  tournaments: Array<{
    id: string;
    slug: string;
    name: string;
    status: TournamentStatus;
  }>;
  users: Array<{
    id: string;
    username: string;
    displayName: string;
    role: UserRole;
    steamId64: string | null;
  }>;
}

/**
 * Lists all players across tournaments alongside tournament and user options
 * for `/admin/players`.
 */
export async function listAdminPlayersData(filters?: {
  tournamentId?: string;
}): Promise<AdminPlayersListData> {
  const [playerList, tournamentRows, userRows] = await Promise.all([
    queryAdminPlayers(db, {
      tournamentId: filters?.tournamentId,
    }),
    db
      .select({
        id: tournaments.id,
        slug: tournaments.slug,
        name: tournaments.name,
        status: tournaments.status,
      })
      .from(tournaments)
      .orderBy(desc(tournaments.createdAt)),
    db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        steamId64: users.steamId64,
      })
      .from(users)
      .orderBy(asc(users.username)),
  ]);

  return {
    players: playerList,
    tournaments: tournamentRows.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      status: t.status as TournamentStatus,
    })),
    users: userRows.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role as UserRole,
      steamId64: u.steamId64 ?? null,
    })),
  };
}

/**
 * Links/syncs a Steam profile for the authenticated user and propagates it
 * bidirectionally across linked `players` and matching unlinked `players`.
 */
export async function syncSteamForAuthenticatedUser(
  userId: string,
  input: { identifier?: string; forceRefresh?: boolean },
): Promise<
  SteamSyncServiceResult<{
    cached: boolean;
    profile: SteamSyncProfileDTO;
    syncedPlayerIds: string[];
  }>
> {
  const [currentUser] = await db
    .select({
      id: users.id,
      steamId64: users.steamId64,
      steamAccountId32: users.steamAccountId32,
      steamProfileUrl: users.steamProfileUrl,
      steamPersonaName: users.steamPersonaName,
      steamAvatarUrl: users.steamAvatarUrl,
      dotaRankTier: users.dotaRankTier,
      steamSyncedAt: users.steamSyncedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!currentUser) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Sessão inválida ou usuário não encontrado.",
    };
  }

  const targetIdentifier = input.identifier?.trim() || currentUser.steamId64;
  if (!targetIdentifier) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_IDENTIFIER",
      error: "Informe um SteamID64, AccountID ou URL do perfil Steam.",
    };
  }

  const useCache = canUseCachedSteamProfile({
    currentSteamId64: currentUser.steamId64,
    currentSteamSyncedAt: currentUser.steamSyncedAt,
    requestedIdentifier: input.identifier,
    forceRefresh: input.forceRefresh,
  });

  let persistenceFields: SteamPersistenceFields;
  let profileDto: SteamSyncProfileDTO;

  if (useCache && currentUser.steamId64) {
    profileDto = toSteamSyncProfileDTO({
      steamId64: currentUser.steamId64,
      steamAccountId32: currentUser.steamAccountId32,
      steamProfileUrl: currentUser.steamProfileUrl,
      steamPersonaName: currentUser.steamPersonaName,
      steamAvatarUrl: currentUser.steamAvatarUrl,
      dotaRankTier: currentUser.dotaRankTier,
      steamSyncedAt: currentUser.steamSyncedAt,
    });
    persistenceFields = {
      steamId64: profileDto.steamId64,
      steamAccountId32: profileDto.steamAccountId32,
      steamProfileUrl: profileDto.steamProfileUrl,
      steamPersonaName: profileDto.steamPersonaName,
      steamAvatarUrl: profileDto.steamAvatarUrl,
      dotaRankTier: profileDto.dotaRankTier,
      steamSyncedAt: currentUser.steamSyncedAt ?? new Date(),
    };
  } else {
    let resolved: SteamProfileResult;
    try {
      resolved = await resolveAndFetchSteamProfile(targetIdentifier);
    } catch (error) {
      const mapped = mapSteamResolverError(error);
      return { ok: false, ...mapped };
    }
    const syncedAt = new Date();
    persistenceFields = toSteamPersistenceFields(resolved, syncedAt);
    profileDto = toSteamSyncProfileDTO(persistenceFields);
  }

  let syncedPlayerIds: string[] = [];
  let emittedEvents: EmittedTournamentEvent[] = [];

  try {
    const txOutcome = await db.transaction(async (tx) => {
      const now = Date.now();

      const [conflictUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.steamId64, persistenceFields.steamId64),
            ne(users.id, userId),
          ),
        )
        .limit(1);

      const linkedPlayers = await tx
        .select({
          id: players.id,
          tournamentId: players.tournamentId,
          steamId64: players.steamId64,
          steamAccountId32: players.steamAccountId32,
          steamProfileUrl: players.steamProfileUrl,
          steamPersonaName: players.steamPersonaName,
          steamAvatarUrl: players.steamAvatarUrl,
          dotaRankTier: players.dotaRankTier,
        })
        .from(players)
        .where(eq(players.userId, userId));

      const linkedTournamentIds = Array.from(
        new Set(linkedPlayers.map((p) => p.tournamentId)),
      );
      const conflictingTournamentIds = new Set<string>();

      if (linkedTournamentIds.length > 0) {
        const linkedIds = new Set(linkedPlayers.map((p) => p.id));
        const sameSteamRows = await tx
          .select({ id: players.id, tournamentId: players.tournamentId })
          .from(players)
          .where(
            and(
              inArray(players.tournamentId, linkedTournamentIds),
              eq(players.steamId64, persistenceFields.steamId64),
            ),
          );

        for (const row of sameSteamRows) {
          if (!linkedIds.has(row.id)) {
            conflictingTournamentIds.add(row.tournamentId);
          }
        }
      }

      const unlinkedMatchingPlayers = await tx
        .select({
          id: players.id,
          tournamentId: players.tournamentId,
        })
        .from(players)
        .where(
          and(
            eq(players.steamId64, persistenceFields.steamId64),
            isNull(players.userId),
          ),
        );

      const plan = planUserSteamSync({
        userId,
        targetSteamId64: persistenceFields.steamId64,
        hasUserConflict: Boolean(conflictUser),
        linkedPlayers: linkedPlayers.map((p) => ({
          id: p.id,
          tournamentId: p.tournamentId,
        })),
        conflictingTournamentIdsForLinkedPlayers: conflictingTournamentIds,
        unlinkedMatchingPlayers,
      });

      if (!plan.ok) {
        throw new SyncConflictAbortError(409, plan.code, plan.error);
      }

      // If cached hit and all linked players already match & no unlinked players to claim, avoid DB writes/SSE noise
      const allLinkedAlreadySynced =
        useCache &&
        currentUser.steamAccountId32 === persistenceFields.steamAccountId32 &&
        currentUser.steamProfileUrl === persistenceFields.steamProfileUrl &&
        plan.autoLinkPlayerIds.length === 0 &&
        linkedPlayers.every(
          (p) =>
            p.steamId64 === persistenceFields.steamId64 &&
            p.steamAccountId32 === persistenceFields.steamAccountId32 &&
            p.steamProfileUrl === persistenceFields.steamProfileUrl &&
            p.steamPersonaName === persistenceFields.steamPersonaName &&
            p.steamAvatarUrl === persistenceFields.steamAvatarUrl &&
            p.dotaRankTier === persistenceFields.dotaRankTier,
        );

      if (allLinkedAlreadySynced) {
        return {
          syncedPlayerIds: plan.syncedPlayerIds,
          emittedEvents: [] as EmittedTournamentEvent[],
        };
      }

      await tx
        .update(users)
        .set({
          ...persistenceFields,
          updatedAt: now,
        })
        .where(eq(users.id, userId));

      if (plan.updateLinkedPlayerIds.length > 0) {
        await tx
          .update(players)
          .set({
            ...persistenceFields,
          })
          .where(inArray(players.id, plan.updateLinkedPlayerIds));
      }

      if (plan.autoLinkPlayerIds.length > 0) {
        await tx
          .update(players)
          .set({
            userId,
            ...persistenceFields,
          })
          .where(inArray(players.id, plan.autoLinkPlayerIds));
      }

      const events = await recordEventsForTournamentsInTx(
        tx,
        plan.affectedTournamentIds,
        now,
      );

      return {
        syncedPlayerIds: plan.syncedPlayerIds,
        emittedEvents: events,
      };
    });

    syncedPlayerIds = txOutcome.syncedPlayerIds;
    emittedEvents = txOutcome.emittedEvents;
  } catch (error) {
    if (error instanceof SyncConflictAbortError) {
      return {
        ok: false,
        status: error.status,
        code: error.code,
        error: error.message,
      };
    }
    if (isPgUniqueViolation(error)) {
      return {
        ok: false,
        status: 409,
        code: "STEAM_CONFLICT",
        error: "Esta conta Steam já está vinculada a outro usuário ou jogador.",
      };
    }
    throw error;
  }

  if (emittedEvents.length > 0) {
    await emitAndRevalidateTournamentEvents(emittedEvents);
  } else if (!useCache) {
    revalidateSteamAffectedPaths([]);
  }

  return {
    ok: true,
    cached: useCache,
    profile: profileDto,
    syncedPlayerIds,
  };
}

/**
 * Clears Steam metadata on `users` and all `players` linked to `userId`
 * (keeping `players.userId` intact), emitting `roster_updated` events.
 */
export async function unlinkSteamForAuthenticatedUser(
  userId: string,
): Promise<SteamSyncServiceResult<{ unlinkedPlayerIds: string[] }>> {
  let emittedEvents: EmittedTournamentEvent[] = [];
  let unlinkedPlayerIds: string[] = [];

  try {
    const txOutcome = await db.transaction(async (tx) => {
      const now = Date.now();
      const [existingUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!existingUser) {
        throw new SyncConflictAbortError(
          404,
          "NOT_FOUND",
          "Usuário não encontrado.",
        );
      }

      await tx
        .update(users)
        .set({
          ...CLEARED_STEAM_PERSISTENCE_FIELDS,
          updatedAt: now,
        })
        .where(eq(users.id, userId));

      const linkedPlayers = await tx
        .select({
          id: players.id,
          tournamentId: players.tournamentId,
        })
        .from(players)
        .where(eq(players.userId, userId));

      if (linkedPlayers.length > 0) {
        await tx
          .update(players)
          .set({
            ...CLEARED_STEAM_PERSISTENCE_FIELDS,
          })
          .where(eq(players.userId, userId));
      }

      const events = await recordEventsForTournamentsInTx(
        tx,
        linkedPlayers.map((p) => p.tournamentId),
        now,
      );

      return {
        unlinkedPlayerIds: linkedPlayers.map((p) => p.id),
        emittedEvents: events,
      };
    });

    unlinkedPlayerIds = txOutcome.unlinkedPlayerIds;
    emittedEvents = txOutcome.emittedEvents;
  } catch (error) {
    if (error instanceof SyncConflictAbortError) {
      return {
        ok: false,
        status: error.status === 404 ? 401 : error.status,
        code: error.code,
        error: error.message,
      };
    }
    throw error;
  }

  await emitAndRevalidateTournamentEvents(emittedEvents);

  return {
    ok: true,
    unlinkedPlayerIds,
  };
}

/**
 * Admin-triggered Steam link/sync for any `players` row, with automatic
 * `userId` claiming when a matching `users.steamId64` exists and bidirectional sync.
 */
export async function syncSteamForAdminPlayer(
  playerId: string,
  input: { identifier?: string; forceRefresh?: boolean },
): Promise<
  SteamSyncServiceResult<{ cached: boolean; player: AdminPlayerDTO }>
> {
  const [existingPlayer] = await db
    .select({
      id: players.id,
      tournamentId: players.tournamentId,
      userId: players.userId,
      steamId64: players.steamId64,
      steamAccountId32: players.steamAccountId32,
      steamProfileUrl: players.steamProfileUrl,
      steamPersonaName: players.steamPersonaName,
      steamAvatarUrl: players.steamAvatarUrl,
      dotaRankTier: players.dotaRankTier,
      steamSyncedAt: players.steamSyncedAt,
    })
    .from(players)
    .where(eq(players.id, playerId))
    .limit(1);

  if (!existingPlayer) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Jogador não encontrado.",
    };
  }

  const targetIdentifier = input.identifier?.trim() || existingPlayer.steamId64;
  if (!targetIdentifier) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_IDENTIFIER",
      error: "Informe um SteamID64, AccountID ou URL do perfil Steam.",
    };
  }

  const useCache = canUseCachedSteamProfile({
    currentSteamId64: existingPlayer.steamId64,
    currentSteamSyncedAt: existingPlayer.steamSyncedAt,
    requestedIdentifier: input.identifier,
    forceRefresh: input.forceRefresh,
  });

  if (
    useCache &&
    existingPlayer.steamId64 &&
    existingPlayer.steamAccountId32 !== null &&
    existingPlayer.steamProfileUrl !== null
  ) {
    const currentDto = await getAdminPlayerById(playerId);
    if (currentDto) {
      return {
        ok: true,
        cached: true,
        player: currentDto,
      };
    }
  }

  let resolved: SteamProfileResult;
  try {
    resolved = await resolveAndFetchSteamProfile(targetIdentifier);
  } catch (error) {
    const mapped = mapSteamResolverError(error);
    return { ok: false, ...mapped };
  }

  const syncedAt = new Date();
  const persistenceFields = toSteamPersistenceFields(resolved, syncedAt);

  let emittedEvents: EmittedTournamentEvent[] = [];

  try {
    emittedEvents = await db.transaction(async (tx) => {
      const now = Date.now();
      const [playerRow] = await tx
        .select({
          id: players.id,
          tournamentId: players.tournamentId,
          userId: players.userId,
        })
        .from(players)
        .where(eq(players.id, playerId))
        .limit(1);

      if (!playerRow) {
        throw new SyncConflictAbortError(
          404,
          "NOT_FOUND",
          "Jogador não encontrado.",
        );
      }

      const [tournamentConflict] = await tx
        .select({ id: players.id })
        .from(players)
        .where(
          and(
            eq(players.tournamentId, playerRow.tournamentId),
            eq(players.steamId64, persistenceFields.steamId64),
            ne(players.id, playerRow.id),
          ),
        )
        .limit(1);

      const [matchedUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.steamId64, persistenceFields.steamId64))
        .limit(1);

      let matchedUserAlreadyLinkedInTournament = false;
      if (matchedUser) {
        const [otherLinkedPlayer] = await tx
          .select({ id: players.id })
          .from(players)
          .where(
            and(
              eq(players.tournamentId, playerRow.tournamentId),
              eq(players.userId, matchedUser.id),
              ne(players.id, playerRow.id),
            ),
          )
          .limit(1);
        matchedUserAlreadyLinkedInTournament = Boolean(otherLinkedPlayer);
      }

      const plan = planAdminPlayerSteamSync({
        player: playerRow,
        hasTournamentSteamConflict: Boolean(tournamentConflict),
        matchedUserBySteam: matchedUser
          ? {
              id: matchedUser.id,
              alreadyLinkedInTournament: matchedUserAlreadyLinkedInTournament,
            }
          : null,
      });

      if (!plan.ok) {
        throw new SyncConflictAbortError(409, plan.code, plan.error);
      }

      if (plan.updateUserId) {
        await tx
          .update(users)
          .set({
            ...persistenceFields,
            updatedAt: now,
          })
          .where(eq(users.id, plan.updateUserId));
      }

      await tx
        .update(players)
        .set({
          userId: plan.nextPlayerUserId,
          ...persistenceFields,
        })
        .where(eq(players.id, playerRow.id));

      return recordEventsForTournamentsInTx(tx, [playerRow.tournamentId], now);
    });
  } catch (error) {
    if (error instanceof SyncConflictAbortError) {
      return {
        ok: false,
        status: error.status,
        code: error.code,
        error: error.message,
      };
    }
    if (isPgUniqueViolation(error)) {
      return {
        ok: false,
        status: 409,
        code: "STEAM_CONFLICT",
        error: "Esta conta Steam já está vinculada a outro jogador ou usuário.",
      };
    }
    throw error;
  }

  await emitAndRevalidateTournamentEvents(emittedEvents);

  const updatedDto = await getAdminPlayerById(playerId);
  if (!updatedDto) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Jogador não encontrado após atualização.",
    };
  }

  return {
    ok: true,
    cached: false,
    player: updatedDto,
  };
}

/**
 * Admin-triggered Steam unlink on a specific `players` row.
 */
export async function unlinkSteamForAdminPlayer(
  playerId: string,
): Promise<SteamSyncServiceResult<{ player: AdminPlayerDTO }>> {
  let emittedEvents: EmittedTournamentEvent[] = [];

  try {
    emittedEvents = await db.transaction(async (tx) => {
      const now = Date.now();
      const [playerRow] = await tx
        .select({
          id: players.id,
          tournamentId: players.tournamentId,
          userId: players.userId,
          steamId64: players.steamId64,
        })
        .from(players)
        .where(eq(players.id, playerId))
        .limit(1);

      if (!playerRow) {
        throw new SyncConflictAbortError(
          404,
          "NOT_FOUND",
          "Jogador não encontrado.",
        );
      }

      if (playerRow.userId) {
        const [linkedUser] = await tx
          .select({ id: users.id, steamId64: users.steamId64 })
          .from(users)
          .where(eq(users.id, playerRow.userId))
          .limit(1);

        if (
          linkedUser &&
          linkedUser.steamId64 !== null &&
          (playerRow.steamId64 === null ||
            linkedUser.steamId64 === playerRow.steamId64)
        ) {
          await tx
            .update(users)
            .set({
              ...CLEARED_STEAM_PERSISTENCE_FIELDS,
              updatedAt: now,
            })
            .where(eq(users.id, linkedUser.id));
        }
      }

      await tx
        .update(players)
        .set({
          ...CLEARED_STEAM_PERSISTENCE_FIELDS,
        })
        .where(eq(players.id, playerRow.id));

      return recordEventsForTournamentsInTx(tx, [playerRow.tournamentId], now);
    });
  } catch (error) {
    if (error instanceof SyncConflictAbortError) {
      return {
        ok: false,
        status: error.status,
        code: error.code,
        error: error.message,
      };
    }
    throw error;
  }

  await emitAndRevalidateTournamentEvents(emittedEvents);

  const updatedDto = await getAdminPlayerById(playerId);
  if (!updatedDto) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Jogador não encontrado.",
    };
  }

  return {
    ok: true,
    player: updatedDto,
  };
}

/**
 * Admin endpoint helper for `PATCH /api/admin/players/[playerId]`, updating
 * player metadata, user link, and optional Steam link/unlink in a single transaction.
 */
export async function updateAdminPlayerDetails(
  playerId: string,
  input: AdminPlayerUpdateInput,
): Promise<SteamSyncServiceResult<{ player: AdminPlayerDTO }>> {
  const [precheck] = await db
    .select({ id: players.id })
    .from(players)
    .where(eq(players.id, playerId))
    .limit(1);

  if (!precheck) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Jogador não encontrado.",
    };
  }

  let resolvedProfile: SteamProfileResult | null = null;
  if (
    typeof input.steamIdentifier === "string" &&
    input.steamIdentifier.trim().length > 0
  ) {
    try {
      resolvedProfile = await resolveAndFetchSteamProfile(
        input.steamIdentifier,
      );
    } catch (error) {
      const mapped = mapSteamResolverError(error);
      return { ok: false, ...mapped };
    }
  }

  let emittedEvents: EmittedTournamentEvent[] = [];

  try {
    emittedEvents = await db.transaction(async (tx) => {
      const now = Date.now();
      const [playerRow] = await tx
        .select({
          id: players.id,
          tournamentId: players.tournamentId,
          userId: players.userId,
          nickname: players.nickname,
          steamId64: players.steamId64,
          steamAccountId32: players.steamAccountId32,
          steamProfileUrl: players.steamProfileUrl,
          steamPersonaName: players.steamPersonaName,
          steamAvatarUrl: players.steamAvatarUrl,
          dotaRankTier: players.dotaRankTier,
          steamSyncedAt: players.steamSyncedAt,
        })
        .from(players)
        .where(eq(players.id, playerId))
        .limit(1);

      if (!playerRow) {
        throw new SyncConflictAbortError(
          404,
          "NOT_FOUND",
          "Jogador não encontrado.",
        );
      }

      if (
        input.nickname !== undefined &&
        input.nickname !== playerRow.nickname
      ) {
        const [dupNickname] = await tx
          .select({ id: players.id })
          .from(players)
          .where(
            and(
              eq(players.tournamentId, playerRow.tournamentId),
              eq(players.nickname, input.nickname),
              ne(players.id, playerRow.id),
            ),
          )
          .limit(1);

        if (dupNickname) {
          throw new SyncConflictAbortError(
            409,
            "DUPLICATE_NICKNAME",
            `Nickname '${input.nickname}' já está em uso neste campeonato.`,
          );
        }
      }

      let nextUserId = playerRow.userId;
      let steamPatch: Record<string, unknown> = {};

      if (input.userId !== undefined) {
        if (input.userId === null) {
          nextUserId = null;
        } else {
          const [targetUser] = await tx
            .select({
              id: users.id,
              steamId64: users.steamId64,
              steamAccountId32: users.steamAccountId32,
              steamProfileUrl: users.steamProfileUrl,
              steamPersonaName: users.steamPersonaName,
              steamAvatarUrl: users.steamAvatarUrl,
              dotaRankTier: users.dotaRankTier,
              steamSyncedAt: users.steamSyncedAt,
            })
            .from(users)
            .where(eq(users.id, input.userId))
            .limit(1);

          if (!targetUser) {
            throw new SyncConflictAbortError(
              404,
              "LINK_TARGET_NOT_FOUND",
              "Usuário selecionado não encontrado.",
            );
          }

          const [userTakenInTournament] = await tx
            .select({ id: players.id })
            .from(players)
            .where(
              and(
                eq(players.tournamentId, playerRow.tournamentId),
                eq(players.userId, targetUser.id),
                ne(players.id, playerRow.id),
              ),
            )
            .limit(1);

          if (userTakenInTournament) {
            throw new SyncConflictAbortError(
              409,
              "USER_ALREADY_LINKED",
              "Este usuário já está vinculado a outro jogador neste campeonato.",
            );
          }

          nextUserId = targetUser.id;

          if (input.steamIdentifier === undefined) {
            let hasOtherPlayerWithUserSteam = false;
            if (targetUser.steamId64) {
              const [otherSteamPlayer] = await tx
                .select({ id: players.id })
                .from(players)
                .where(
                  and(
                    eq(players.tournamentId, playerRow.tournamentId),
                    eq(players.steamId64, targetUser.steamId64),
                    ne(players.id, playerRow.id),
                  ),
                )
                .limit(1);
              hasOtherPlayerWithUserSteam = Boolean(otherSteamPlayer);
            }

            let hasOtherUserWithPlayerSteam = false;
            if (playerRow.steamId64) {
              const [otherSteamUser] = await tx
                .select({ id: users.id })
                .from(users)
                .where(
                  and(
                    eq(users.steamId64, playerRow.steamId64),
                    ne(users.id, targetUser.id),
                  ),
                )
                .limit(1);
              hasOtherUserWithPlayerSteam = Boolean(otherSteamUser);
            }

            const propPlan = planUserToPlayerSteamPropagation({
              userSteamId64: targetUser.steamId64,
              playerSteamId64: playerRow.steamId64,
              hasOtherPlayerWithUserSteamInTournament:
                hasOtherPlayerWithUserSteam,
              hasOtherUserWithPlayerSteam,
            });

            if (!propPlan.ok) {
              throw new SyncConflictAbortError(
                409,
                "STEAM_CONFLICT",
                propPlan.error,
              );
            }

            if (propPlan.direction === "USER_TO_PLAYER") {
              steamPatch = {
                steamId64: targetUser.steamId64,
                steamAccountId32: targetUser.steamAccountId32,
                steamProfileUrl: targetUser.steamProfileUrl,
                steamPersonaName: targetUser.steamPersonaName,
                steamAvatarUrl: targetUser.steamAvatarUrl,
                dotaRankTier: targetUser.dotaRankTier,
                steamSyncedAt: targetUser.steamSyncedAt,
              };
            } else if (propPlan.direction === "PLAYER_TO_USER") {
              await tx
                .update(users)
                .set({
                  steamId64: playerRow.steamId64,
                  steamAccountId32: playerRow.steamAccountId32,
                  steamProfileUrl: playerRow.steamProfileUrl,
                  steamPersonaName: playerRow.steamPersonaName,
                  steamAvatarUrl: playerRow.steamAvatarUrl,
                  dotaRankTier: playerRow.dotaRankTier,
                  steamSyncedAt: playerRow.steamSyncedAt,
                  updatedAt: now,
                })
                .where(eq(users.id, targetUser.id));
            }
          }
        }
      }

      if (input.steamIdentifier === null) {
        if (nextUserId) {
          const [linkedUser] = await tx
            .select({ id: users.id, steamId64: users.steamId64 })
            .from(users)
            .where(eq(users.id, nextUserId))
            .limit(1);

          if (
            linkedUser &&
            linkedUser.steamId64 !== null &&
            (playerRow.steamId64 === null ||
              linkedUser.steamId64 === playerRow.steamId64)
          ) {
            await tx
              .update(users)
              .set({
                ...CLEARED_STEAM_PERSISTENCE_FIELDS,
                updatedAt: now,
              })
              .where(eq(users.id, linkedUser.id));
          }
        }
        steamPatch = { ...CLEARED_STEAM_PERSISTENCE_FIELDS };
      } else if (resolvedProfile) {
        const persistenceFields = toSteamPersistenceFields(
          resolvedProfile,
          new Date(now),
        );

        const [tournamentConflict] = await tx
          .select({ id: players.id })
          .from(players)
          .where(
            and(
              eq(players.tournamentId, playerRow.tournamentId),
              eq(players.steamId64, persistenceFields.steamId64),
              ne(players.id, playerRow.id),
            ),
          )
          .limit(1);

        const [matchedUser] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.steamId64, persistenceFields.steamId64))
          .limit(1);

        let matchedUserAlreadyLinkedInTournament = false;
        if (matchedUser) {
          const [otherLinkedPlayer] = await tx
            .select({ id: players.id })
            .from(players)
            .where(
              and(
                eq(players.tournamentId, playerRow.tournamentId),
                eq(players.userId, matchedUser.id),
                ne(players.id, playerRow.id),
              ),
            )
            .limit(1);
          matchedUserAlreadyLinkedInTournament = Boolean(otherLinkedPlayer);
        }

        const plan = planAdminPlayerSteamSync({
          player: {
            id: playerRow.id,
            tournamentId: playerRow.tournamentId,
            userId: nextUserId,
          },
          hasTournamentSteamConflict: Boolean(tournamentConflict),
          matchedUserBySteam: matchedUser
            ? {
                id: matchedUser.id,
                alreadyLinkedInTournament: matchedUserAlreadyLinkedInTournament,
              }
            : null,
        });

        if (!plan.ok) {
          throw new SyncConflictAbortError(409, plan.code, plan.error);
        }

        nextUserId = plan.nextPlayerUserId;

        if (plan.updateUserId) {
          await tx
            .update(users)
            .set({
              ...persistenceFields,
              updatedAt: now,
            })
            .where(eq(users.id, plan.updateUserId));
        }

        steamPatch = { ...persistenceFields };
      }

      await tx
        .update(players)
        .set({
          ...(input.nickname !== undefined ? { nickname: input.nickname } : {}),
          ...(input.mmr !== undefined ? { mmr: input.mmr } : {}),
          ...(input.rankLabel !== undefined
            ? { rankLabel: input.rankLabel }
            : {}),
          ...(input.roles !== undefined ? { roles: input.roles } : {}),
          ...(input.userId !== undefined || nextUserId !== playerRow.userId
            ? { userId: nextUserId }
            : {}),
          ...steamPatch,
        })
        .where(eq(players.id, playerRow.id));

      return recordEventsForTournamentsInTx(tx, [playerRow.tournamentId], now);
    });
  } catch (error) {
    if (error instanceof SyncConflictAbortError) {
      return {
        ok: false,
        status: error.status,
        code: error.code,
        error: error.message,
      };
    }
    if (isPgUniqueViolation(error)) {
      return {
        ok: false,
        status: 409,
        code: "STEAM_CONFLICT",
        error:
          "Conflito de unicidade ao atualizar jogador (SteamID64 ou usuário).",
      };
    }
    throw error;
  }

  await emitAndRevalidateTournamentEvents(emittedEvents);

  const updatedDto = await getAdminPlayerById(playerId);
  if (!updatedDto) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Jogador não encontrado.",
    };
  }

  return {
    ok: true,
    player: updatedDto,
  };
}
