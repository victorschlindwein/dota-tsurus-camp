import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  STEAM_ID64_OFFSET,
  STEAM_SYNC_CACHE_TTL_MS,
  accountIdToSteamId64,
  buildCanonicalSteamProfileUrl,
  formatDotaRankTier,
  isPlayerReadyForBotLobby,
  isSteamSyncStale,
  parseSteamIdentifier,
  resolveEffectivePlayerSteamFields,
  steamId64ToAccountId,
} from "./steam-utils.ts";
import {
  SteamServiceError,
  resolveAndFetchSteamProfile,
} from "./steam-resolver.ts";

describe("steam-utils conversions & parsing", () => {
  it("converts between SteamID64 and 32-bit AccountID symmetrically (including boundaries)", () => {
    const sampleAccountId = 86745912; // 76561198047011640
    const expectedSteamId64 = (
      STEAM_ID64_OFFSET + BigInt(sampleAccountId)
    ).toString();

    assert.equal(accountIdToSteamId64(sampleAccountId), expectedSteamId64);
    assert.equal(steamId64ToAccountId(expectedSteamId64), sampleAccountId);
    assert.equal(accountIdToSteamId64(1), "76561197960265729");
    assert.equal(steamId64ToAccountId("76561197960265729"), 1);
    assert.equal(accountIdToSteamId64(4294967295), "76561202255233023");
    assert.equal(steamId64ToAccountId("76561202255233023"), 4294967295);

    assert.throws(() => accountIdToSteamId64(0), RangeError);
    assert.throws(() => accountIdToSteamId64(4294967296), RangeError);
    assert.throws(() => steamId64ToAccountId("76561197960265728"), RangeError);
    assert.throws(() => steamId64ToAccountId("not-a-number"), RangeError);
  });

  it("parses SteamID64, AccountID, /profiles/ URL, and /id/ vanity URL (with and without https://)", () => {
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

    const profileNoSchemeRes = parseSteamIdentifier(
      "steamcommunity.com/profiles/76561198047011640?l=portuguese",
    );
    assert.equal(profileNoSchemeRes.ok, true);
    if (profileNoSchemeRes.ok) {
      assert.deepEqual(profileNoSchemeRes.parsed, {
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

    const vanityNoSchemeRes = parseSteamIdentifier(
      "www.steamcommunity.com/id/Miracle_One/?ref=camp",
    );
    assert.equal(vanityNoSchemeRes.ok, true);
    if (vanityNoSchemeRes.ok) {
      assert.deepEqual(vanityNoSchemeRes.parsed, {
        kind: "vanity",
        vanity: "Miracle_One",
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
      parseSteamIdentifier("steamcommunity.com/profiles/invalid").ok,
      false,
    );
    assert.equal(
      parseSteamIdentifier("https://example.com/id/someone").ok,
      false,
    );
  });

  it("builds canonical Steam profile URL and validates bot lobby readiness", () => {
    assert.equal(
      buildCanonicalSteamProfileUrl(" 76561198047011640 "),
      "https://steamcommunity.com/profiles/76561198047011640",
    );

    assert.equal(
      isPlayerReadyForBotLobby({
        steamId64: "76561198047011640",
        steamAccountId32: 86745912,
      }),
      true,
    );
    assert.equal(
      isPlayerReadyForBotLobby({
        steamId64: "76561198047011640",
        steamAccountId32: null,
      }),
      true,
    );
    assert.equal(
      isPlayerReadyForBotLobby({
        steamId64: "76561198047011640",
        steamAccountId32: 123456, // mismatched AccountID32
      }),
      false,
    );
    assert.equal(
      isPlayerReadyForBotLobby({
        steamId64: "76561198047011640",
        steamAccountId32: 86745912.5,
      }),
      false,
    );
    assert.equal(
      isPlayerReadyForBotLobby({
        steamId64: null,
        steamAccountId32: 86745912,
      }),
      false,
    );
    assert.equal(
      isPlayerReadyForBotLobby({
        steamId64: "12345",
        steamAccountId32: null,
      }),
      false,
    );
  });

  it("coalesces player and user Steam columns with player priority and computes botLobbyReady", () => {
    const coalescedFromUser = resolveEffectivePlayerSteamFields(
      { steamId64: null },
      {
        steamId64: "76561198047011640",
        steamAccountId32: null,
        steamProfileUrl: null,
        steamPersonaName: "UserNick",
        steamAvatarUrl: "https://avatars.steamstatic.com/u.jpg",
        dotaRankTier: 62,
        steamSyncedAt: new Date(1700000000000),
      },
    );
    assert.deepEqual(coalescedFromUser, {
      steamId64: "76561198047011640",
      steamAccountId32: 86745912,
      steamProfileUrl: "https://steamcommunity.com/profiles/76561198047011640",
      steamPersonaName: "UserNick",
      steamAvatarUrl: "https://avatars.steamstatic.com/u.jpg",
      dotaRankTier: 62,
      steamSyncedAt: 1700000000000,
      botLobbyReady: true,
    });

    const playerOverridesUser = resolveEffectivePlayerSteamFields(
      {
        steamId64: "76561197960265729",
        steamAccountId32: 1,
        steamProfileUrl:
          "https://steamcommunity.com/profiles/76561197960265729",
        steamPersonaName: "PlayerNick",
        steamAvatarUrl: null,
        dotaRankTier: 71,
        steamSyncedAt: 1700000005000,
      },
      {
        steamId64: "76561198047011640",
        steamPersonaName: "UserNick",
        steamAvatarUrl: "https://avatars.steamstatic.com/u.jpg",
      },
    );
    assert.equal(playerOverridesUser.steamId64, "76561197960265729");
    assert.equal(playerOverridesUser.steamAccountId32, 1);
    assert.equal(playerOverridesUser.steamPersonaName, "PlayerNick");
    assert.equal(playerOverridesUser.dotaRankTier, 71);
    assert.equal(playerOverridesUser.botLobbyReady, true);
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
                  profileurl: "https://steamcommunity.com/id/DendiBoss/",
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
              profileurl:
                "https://steamcommunity.com/profiles/76561198047011640/",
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
      steamAccountId32: 86745912,
      accountId: 86745912,
      steamProfileUrl: "https://steamcommunity.com/id/DendiBoss/",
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
      "steamcommunity.com/profiles/76561198047011640",
      { fetchImpl: fetchMock, steamApiKey: undefined },
    );

    assert.deepEqual(result, {
      steamId64: "76561198047011640",
      steamAccountId32: 86745912,
      accountId: 86745912,
      steamProfileUrl: "https://steamcommunity.com/profiles/76561198047011640",
      steamPersonaName: "OpenDotaPlayer",
      steamAvatarUrl: "https://avatars.steamstatic.com/opendota.jpg",
      dotaRankTier: 80,
    });
  });

  it("falls back to OpenDota /search without STEAM_WEB_API_KEY when Steam Community XML is unavailable", async () => {
    const requestedUrls: string[] = [];
    const fetchMock: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes("steamcommunity.com/id/DendiBoss/?xml=1")) {
        return new Response("<html>Too Many Requests</html>", {
          status: 429,
        });
      }
      if (url.includes("api.opendota.com/api/search?q=DendiBoss")) {
        return new Response(
          JSON.stringify([
            { account_id: 111111, personaname: "DendiBossFan" },
            { account_id: 86745912, personaname: "dendiboss" },
          ]),
          { status: 200 },
        );
      }
      if (url.includes("api.opendota.com/api/players/86745912")) {
        return new Response(
          JSON.stringify({
            rank_tier: 72,
            profile: {
              account_id: 86745912,
              personaname: "dendiboss",
              avatarfull: "https://avatars.steamstatic.com/dendi.jpg",
              profileurl:
                "https://steamcommunity.com/profiles/76561198047011640",
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not found", { status: 404 });
    };

    const result = await resolveAndFetchSteamProfile(
      "steamcommunity.com/id/DendiBoss",
      { fetchImpl: fetchMock, steamApiKey: undefined },
    );

    assert.deepEqual(result, {
      steamId64: "76561198047011640",
      steamAccountId32: 86745912,
      accountId: 86745912,
      steamProfileUrl: "https://steamcommunity.com/profiles/76561198047011640",
      steamPersonaName: "dendiboss",
      steamAvatarUrl: "https://avatars.steamstatic.com/dendi.jpg",
      dotaRankTier: 72,
    });
    assert.equal(requestedUrls[0]?.includes("?xml=1"), true);
    assert.equal(
      requestedUrls.some((url) => url.includes("api.opendota.com/api/search")),
      true,
    );
  });

  it("resolves /id/ vanity via Steam Community XML when STEAM_WEB_API_KEY is absent", async () => {
    const requestedUrls: string[] = [];
    const fetchMock: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      if (url === "https://steamcommunity.com/id/dizzysch/?xml=1") {
        return new Response(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><profile>\n\t<steamID64>76561198018300973</steamID64>\n\t<steamID><![CDATA[Dizzy]]></steamID>\n</profile>',
          { status: 200 },
        );
      }
      if (url.includes("api.opendota.com/api/players/58035245")) {
        return new Response(
          JSON.stringify({
            rank_tier: 45,
            profile: { account_id: 58035245, personaname: "Dizzy" },
          }),
          { status: 200 },
        );
      }
      return new Response("Not found", { status: 404 });
    };

    const result = await resolveAndFetchSteamProfile(
      "https://steamcommunity.com/id/dizzysch",
      { fetchImpl: fetchMock, steamApiKey: undefined },
    );

    assert.equal(result.steamId64, "76561198018300973");
    assert.equal(result.steamAccountId32, 58035245);
    assert.equal(result.steamPersonaName, "Dizzy");
    assert.equal(result.dotaRankTier, 45);
    assert.equal(
      requestedUrls.some((url) => url.includes("api.opendota.com/api/search")),
      false,
    );
  });

  it("throws VANITY_NOT_FOUND from Steam Community XML without calling OpenDota /search", async () => {
    const requestedUrls: string[] = [];
    const fetchMock: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes("?xml=1")) {
        return new Response(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><response><error><![CDATA[The specified profile could not be found.]]></error></response>',
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify([{ account_id: 999, personaname: "Ghost" }]),
        { status: 200 },
      );
    };

    await assert.rejects(
      () =>
        resolveAndFetchSteamProfile("https://steamcommunity.com/id/Ghost", {
          fetchImpl: fetchMock,
          steamApiKey: undefined,
        }),
      (error: unknown) =>
        error instanceof SteamServiceError && error.code === "VANITY_NOT_FOUND",
    );
    assert.deepEqual(requestedUrls, [
      "https://steamcommunity.com/id/Ghost/?xml=1",
    ]);
  });

  it("falls back to Steam Community XML when ResolveVanityURL is unavailable (with key)", async () => {
    const requestedUrls: string[] = [];
    const fetchMock: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes("ResolveVanityURL")) {
        throw new Error("network down");
      }
      if (url.includes("steamcommunity.com/id/DendiBoss/?xml=1")) {
        return new Response(
          "<profile><steamID64>76561198047011640</steamID64></profile>",
          { status: 200 },
        );
      }
      if (url.includes("api.opendota.com/api/players/86745912")) {
        return new Response(
          JSON.stringify({
            rank_tier: 61,
            profile: { account_id: 86745912, personaname: "Dendi" },
          }),
          { status: 200 },
        );
      }
      return new Response("Service Unavailable", { status: 503 });
    };

    const result = await resolveAndFetchSteamProfile(
      "https://steamcommunity.com/id/DendiBoss",
      { fetchImpl: fetchMock, steamApiKey: "test-key" },
    );

    assert.equal(result.steamId64, "76561198047011640");
    assert.equal(result.steamAccountId32, 86745912);
    assert.equal(result.dotaRankTier, 61);
    assert.equal(
      requestedUrls.some((url) => url.includes("api.opendota.com/api/search")),
      false,
    );
  });

  it("treats Steam Community XML without steamID64 (e.g. HTML page) as unavailable and falls back", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("?xml=1")) {
        return new Response("<html><body>Rate limited</body></html>", {
          status: 200,
        });
      }
      if (url.includes("api.opendota.com/api/search?q=SoloOne")) {
        return new Response(
          JSON.stringify([{ account_id: 86745912, personaname: "SoloOne" }]),
          { status: 200 },
        );
      }
      if (url.includes("api.opendota.com/api/players/86745912")) {
        return new Response(
          JSON.stringify({
            rank_tier: 33,
            profile: { personaname: "SoloOne" },
          }),
          { status: 200 },
        );
      }
      return new Response("Not found", { status: 404 });
    };

    const result = await resolveAndFetchSteamProfile(
      "https://steamcommunity.com/id/SoloOne",
      { fetchImpl: fetchMock, steamApiKey: undefined },
    );
    assert.equal(result.steamId64, "76561198047011640");
  });

  it("falls back to OpenDota /search when both ResolveVanityURL and Steam Community XML are unavailable", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("ResolveVanityURL")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      if (url.includes("?xml=1")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      if (url.includes("api.opendota.com/api/search?q=SoloVanity")) {
        return new Response(
          JSON.stringify([
            { account_id: 86745912, personaname: "DifferentNick" },
          ]),
          { status: 200 },
        );
      }
      if (url.includes("GetPlayerSummaries")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      if (url.includes("api.opendota.com/api/players/86745912")) {
        return new Response(
          JSON.stringify({
            rank_tier: 51,
            profile: {
              account_id: 86745912,
              personaname: "DifferentNick",
              avatarfull: "https://avatars.steamstatic.com/solo.jpg",
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not found", { status: 404 });
    };

    const result = await resolveAndFetchSteamProfile(
      "https://steamcommunity.com/id/SoloVanity",
      { fetchImpl: fetchMock, steamApiKey: "test-key" },
    );

    assert.equal(result.steamId64, "76561198047011640");
    assert.equal(result.steamAccountId32, 86745912);
    assert.equal(
      result.steamProfileUrl,
      "https://steamcommunity.com/profiles/76561198047011640",
    );
    assert.equal(result.dotaRankTier, 51);
  });

  it("throws VANITY_NOT_FOUND and VANITY_AMBIGUOUS on OpenDota /search edge cases (Steam XML unavailable)", async () => {
    const notFoundFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("?xml=1")) {
        return new Response("Bad Gateway", { status: 502 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    };

    await assert.rejects(
      () =>
        resolveAndFetchSteamProfile(
          "https://steamcommunity.com/id/Unknown999",
          {
            fetchImpl: notFoundFetch,
            steamApiKey: undefined,
          },
        ),
      (error: unknown) =>
        error instanceof SteamServiceError && error.code === "VANITY_NOT_FOUND",
    );

    const ambiguousFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("?xml=1")) {
        throw new Error("timeout");
      }
      return new Response(
        JSON.stringify([
          { account_id: 1001, personaname: "Dendi" },
          { account_id: 1002, personaname: "Dendi" },
        ]),
        { status: 200 },
      );
    };

    await assert.rejects(
      () =>
        resolveAndFetchSteamProfile("https://steamcommunity.com/id/Dendi", {
          fetchImpl: ambiguousFetch,
          steamApiKey: undefined,
        }),
      (error: unknown) =>
        error instanceof SteamServiceError && error.code === "VANITY_AMBIGUOUS",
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
      steamAccountId32: 86745912,
      accountId: 86745912,
      steamProfileUrl: "https://steamcommunity.com/profiles/76561198047011640",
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
