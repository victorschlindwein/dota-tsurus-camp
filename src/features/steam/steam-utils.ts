export const STEAM_ID64_OFFSET = 76561197960265728n;
export const STEAM_SYNC_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const MIN_ACCOUNT_ID = 1;
const MAX_ACCOUNT_ID = 4294967295;
const MAX_ACCOUNT_ID_BIGINT = BigInt(MAX_ACCOUNT_ID);

const STEAM_PROFILE_URL_REGEX =
  /^https?:\/\/(?:www\.)?steamcommunity\.com\/profiles\/(\d+)\/?(?:\?[^#]*)?(?:#.*)?$/i;
const STEAM_VANITY_URL_REGEX =
  /^https?:\/\/(?:www\.)?steamcommunity\.com\/id\/([a-zA-Z0-9_-]{2,64})\/?(?:\?[^#]*)?(?:#.*)?$/i;

const DOTA_RANK_MEDALS: Record<number, string> = {
  1: "Herald",
  2: "Guardian",
  3: "Crusader",
  4: "Archon",
  5: "Legend",
  6: "Ancient",
  7: "Divine",
  8: "Immortal",
};

export type ParsedSteamIdentifier =
  | { kind: "steamId64"; steamId64: string; accountId: number }
  | { kind: "accountId"; steamId64: string; accountId: number }
  | { kind: "vanity"; vanity: string };

export type ParseSteamIdentifierResult =
  { ok: true; parsed: ParsedSteamIdentifier } | { ok: false; error: string };

export interface FormattedDotaRank {
  label: string;
  medalName: string;
  stars: number | null;
}

function tryConvertSteamId64ToAccountId(steamId64: string): number | null {
  if (!/^\d{17}$/.test(steamId64)) {
    return null;
  }

  const id64 = BigInt(steamId64);
  if (id64 <= STEAM_ID64_OFFSET) {
    return null;
  }

  const accountIdBigInt = id64 - STEAM_ID64_OFFSET;
  if (accountIdBigInt > MAX_ACCOUNT_ID_BIGINT) {
    return null;
  }

  return Number(accountIdBigInt);
}

/**
 * Converts a 17-digit SteamID64 string into a positive 32-bit Steam AccountID.
 */
export function steamId64ToAccountId(steamId64: string): number {
  const accountId = tryConvertSteamId64ToAccountId(steamId64.trim());
  if (accountId === null) {
    throw new RangeError(`SteamID64 inválido: "${steamId64}".`);
  }
  return accountId;
}

/**
 * Converts a positive 32-bit Steam AccountID into a 17-digit SteamID64 string.
 */
export function accountIdToSteamId64(accountId: number): string {
  if (
    !Number.isInteger(accountId) ||
    accountId < MIN_ACCOUNT_ID ||
    accountId > MAX_ACCOUNT_ID
  ) {
    throw new RangeError(`AccountID Steam inválido: ${String(accountId)}.`);
  }

  return (STEAM_ID64_OFFSET + BigInt(accountId)).toString();
}

/**
 * Safely converts a 17-digit SteamID64 string into a positive 32-bit Steam AccountID,
 * returning `null` when invalid or out of range.
 */
export function trySteamId64ToAccountId(
  steamId64: string | null | undefined,
): number | null {
  if (typeof steamId64 !== "string") {
    return null;
  }
  return tryConvertSteamId64ToAccountId(steamId64.trim());
}

/**
 * Builds the canonical Steam Community `/profiles/<steamId64>` URL.
 */
export function buildCanonicalSteamProfileUrl(steamId64: string): string {
  return `https://steamcommunity.com/profiles/${steamId64.trim()}`;
}

/**
 * Returns `true` when the player has a valid 17-digit SteamID64 (and consistent
 * 32-bit AccountID when provided) ready for Dota 2 bot lobby invites and GSI matching.
 */
export function isPlayerReadyForBotLobby(player: {
  steamId64?: string | null;
  steamAccountId32?: number | null;
}): boolean {
  const derivedAccountId = trySteamId64ToAccountId(player.steamId64);
  if (derivedAccountId === null) {
    return false;
  }

  if (
    player.steamAccountId32 !== null &&
    player.steamAccountId32 !== undefined
  ) {
    if (
      !Number.isInteger(player.steamAccountId32) ||
      player.steamAccountId32 !== derivedAccountId
    ) {
      return false;
    }
  }

  return true;
}

export interface RawSteamColumns {
  steamId64?: string | null;
  steamAccountId32?: number | null;
  steamProfileUrl?: string | null;
  steamPersonaName?: string | null;
  steamAvatarUrl?: string | null;
  dotaRankTier?: number | null;
  steamSyncedAt?: Date | number | null;
}

export interface EffectivePlayerSteamFields {
  steamId64: string | null;
  steamAccountId32: number | null;
  steamProfileUrl: string | null;
  steamPersonaName: string | null;
  steamAvatarUrl: string | null;
  dotaRankTier: number | null;
  steamSyncedAt: number | null;
  botLobbyReady: boolean;
}

/**
 * Resolves effective Steam fields for a player using `COALESCE(player.*, user.*)`
 * semantics, canonical URL/AccountID32 fallbacks, and `botLobbyReady`.
 */
export function resolveEffectivePlayerSteamFields(
  playerCols: RawSteamColumns,
  userCols?: RawSteamColumns | null,
): EffectivePlayerSteamFields {
  const steamId64 = playerCols.steamId64 ?? userCols?.steamId64 ?? null;
  const rawAccountId32 =
    playerCols.steamAccountId32 ?? userCols?.steamAccountId32 ?? null;
  const steamAccountId32 =
    rawAccountId32 ?? (steamId64 ? trySteamId64ToAccountId(steamId64) : null);
  const rawProfileUrl =
    playerCols.steamProfileUrl ?? userCols?.steamProfileUrl ?? null;
  const steamProfileUrl =
    rawProfileUrl ??
    (steamId64 && steamAccountId32 !== null
      ? buildCanonicalSteamProfileUrl(steamId64)
      : null);
  const steamPersonaName =
    playerCols.steamPersonaName ?? userCols?.steamPersonaName ?? null;
  const steamAvatarUrl =
    playerCols.steamAvatarUrl ?? userCols?.steamAvatarUrl ?? null;
  const dotaRankTier =
    playerCols.dotaRankTier ?? userCols?.dotaRankTier ?? null;
  const rawSyncedAt =
    playerCols.steamSyncedAt ?? userCols?.steamSyncedAt ?? null;
  const steamSyncedAt =
    rawSyncedAt instanceof Date
      ? rawSyncedAt.getTime()
      : typeof rawSyncedAt === "number"
        ? rawSyncedAt
        : null;

  return {
    steamId64,
    steamAccountId32,
    steamProfileUrl,
    steamPersonaName,
    steamAvatarUrl,
    dotaRankTier,
    steamSyncedAt,
    botLobbyReady: isPlayerReadyForBotLobby({ steamId64, steamAccountId32 }),
  };
}

/**
 * Parses a SteamID64, 32-bit AccountID, `/profiles/<id>` URL, or `/id/<vanity>` URL.
 */
export function parseSteamIdentifier(
  input: string,
): ParseSteamIdentifierResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Informe um SteamID64, AccountID ou URL do perfil Steam.",
    };
  }

  const normalizedUrlCandidate = /^(?:www\.)?steamcommunity\.com\//i.test(
    trimmed,
  )
    ? `https://${trimmed}`
    : trimmed;

  const profileMatch = normalizedUrlCandidate.match(STEAM_PROFILE_URL_REGEX);
  if (profileMatch) {
    const rawId = profileMatch[1] ?? "";
    const accountId = tryConvertSteamId64ToAccountId(rawId);
    if (accountId === null) {
      return {
        ok: false,
        error: "URL /profiles/ não contém um SteamID64 válido.",
      };
    }
    return {
      ok: true,
      parsed: {
        kind: "steamId64",
        steamId64: rawId,
        accountId,
      },
    };
  }

  const vanityMatch = normalizedUrlCandidate.match(STEAM_VANITY_URL_REGEX);
  if (vanityMatch) {
    const vanity = vanityMatch[1] ?? "";
    return {
      ok: true,
      parsed: {
        kind: "vanity",
        vanity,
      },
    };
  }

  if (/^\d+$/.test(trimmed)) {
    if (trimmed.length === 17) {
      const accountId = tryConvertSteamId64ToAccountId(trimmed);
      if (accountId !== null) {
        return {
          ok: true,
          parsed: {
            kind: "steamId64",
            steamId64: trimmed,
            accountId,
          },
        };
      }
      return {
        ok: false,
        error: "SteamID64 fora do intervalo válido para contas individuais.",
      };
    }

    const numericAccountId = Number(trimmed);
    if (
      Number.isSafeInteger(numericAccountId) &&
      numericAccountId >= MIN_ACCOUNT_ID &&
      numericAccountId <= MAX_ACCOUNT_ID
    ) {
      return {
        ok: true,
        parsed: {
          kind: "accountId",
          steamId64: accountIdToSteamId64(numericAccountId),
          accountId: numericAccountId,
        },
      };
    }

    return {
      ok: false,
      error: "AccountID deve estar entre 1 e 4294967295.",
    };
  }

  return {
    ok: false,
    error:
      "Identificador Steam inválido. Use SteamID64, AccountID ou URL steamcommunity.com/profiles/... ou /id/...",
  };
}

/**
 * Returns true when Steam profile data has never been synced or exceeds the 24h cache TTL.
 */
export function isSteamSyncStale(
  steamSyncedAt: Date | number | string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (steamSyncedAt === null || steamSyncedAt === undefined) {
    return true;
  }

  const syncedMs =
    steamSyncedAt instanceof Date
      ? steamSyncedAt.getTime()
      : typeof steamSyncedAt === "number"
        ? steamSyncedAt
        : Date.parse(steamSyncedAt);

  if (!Number.isFinite(syncedMs)) {
    return true;
  }

  return nowMs - syncedMs >= STEAM_SYNC_CACHE_TTL_MS;
}

/**
 * Formats an OpenDota `rank_tier` integer (e.g. `53` -> Legend 3, `80` -> Immortal).
 */
export function formatDotaRankTier(
  rankTier: number | null | undefined,
): FormattedDotaRank | null {
  if (
    rankTier === null ||
    rankTier === undefined ||
    !Number.isInteger(rankTier) ||
    rankTier <= 0
  ) {
    return null;
  }

  const tier = Math.floor(rankTier / 10);
  const star = rankTier % 10;
  const medalName = DOTA_RANK_MEDALS[tier];
  if (!medalName) {
    return null;
  }

  if (tier === 8) {
    if (star !== 0) {
      return null;
    }
    return {
      label: medalName,
      medalName,
      stars: null,
    };
  }

  if (star < 1 || star > 5) {
    return null;
  }

  return {
    label: `${medalName} ${star}`,
    medalName,
    stars: star,
  };
}
