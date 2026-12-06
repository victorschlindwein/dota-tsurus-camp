import {
  accountIdToSteamId64,
  buildCanonicalSteamProfileUrl,
  formatDotaRankTier,
  parseSteamIdentifier,
  steamId64ToAccountId,
  trySteamId64ToAccountId,
} from "./steam-utils.ts";

export type SteamServiceErrorCode =
  | "INVALID_IDENTIFIER"
  | "VANITY_REQUIRES_API_KEY"
  | "VANITY_NOT_FOUND"
  | "VANITY_AMBIGUOUS"
  | "PROFILE_NOT_FOUND"
  | "UPSTREAM_UNAVAILABLE";

export class SteamServiceError extends Error {
  readonly code: SteamServiceErrorCode;

  constructor(code: SteamServiceErrorCode, message: string) {
    super(message);
    this.name = "SteamServiceError";
    this.code = code;
  }
}

export interface SteamProfileResult {
  steamId64: string;
  steamAccountId32: number;
  accountId: number;
  steamProfileUrl: string;
  steamPersonaName: string | null;
  steamAvatarUrl: string | null;
  dotaRankTier: number | null;
}

export interface SteamResolverDeps {
  fetchImpl?: typeof fetch;
  steamApiKey?: string;
  timeoutMs?: number;
}

interface ResolveVanityResponse {
  response?: {
    success?: number;
    steamid?: string;
    message?: string;
  };
}

interface SteamPlayerSummariesResponse {
  response?: {
    players?: Array<{
      steamid?: string;
      personaname?: string;
      avatarfull?: string;
      profileurl?: string;
    }>;
  };
}

interface OpenDotaPlayerResponse {
  rank_tier?: number | null;
  profile?: {
    account_id?: number;
    personaname?: string;
    avatarfull?: string;
    profileurl?: string;
  } | null;
}

interface OpenDotaSearchItem {
  account_id?: number;
  personaname?: string;
  avatarfull?: string;
  similarity?: number;
}

type SteamSummaryFetchResult =
  | {
      ok: true;
      personaName: string | null;
      avatarUrl: string | null;
      profileUrl: string | null;
    }
  | { ok: false; reason: "NOT_FOUND" | "UPSTREAM_ERROR" };

type OpenDotaFetchResult =
  | {
      ok: true;
      personaName: string | null;
      avatarUrl: string | null;
      profileUrl: string | null;
      dotaRankTier: number | null;
      hasProfile: boolean;
    }
  | { ok: false; reason: "NOT_FOUND" | "UPSTREAM_ERROR" };

function normalizeOptionalText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function resolveVanityUrl(
  vanity: string,
  steamApiKey: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ steamId64: string; accountId: number }> {
  const url = `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(
    steamApiKey,
  )}&vanityurl=${encodeURIComponent(vanity)}`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      "Falha ao conectar na Steam Web API para resolver a URL personalizada.",
    );
  }

  if (!response.ok) {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      `Steam Web API retornou HTTP ${response.status} ao resolver URL personalizada.`,
    );
  }

  let data: ResolveVanityResponse;
  try {
    data = (await response.json()) as ResolveVanityResponse;
  } catch {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      "Resposta inválida da Steam Web API ao resolver URL personalizada.",
    );
  }

  if (data.response?.success !== 1 || !data.response.steamid) {
    throw new SteamServiceError(
      "VANITY_NOT_FOUND",
      "Perfil Steam não encontrado para a URL personalizada informada.",
    );
  }

  try {
    const steamId64 = data.response.steamid.trim();
    const accountId = steamId64ToAccountId(steamId64);
    return { steamId64, accountId };
  } catch {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      "Steam Web API retornou um SteamID64 inválido.",
    );
  }
}

const STEAM_XML_STEAM_ID64_PATTERN = /<steamID64>\s*(\d{17})\s*<\/steamID64>/i;
const STEAM_XML_ERROR_PATTERN = /<error>([\s\S]*?)<\/error>/i;

/**
 * Resolves a vanity URL through the public Steam Community XML endpoint
 * (`/id/<vanity>/?xml=1`), which requires no API key and matches the vanity
 * itself (unlike OpenDota /search, which matches persona names).
 */
export async function resolveVanityViaSteamCommunityXml(
  vanity: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ steamId64: string; accountId: number }> {
  const url = `https://steamcommunity.com/id/${encodeURIComponent(
    vanity,
  )}/?xml=1`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      "Falha ao conectar na Steam Community para resolver a URL personalizada.",
    );
  }

  if (!response.ok) {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      `Steam Community retornou HTTP ${response.status} ao resolver URL personalizada.`,
    );
  }

  let body: string;
  try {
    body = await response.text();
  } catch {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      "Resposta inválida da Steam Community ao resolver URL personalizada.",
    );
  }

  const idMatch = STEAM_XML_STEAM_ID64_PATTERN.exec(body);
  if (idMatch) {
    const steamId64 = idMatch[1]!;
    const accountId = trySteamId64ToAccountId(steamId64);
    if (accountId === null) {
      throw new SteamServiceError(
        "UPSTREAM_UNAVAILABLE",
        "Steam Community retornou um SteamID64 inválido.",
      );
    }
    return { steamId64, accountId };
  }

  const errorMatch = STEAM_XML_ERROR_PATTERN.exec(body);
  if (errorMatch && /could not be found/i.test(errorMatch[1] ?? "")) {
    throw new SteamServiceError(
      "VANITY_NOT_FOUND",
      "Perfil Steam não encontrado para a URL personalizada informada. Confira a URL ou informe seu SteamID64, AccountID32 ou URL /profiles/...",
    );
  }

  // Unrecognized body (e.g. rate-limit HTML page): treat as transient.
  throw new SteamServiceError(
    "UPSTREAM_UNAVAILABLE",
    "Resposta inesperada da Steam Community ao resolver URL personalizada.",
  );
}

async function resolveVanityViaOpenDotaSearch(
  vanity: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ steamId64: string; accountId: number }> {
  const url = `https://api.opendota.com/api/search?q=${encodeURIComponent(
    vanity,
  )}`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      "Falha ao conectar na OpenDota API para resolver a URL personalizada. Informe seu SteamID64, AccountID32 ou URL /profiles/...",
    );
  }

  if (!response.ok) {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      `OpenDota API retornou HTTP ${response.status} ao buscar a URL personalizada. Informe seu SteamID64, AccountID32 ou URL /profiles/...`,
    );
  }

  let rawData: unknown;
  try {
    rawData = await response.json();
  } catch {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      "Resposta inválida da OpenDota API ao buscar a URL personalizada.",
    );
  }

  if (!Array.isArray(rawData)) {
    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      "Formato inesperado da OpenDota API ao buscar a URL personalizada.",
    );
  }

  const byAccountId = new Map<
    number,
    { accountId: number; personaName: string | null }
  >();
  for (const entry of rawData as OpenDotaSearchItem[]) {
    if (
      typeof entry?.account_id === "number" &&
      Number.isInteger(entry.account_id) &&
      entry.account_id >= 1 &&
      entry.account_id <= 4294967295
    ) {
      if (!byAccountId.has(entry.account_id)) {
        byAccountId.set(entry.account_id, {
          accountId: entry.account_id,
          personaName: normalizeOptionalText(entry.personaname),
        });
      }
    }
  }

  const candidates = Array.from(byAccountId.values());
  if (candidates.length === 0) {
    throw new SteamServiceError(
      "VANITY_NOT_FOUND",
      "Steam indisponível e nenhum perfil encontrado na OpenDota para a URL personalizada informada. Informe seu SteamID64, AccountID32 ou URL /profiles/...",
    );
  }

  if (candidates.length === 1) {
    const unique = candidates[0]!;
    return {
      accountId: unique.accountId,
      steamId64: accountIdToSteamId64(unique.accountId),
    };
  }

  const targetLower = vanity.toLowerCase();
  const exactMatches = candidates.filter(
    (item) => item.personaName?.toLowerCase() === targetLower,
  );

  if (exactMatches.length === 1) {
    const match = exactMatches[0]!;
    return {
      accountId: match.accountId,
      steamId64: accountIdToSteamId64(match.accountId),
    };
  }

  throw new SteamServiceError(
    "VANITY_AMBIGUOUS",
    "Steam indisponível e múltiplos perfis na OpenDota correspondem à URL personalizada informada. Informe seu SteamID64, AccountID32 ou URL /profiles/...",
  );
}

async function fetchSteamPlayerSummary(
  steamId64: string,
  steamApiKey: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<SteamSummaryFetchResult> {
  const url = `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(
    steamApiKey,
  )}&steamids=${encodeURIComponent(steamId64)}`;

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return { ok: false, reason: "UPSTREAM_ERROR" };
    }

    const data = (await response.json()) as SteamPlayerSummariesResponse;
    const player = data.response?.players?.[0];
    if (!player) {
      return { ok: false, reason: "NOT_FOUND" };
    }

    return {
      ok: true,
      personaName: normalizeOptionalText(player.personaname),
      avatarUrl: normalizeOptionalText(player.avatarfull),
      profileUrl: normalizeOptionalText(player.profileurl),
    };
  } catch {
    return { ok: false, reason: "UPSTREAM_ERROR" };
  }
}

async function fetchOpenDotaPlayer(
  accountId: number,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<OpenDotaFetchResult> {
  const url = `https://api.opendota.com/api/players/${accountId}`;

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status === 404) {
      return { ok: false, reason: "NOT_FOUND" };
    }
    if (!response.ok) {
      return { ok: false, reason: "UPSTREAM_ERROR" };
    }

    const data = (await response.json()) as OpenDotaPlayerResponse;
    const personaName = normalizeOptionalText(data.profile?.personaname);
    const avatarUrl = normalizeOptionalText(data.profile?.avatarfull);
    const profileUrl = normalizeOptionalText(data.profile?.profileurl);
    const formattedRank = formatDotaRankTier(data.rank_tier);
    const dotaRankTier = formattedRank ? (data.rank_tier ?? null) : null;
    const hasProfile = Boolean(
      data.profile && (personaName || avatarUrl || profileUrl),
    );

    if (!hasProfile && dotaRankTier === null) {
      return { ok: false, reason: "NOT_FOUND" };
    }

    return {
      ok: true,
      personaName,
      avatarUrl,
      profileUrl,
      dotaRankTier,
      hasProfile,
    };
  } catch {
    return { ok: false, reason: "UPSTREAM_ERROR" };
  }
}

function isUpstreamUnavailable(error: unknown): boolean {
  return (
    error instanceof SteamServiceError && error.code === "UPSTREAM_UNAVAILABLE"
  );
}

/**
 * Vanity resolution chain. Each step only falls through to the next on
 * `UPSTREAM_UNAVAILABLE`:
 * - with key: Steam ResolveVanityURL -> Steam Community XML -> OpenDota /search
 * - without key: Steam Community XML -> OpenDota /search
 *
 * A `VANITY_NOT_FOUND` from Steam (API or XML) is authoritative and is NOT
 * retried on OpenDota /search: that endpoint matches persona names, so it
 * could bind a different player who happens to use the vanity as nickname.
 */
async function resolveVanity(
  vanity: string,
  steamApiKey: string | undefined,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ steamId64: string; accountId: number }> {
  if (steamApiKey) {
    try {
      return await resolveVanityUrl(vanity, steamApiKey, fetchImpl, timeoutMs);
    } catch (error) {
      if (!isUpstreamUnavailable(error)) {
        throw error;
      }
    }
  }

  try {
    return await resolveVanityViaSteamCommunityXml(
      vanity,
      fetchImpl,
      timeoutMs,
    );
  } catch (error) {
    if (!isUpstreamUnavailable(error)) {
      throw error;
    }
  }

  return resolveVanityViaOpenDotaSearch(vanity, fetchImpl, timeoutMs);
}

/**
 * Resolves a Steam identifier and fetches persona name, avatar, profile URL,
 * and Dota 2 rank tier from Steam Web API (when configured) and OpenDota with graceful fallback.
 */
export async function resolveAndFetchSteamProfile(
  input: string,
  deps?: SteamResolverDeps,
): Promise<SteamProfileResult> {
  const parsedResult = parseSteamIdentifier(input);
  if (!parsedResult.ok) {
    throw new SteamServiceError("INVALID_IDENTIFIER", parsedResult.error);
  }

  const rawApiKey =
    deps && "steamApiKey" in deps
      ? deps.steamApiKey
      : process.env.STEAM_WEB_API_KEY;
  const steamApiKey = normalizeOptionalText(rawApiKey) ?? undefined;
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? 5000;

  let steamId64: string;
  let accountId: number;

  if (parsedResult.parsed.kind === "vanity") {
    const resolved = await resolveVanity(
      parsedResult.parsed.vanity,
      steamApiKey,
      fetchImpl,
      timeoutMs,
    );
    steamId64 = resolved.steamId64;
    accountId = resolved.accountId;
  } else {
    steamId64 = parsedResult.parsed.steamId64;
    accountId = parsedResult.parsed.accountId;
  }

  const [openDotaResult, steamResult] = await Promise.all([
    fetchOpenDotaPlayer(accountId, fetchImpl, timeoutMs),
    steamApiKey
      ? fetchSteamPlayerSummary(steamId64, steamApiKey, fetchImpl, timeoutMs)
      : Promise.resolve<SteamSummaryFetchResult | null>(null),
  ]);

  const steamSucceeded = steamResult?.ok === true;
  const openDotaSucceeded = openDotaResult.ok === true;

  if (!steamSucceeded && !openDotaSucceeded) {
    if (
      (steamResult?.ok === false && steamResult.reason === "NOT_FOUND") ||
      (openDotaResult.ok === false && openDotaResult.reason === "NOT_FOUND")
    ) {
      const anyUpstreamError =
        steamResult?.reason === "UPSTREAM_ERROR" ||
        openDotaResult.reason === "UPSTREAM_ERROR";
      if (!anyUpstreamError) {
        throw new SteamServiceError(
          "PROFILE_NOT_FOUND",
          "Perfil Steam/Dota 2 não encontrado para o identificador informado.",
        );
      }
    }

    throw new SteamServiceError(
      "UPSTREAM_UNAVAILABLE",
      "Não foi possível obter os dados da Steam ou OpenDota no momento.",
    );
  }

  const steamPersonaName =
    (steamSucceeded ? steamResult.personaName : null) ??
    (openDotaSucceeded ? openDotaResult.personaName : null);

  const steamAvatarUrl =
    (steamSucceeded ? steamResult.avatarUrl : null) ??
    (openDotaSucceeded ? openDotaResult.avatarUrl : null);

  const steamProfileUrl =
    (steamSucceeded ? steamResult.profileUrl : null) ??
    (openDotaSucceeded ? openDotaResult.profileUrl : null) ??
    buildCanonicalSteamProfileUrl(steamId64);

  const dotaRankTier = openDotaSucceeded ? openDotaResult.dotaRankTier : null;

  return {
    steamId64,
    steamAccountId32: accountId,
    accountId,
    steamProfileUrl,
    steamPersonaName,
    steamAvatarUrl,
    dotaRankTier,
  };
}
