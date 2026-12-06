import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  adminPlayerUpdateSchema,
  canUseCachedSteamProfile,
  evaluateAdminAccess,
  handleAdminPlayerSteamDelete,
  handleAdminPlayerSteamPost,
  planAdminPlayerSteamSync,
  planUserSteamSync,
  planUserToPlayerSteamPropagation,
  steamSyncBodySchema,
  toSteamPersistenceFields,
  toSteamSyncProfileDTO,
} from "./player-steam-sync-core.ts";
import {
  createPlayerSchema,
  updatePlayerSchema,
} from "../roster/roster-schemas.ts";
import type { AdminPlayerDTO } from "../../types/domain.ts";

describe("player-steam-sync-core: bidirectional user <-> player planning", () => {
  it("propagates user Steam to linked players and claims unlinked matching players without violating tournament uniqueness", () => {
    const plan = planUserSteamSync({
      userId: "user-1",
      targetSteamId64: "76561198047011640",
      hasUserConflict: false,
      linkedPlayers: [
        { id: "p-t1", tournamentId: "tour-1" },
        { id: "p-t2", tournamentId: "tour-2" },
      ],
      conflictingTournamentIdsForLinkedPlayers: new Set(),
      unlinkedMatchingPlayers: [
        // tour-1 already has linked player p-t1, so must NOT claim another player in tour-1
        { id: "p-t1-dup", tournamentId: "tour-1" },
        // tour-3 has no linked player for user-1, so claim p-t3
        { id: "p-t3", tournamentId: "tour-3" },
      ],
    });

    assert.equal(plan.ok, true);
    if (plan.ok) {
      assert.deepEqual(plan.updateLinkedPlayerIds, ["p-t1", "p-t2"]);
      assert.deepEqual(plan.autoLinkPlayerIds, ["p-t3"]);
      assert.deepEqual(plan.affectedTournamentIds, [
        "tour-1",
        "tour-2",
        "tour-3",
      ]);
      assert.deepEqual(plan.syncedPlayerIds, ["p-t1", "p-t2", "p-t3"]);
    }
  });

  it("rejects user Steam sync with 409 on user conflict or same-tournament player conflict", () => {
    const userConflict = planUserSteamSync({
      userId: "user-1",
      targetSteamId64: "76561198047011640",
      hasUserConflict: true,
      linkedPlayers: [],
      conflictingTournamentIdsForLinkedPlayers: new Set(),
      unlinkedMatchingPlayers: [],
    });
    assert.equal(userConflict.ok, false);
    if (!userConflict.ok) {
      assert.equal(userConflict.status, 409);
      assert.equal(userConflict.code, "STEAM_CONFLICT");
    }

    const tournamentConflict = planUserSteamSync({
      userId: "user-1",
      targetSteamId64: "76561198047011640",
      hasUserConflict: false,
      linkedPlayers: [{ id: "p-t1", tournamentId: "tour-1" }],
      conflictingTournamentIdsForLinkedPlayers: new Set(["tour-1"]),
      unlinkedMatchingPlayers: [],
    });
    assert.equal(tournamentConflict.ok, false);
    if (!tournamentConflict.ok) {
      assert.equal(tournamentConflict.status, 409);
      assert.equal(tournamentConflict.code, "STEAM_CONFLICT");
    }
  });

  it("plans admin player Steam sync: claims matching user, updates linked user, and blocks cross-user conflicts", () => {
    // 1. Unlinked player + matching user not yet linked in this tournament -> auto-claim user
    const claimPlan = planAdminPlayerSteamSync({
      player: { id: "p-1", tournamentId: "t-1", userId: null },
      hasTournamentSteamConflict: false,
      matchedUserBySteam: { id: "u-9", alreadyLinkedInTournament: false },
    });
    assert.deepEqual(claimPlan, {
      ok: true,
      nextPlayerUserId: "u-9",
      updateUserId: "u-9",
    });

    // 2. Unlinked player + matching user already linked to another player in same tournament -> keep player.userId null, still update user metadata
    const noDoubleUserPlan = planAdminPlayerSteamSync({
      player: { id: "p-2", tournamentId: "t-1", userId: null },
      hasTournamentSteamConflict: false,
      matchedUserBySteam: { id: "u-9", alreadyLinkedInTournament: true },
    });
    assert.deepEqual(noDoubleUserPlan, {
      ok: true,
      nextPlayerUserId: null,
      updateUserId: "u-9",
    });

    // 3. Player linked to user A, but Steam belongs to user B -> 409 conflict
    const crossUserConflict = planAdminPlayerSteamSync({
      player: { id: "p-3", tournamentId: "t-1", userId: "u-1" },
      hasTournamentSteamConflict: false,
      matchedUserBySteam: { id: "u-2", alreadyLinkedInTournament: false },
    });
    assert.equal(crossUserConflict.ok, false);
    if (!crossUserConflict.ok) {
      assert.equal(crossUserConflict.status, 409);
    }

    // 4. Player linked to user A, no user owns target Steam yet -> updates user A too
    const updateLinkedUserPlan = planAdminPlayerSteamSync({
      player: { id: "p-4", tournamentId: "t-1", userId: "u-1" },
      hasTournamentSteamConflict: false,
      matchedUserBySteam: null,
    });
    assert.deepEqual(updateLinkedUserPlan, {
      ok: true,
      nextPlayerUserId: "u-1",
      updateUserId: "u-1",
    });
  });

  it("plans manual user <-> player link Steam propagation and rejects mismatched SteamID64", () => {
    assert.deepEqual(
      planUserToPlayerSteamPropagation({
        userSteamId64: "76561198047011640",
        playerSteamId64: null,
        hasOtherPlayerWithUserSteamInTournament: false,
        hasOtherUserWithPlayerSteam: false,
      }),
      { ok: true, direction: "USER_TO_PLAYER" },
    );

    assert.deepEqual(
      planUserToPlayerSteamPropagation({
        userSteamId64: null,
        playerSteamId64: "76561198047011640",
        hasOtherPlayerWithUserSteamInTournament: false,
        hasOtherUserWithPlayerSteam: false,
      }),
      { ok: true, direction: "PLAYER_TO_USER" },
    );

    assert.deepEqual(
      planUserToPlayerSteamPropagation({
        userSteamId64: "76561198047011640",
        playerSteamId64: "76561198047011640",
        hasOtherPlayerWithUserSteamInTournament: false,
        hasOtherUserWithPlayerSteam: false,
      }),
      { ok: true, direction: "NONE" },
    );

    const mismatch = planUserToPlayerSteamPropagation({
      userSteamId64: "76561198047011640",
      playerSteamId64: "76561197960265729",
      hasOtherPlayerWithUserSteamInTournament: false,
      hasOtherUserWithPlayerSteam: false,
    });
    assert.equal(mismatch.ok, false);
  });
});

describe("player-steam-sync-core: RBAC enforcement (401/403/200)", () => {
  const sampleAdminPlayer: AdminPlayerDTO = {
    id: "player-1",
    tournamentId: "tour-1",
    tournamentSlug: "tsurus-cup-01",
    tournamentName: "Tsurus Cup 01",
    tournamentStatus: "DRAFT_PENDING",
    userId: null,
    linkedUsername: null,
    linkedDisplayName: null,
    nickname: "Dendi",
    mmr: 6500,
    rankLabel: "Immortal",
    roles: ["POS_2"],
    status: "AVAILABLE",
    teamId: null,
    teamName: null,
    teamTag: null,
    isCaptain: false,
    draftSlot: null,
    steamId64: "76561198047011640",
    steamAccountId32: 86745912,
    steamProfileUrl: "https://steamcommunity.com/profiles/76561198047011640",
    steamPersonaName: "Dendi",
    steamAvatarUrl: null,
    dotaRankTier: 80,
    steamSyncedAt: 1700000000000,
    botLobbyReady: true,
    createdAt: 1700000000000,
  };

  it("blocks anonymous callers with 401 and non-admin callers (MEMBER/CAPTAIN) with 403 without executing mutations", async () => {
    assert.equal(evaluateAdminAccess(null).ok, false);
    const memberGuard = evaluateAdminAccess({
      userId: "u-member",
      role: "MEMBER",
    });
    assert.equal(memberGuard.ok, false);
    if (!memberGuard.ok) {
      assert.equal(memberGuard.status, 403);
    }

    let syncCalled = false;
    let unlinkCalled = false;

    // Anonymous POST -> 401
    const anonPost = await handleAdminPlayerSteamPost(
      "player-1",
      { identifier: "86745912" },
      {
        getSession: async () => null,
        syncSteamForAdminPlayer: async () => {
          syncCalled = true;
          return { ok: true, cached: false, player: sampleAdminPlayer };
        },
      },
    );
    assert.equal(anonPost.status, 401);
    assert.equal(syncCalled, false);

    // Non-admin MEMBER POST -> 403
    const memberPost = await handleAdminPlayerSteamPost(
      "player-1",
      { identifier: "86745912" },
      {
        getSession: async () => ({ userId: "u-member", role: "MEMBER" }),
        syncSteamForAdminPlayer: async () => {
          syncCalled = true;
          return { ok: true, cached: false, player: sampleAdminPlayer };
        },
      },
    );
    assert.equal(memberPost.status, 403);
    assert.equal(memberPost.body.code, "FORBIDDEN");
    assert.equal(syncCalled, false);

    // Non-admin CAPTAIN DELETE -> 403
    const captainDelete = await handleAdminPlayerSteamDelete("player-1", {
      getSession: async () => ({ userId: "u-cap", role: "CAPTAIN" }),
      unlinkSteamForAdminPlayer: async () => {
        unlinkCalled = true;
        return { ok: true, player: sampleAdminPlayer };
      },
    });
    assert.equal(captainDelete.status, 403);
    assert.equal(captainDelete.body.code, "FORBIDDEN");
    assert.equal(unlinkCalled, false);
  });

  it("allows ADMIN callers to sync/unlink Steam and propagates service status codes", async () => {
    const okPost = await handleAdminPlayerSteamPost(
      "player-1",
      { identifier: "86745912" },
      {
        getSession: async () => ({ userId: "u-admin", role: "ADMIN" }),
        syncSteamForAdminPlayer: async () => ({
          ok: true,
          cached: false,
          player: sampleAdminPlayer,
        }),
      },
    );
    assert.equal(okPost.status, 200);
    assert.equal(okPost.body.ok, true);

    const conflictPost = await handleAdminPlayerSteamPost(
      "player-1",
      { identifier: "86745912" },
      {
        getSession: async () => ({ userId: "u-admin", role: "ADMIN" }),
        syncSteamForAdminPlayer: async () => ({
          ok: false,
          status: 409,
          code: "STEAM_CONFLICT",
          error: "Conflito",
        }),
      },
    );
    assert.equal(conflictPost.status, 409);

    const okDelete = await handleAdminPlayerSteamDelete("player-1", {
      getSession: async () => ({ userId: "u-admin", role: "ADMIN" }),
      unlinkSteamForAdminPlayer: async () => ({
        ok: true,
        player: {
          ...sampleAdminPlayer,
          steamId64: null,
          steamAccountId32: null,
          steamProfileUrl: null,
          botLobbyReady: false,
        },
      }),
    });
    assert.equal(okDelete.status, 200);
    assert.equal(okDelete.body.ok, true);
  });
});

describe("player-steam-sync-core: DTO helpers, cache checks & schemas", () => {
  it("converts SteamProfileResult into persistence fields and SteamSyncProfileDTO", () => {
    const syncedAt = new Date(1700000000000);
    const fields = toSteamPersistenceFields(
      {
        steamId64: "76561198047011640",
        steamAccountId32: 86745912,
        accountId: 86745912,
        steamProfileUrl:
          "https://steamcommunity.com/profiles/76561198047011640",
        steamPersonaName: "Dendi",
        steamAvatarUrl: "https://avatars.steamstatic.com/dendi.jpg",
        dotaRankTier: 80,
      },
      syncedAt,
    );
    const dto = toSteamSyncProfileDTO(fields);
    assert.deepEqual(dto, {
      steamId64: "76561198047011640",
      steamAccountId32: 86745912,
      steamProfileUrl: "https://steamcommunity.com/profiles/76561198047011640",
      steamPersonaName: "Dendi",
      steamAvatarUrl: "https://avatars.steamstatic.com/dendi.jpg",
      dotaRankTier: 80,
      steamSyncedAt: 1700000000000,
      botLobbyReady: true,
    });
  });

  it("validates cache reuse logic correctly", () => {
    const nowMs = 1_700_000_000_000;
    assert.equal(
      canUseCachedSteamProfile({
        currentSteamId64: "76561198047011640",
        currentSteamSyncedAt: new Date(nowMs - 1000),
        requestedIdentifier: "86745912",
        nowMs,
      }),
      true,
    );
    assert.equal(
      canUseCachedSteamProfile({
        currentSteamId64: "76561198047011640",
        currentSteamSyncedAt: new Date(nowMs - 1000),
        requestedIdentifier: "86745912",
        forceRefresh: true,
        nowMs,
      }),
      false,
    );
    assert.equal(
      canUseCachedSteamProfile({
        currentSteamId64: "76561198047011640",
        currentSteamSyncedAt: new Date(nowMs - 1000),
        requestedIdentifier: "steamcommunity.com/id/DendiBoss",
        nowMs,
      }),
      false,
    );
  });

  it("validates adminPlayerUpdateSchema, steamSyncBodySchema, and roster steam schemas", () => {
    assert.equal(steamSyncBodySchema.safeParse({}).success, true);
    assert.equal(
      steamSyncBodySchema.safeParse({ identifier: "   " }).success,
      false,
    );

    const patchParsed = adminPlayerUpdateSchema.safeParse({
      nickname: "  MidOne  ",
      mmr: "7200",
      roles: ["POS_2", "POS_1"],
      steamIdentifier: "  ",
      userId: "",
    });
    assert.equal(patchParsed.success, true);
    if (patchParsed.success) {
      assert.equal(patchParsed.data.nickname, "MidOne");
      assert.equal(patchParsed.data.mmr, 7200);
      assert.deepEqual(patchParsed.data.roles, ["POS_1", "POS_2"]);
      assert.equal(patchParsed.data.steamIdentifier, null);
      assert.equal(patchParsed.data.userId, null);
    }

    const rosterCreate = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "PlayerX",
      roles: ["POS_3"],
      steamIdentifier: "steamcommunity.com/id/playerx",
    });
    assert.equal(rosterCreate.success, true);
    if (rosterCreate.success) {
      assert.equal(
        rosterCreate.data.steamIdentifier,
        "steamcommunity.com/id/playerx",
      );
    }

    const rosterUpdateClear = updatePlayerSchema.safeParse({
      tournamentId: "t-1",
      playerId: "p-1",
      clearSteam: true,
    });
    assert.equal(rosterUpdateClear.success, true);
  });
});
