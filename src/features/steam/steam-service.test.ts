import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  STEAM_ID64_OFFSET,
  STEAM_SYNC_CACHE_TTL_MS,
  accountIdToSteamId64,
  formatDotaRankTier,
  isSteamSyncStale,
  parseSteamIdentifier,
  steamId64ToAccountId,
} from "./steam-utils.ts";
import {
  SteamServiceError,
  resolveAndFetchSteamProfile,
} from "./steam-resolver.ts";

describe("steam-utils conversions & parsing", () => {
  it("converts between SteamID64 and 32-bit AccountID symmetrically", () => {
    const sampleAccountId = 86745912; // 76561198047011640
    const expectedSteamId64 = (
      STEAM_ID64_OFFSET + BigInt(sampleAccountId)
    ).toString();

    assert.equal(accountIdToSteamId64(sampleAccountId), expectedSteamId64);
    assert.equal(steamId64ToAccountId(expectedSteamId64), sampleAccountId);
    assert.throws(() => accountIdToSteamId64(0), RangeError);
    assert.throws(() => accountIdToSteamId64(4294967296), RangeError);
    assert.throws(() => steamId64ToAccountId("76561197960265728"), RangeError);
    assert.throws(() => steamId64ToAccountId("not-a-number"), RangeError);
  });

  it("parses SteamID64, AccountID, /profiles/ URL, and /id/ vanity URL", () => {
    const steamId64Res = parseSteamIdentifier("  76561198047011640  ");
    assert.equal(steamId64Res.ok, true);
    if (steamId64Res.ok) {
      assert.deepEqual(steamId64Res.parsed, {
        kind: "steamId64",
        steamId64: "76561198047011640",
        accountId: 86745912,
      });
    }

    const accountIdRes = parseSteamIdentifier("86745912");
    assert.equal(accountIdRes.ok, true);
    if (accountIdRes.ok) {
      assert.deepEqual(accountIdRes.parsed, {
        kind: "accountId",
        steamId64: "76561198047011640",
        accountId: 86745912,
      });
    }

    const profileUrlRes = parseSteamIdentifier(
      "https://steamcommunity.com/profiles/76561198047011640/",
    );
    assert.equal(profileUrlRes.ok, true);
    if (profileUrlRes.ok) {
      assert.deepEqual(profileUrlRes.parsed, {
        kind: "steamId64",
        steamId64: "76561198047011640",
        accountId: 86745912,
      });
    }

    const vanityUrlRes = parseSteamIdentifier(
      "http://www.steamcommunity.com/id/DendiBoss/",
    );
    assert.equal(vanityUrlRes.ok, true);
    if (vanityUrlRes.ok) {
      assert.deepEqual(vanityUrlRes.parsed, {
        kind: "vanity",
        vanity: "DendiBoss",
      });
    }
  });

  it("rejects empty or invalid Steam identifiers", () => {
    assert.equal(parseSteamIdentifier("").ok, false);
    assert.equal(parseSteamIdentifier("   ").ok, false);
    assert.equal(parseSteamIdentifier("0").ok, false);
    assert.equal(parseSteamIdentifier("4294967296").ok, false);
    assert.equal(parseSteamIdentifier("76561197960265728").ok, false);
    assert.equal(
      parseSteamIdentifier("https://steamcommunity.com/profiles/invalid").ok,
      false,
    );
    assert.equal(
      parseSteamIdentifier("https://example.com/id/someone").ok,
      false,
    );
  });
});

describe("formatDotaRankTier", () => {
  it("formats standard medals, Immortal, and invalid/null values", () => {
    assert.deepEqual(formatDotaRankTier(53), {
      label: "Legend 3",
      medalName: "Legend",
      stars: 3,
    });
    assert.deepEqual(formatDotaRankTier(80), {
      label: "Immortal",
      medalName: "Immortal",
      stars: null,
    });
    assert.deepEqual(formatDotaRankTier(11), {
      label: "Herald 1",
      medalName: "Herald",
      stars: 1,
    });
    assert.equal(formatDotaRankTier(null), null);
    assert.equal(formatDotaRankTier(undefined), null);
    assert.equal(formatDotaRankTier(0), null);
    assert.equal(formatDotaRankTier(59), null);
    assert.equal(formatDotaRankTier(91), null);
  });
});

describe("isSteamSyncStale", () => {
  it("treats null as stale and checks 24h TTL accurately", () => {
    const nowMs = 1_700_000_000_000;
    assert.equal(isSteamSyncStale(null, nowMs), true);
    assert.equal(isSteamSyncStale(undefined, nowMs), true);

    assert.equal(
      isSteamSyncStale(new Date(nowMs - STEAM_SYNC_CACHE_TTL_MS + 1000), nowMs),
      false,
    );
    assert.equal(
      isSteamSyncStale(new Date(nowMs - STEAM_SYNC_CACHE_TTL_MS), nowMs),
      true,
    );
    assert.equal(
      isSteamSyncStale(nowMs - STEAM_SYNC_CACHE_TTL_MS - 1, nowMs),
      true,
    );
  });
});

describe("resolveAndFetchSteamProfile", () => {
  it("combines authoritative Steam Web API profile with OpenDota rank_tier", async () => {
    const requestedUrls: string[] = [];
    const fetchMock: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);

      if (url.includes("ResolveVanityURL")) {
        return new Response(
          JSON.stringify({
            response: { success: 1, steamid: "76561198047011640" },
          }),
          { status: 200 },
        );
      }
      if (url.includes("GetPlayerSummaries")) {
        return new Response(
          JSON.stringify({
            response: {
              players: [
                {
                  steamid: "76561198047011640",
                  personaname: "SteamOfficialNick",
                  avatarfull: "https://avatars.steamstatic.com/official.jpg",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("api.opendota.com/api/players/86745912")) {
        return new Response(
          JSON.stringify({
            rank_tier: 53,
            profile: {
              account_id: 86745912,
              personaname: "OpenDotaStaleNick",
              avatarfull: "https://avatars.steamstatic.com/stale.jpg",
            },
          }),
          { status: 200 },
        );
      }

      return new Response("Not found", { status: 404 });
    };

    const result = await resolveAndFetchSteamProfile(
      "https://steamcommunity.com/id/DendiBoss",
      { fetchImpl: fetchMock, steamApiKey: "test-key" },
    );

    assert.deepEqual(result, {
      steamId64: "76561198047011640",
      accountId: 86745912,
      steamPersonaName: "SteamOfficialNick",
      steamAvatarUrl: "https://avatars.steamstatic.com/official.jpg",
      dotaRankTier: 53,
    });
    assert.equal(requestedUrls.length, 3);
  });

  it("falls back gracefully to OpenDota when STEAM_WEB_API_KEY is absent", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      assert.equal(url.includes("api.opendota.com/api/players/86745912"), true);
      return new Response(
        JSON.stringify({
          rank_tier: 80,
          profile: {
            account_id: 86745912,
            personaname: "OpenDotaPlayer",
            avatarfull: "https://avatars.steamstatic.com/opendota.jpg",
          },
        }),
        { status: 200 },
      );
    };

    const result = await resolveAndFetchSteamProfile(
      "https://steamcommunity.com/profiles/76561198047011640",
      { fetchImpl: fetchMock, steamApiKey: undefined },
    );

    assert.deepEqual(result, {
      steamId64: "76561198047011640",
      accountId: 86745912,
      steamPersonaName: "OpenDotaPlayer",
      steamAvatarUrl: "https://avatars.steamstatic.com/opendota.jpg",
      dotaRankTier: 80,
    });
  });

  it("throws VANITY_REQUIRES_API_KEY for /id/ URL when STEAM_WEB_API_KEY is absent", async () => {
    await assert.rejects(
      () =>
        resolveAndFetchSteamProfile("https://steamcommunity.com/id/DendiBoss", {
          steamApiKey: undefined,
        }),
      (error: unknown) =>
        error instanceof SteamServiceError &&
        error.code === "VANITY_REQUIRES_API_KEY",
    );
  });

  it("keeps Steam persona/avatar with dotaRankTier=null when OpenDota fails", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("GetPlayerSummaries")) {
        return new Response(
          JSON.stringify({
            response: {
              players: [
                {
                  steamid: "76561198047011640",
                  personaname: "OnlySteam",
                  avatarfull: "https://avatars.steamstatic.com/only-steam.jpg",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      throw new Error("OpenDota timeout");
    };

    const result = await resolveAndFetchSteamProfile("86745912", {
      fetchImpl: fetchMock,
      steamApiKey: "test-key",
    });

    assert.deepEqual(result, {
      steamId64: "76561198047011640",
      accountId: 86745912,
      steamPersonaName: "OnlySteam",
      steamAvatarUrl: "https://avatars.steamstatic.com/only-steam.jpg",
      dotaRankTier: null,
    });
  });

  it("throws SteamServiceError when both Steam Web API and OpenDota fail", async () => {
    const fetchMock: typeof fetch = async () => {
      return new Response("Upstream down", { status: 503 });
    };

    await assert.rejects(
      () =>
        resolveAndFetchSteamProfile("76561198047011640", {
          fetchImpl: fetchMock,
          steamApiKey: "test-key",
        }),
      (error: unknown) =>
        error instanceof SteamServiceError &&
        error.code === "UPSTREAM_UNAVAILABLE",
    );
  });
});
