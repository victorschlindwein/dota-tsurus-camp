import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildPickOrderTeamIds } from "../draft/draft-engine.ts";
import {
  canSaveMockDraft,
  computeSimulationScoreAndRank,
  saveMockDraftSchema,
  validateMockDraftSubmission,
} from "./mock-draft-utils.ts";

describe("mock-draft: saveMockDraftSchema", () => {
  it("validates picks and trims teamId/playerId", () => {
    const valid = saveMockDraftSchema.safeParse({
      picks: [{ pickOrder: 1, teamId: "  t1 ", playerId: " p1  " }],
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.deepEqual(valid.data.picks, [
        { pickOrder: 1, teamId: "t1", playerId: "p1" },
      ]);
    }

    assert.equal(saveMockDraftSchema.safeParse({ picks: [] }).success, false);
    assert.equal(
      saveMockDraftSchema.safeParse({
        picks: [{ pickOrder: 0, teamId: "t1", playerId: "p1" }],
      }).success,
      false,
    );
    assert.equal(
      saveMockDraftSchema.safeParse({
        picks: [{ pickOrder: 1, teamId: "   ", playerId: "p1" }],
      }).success,
      false,
    );
  });
});

describe("mock-draft: canSaveMockDraft", () => {
  it("allows saving only when tournament is DRAFT_PENDING and draftSession is missing or PENDING", () => {
    assert.deepEqual(canSaveMockDraft("DRAFT_PENDING", null), { ok: true });
    assert.deepEqual(canSaveMockDraft("DRAFT_PENDING", undefined), {
      ok: true,
    });
    assert.deepEqual(canSaveMockDraft("DRAFT_PENDING", "PENDING"), {
      ok: true,
    });
  });

  it("rejects when draftSession state is ACTIVE, PAUSED, or COMPLETED", () => {
    for (const state of ["ACTIVE", "PAUSED", "COMPLETED"] as const) {
      const result = canSaveMockDraft("DRAFT_PENDING", state);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.code, "DRAFT_ALREADY_STARTED");
      }
    }
  });

  it("rejects when tournament status is not DRAFT_PENDING", () => {
    for (const status of [
      "DRAFT_ACTIVE",
      "GROUP_STAGE",
      "PLAYOFFS",
      "FINISHED",
    ] as const) {
      const result = canSaveMockDraft(status, "PENDING");
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.code, "TOURNAMENT_DRAFT_STARTED");
      }

      const resultNoSession = canSaveMockDraft(status, null);
      assert.equal(resultNoSession.ok, false);
    }
  });
});

describe("mock-draft: validateMockDraftSubmission", () => {
  const teams = [
    { id: "team-1", draftOrder: 1 },
    { id: "team-2", draftOrder: 2 },
    { id: "team-3", draftOrder: 3 },
    { id: "team-4", draftOrder: 4 },
  ];

  const poolPlayers = [
    ...Array.from({ length: 16 }, (_, idx) => ({
      id: `p-${idx + 1}`,
      isCaptain: false,
      status: "AVAILABLE" as const,
      teamId: null,
    })),
    {
      id: "cap-1",
      isCaptain: true,
      status: "DRAFTED" as const,
      teamId: "team-1",
    },
    {
      id: "drafted-x",
      isCaptain: false,
      status: "DRAFTED" as const,
      teamId: "team-2",
    },
  ];

  const expectedTeamIds = buildPickOrderTeamIds(teams);

  function buildValidPicks() {
    return expectedTeamIds.map((teamId, index) => ({
      pickOrder: index + 1,
      teamId,
      playerId: `p-${index + 1}`,
    }));
  }

  it("accepts a complete 4*N Snake Draft simulation even if picks arrive unsorted", () => {
    const picks = buildValidPicks().reverse();
    const result = validateMockDraftSubmission({
      picks,
      teams,
      poolPlayers,
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.expectedTotalPicks, 16);
      assert.equal(result.normalizedPicks.length, 16);
      assert.equal(result.normalizedPicks[0]?.pickOrder, 1);
      assert.equal(result.normalizedPicks[0]?.teamId, "team-1");
      // Round 2 reverses: pick #5 belongs to team-4
      assert.equal(result.normalizedPicks[4]?.pickOrder, 5);
      assert.equal(result.normalizedPicks[4]?.teamId, "team-4");
      assert.equal(result.normalizedPicks[15]?.pickOrder, 16);
      assert.equal(result.normalizedPicks[15]?.teamId, "team-1");
    }
  });

  it("rejects duplicate playerId across slots", () => {
    const picks = buildValidPicks();
    picks[1] = { ...picks[1]!, playerId: "p-1" };

    const result = validateMockDraftSubmission({
      picks,
      teams,
      poolPlayers,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "DUPLICATE_PLAYER");
    }
  });

  it("rejects selecting a captain, already drafted player, or unknown player", () => {
    const captainPicks = buildValidPicks();
    captainPicks[0] = { ...captainPicks[0]!, playerId: "cap-1" };
    const captainRes = validateMockDraftSubmission({
      picks: captainPicks,
      teams,
      poolPlayers,
    });
    assert.equal(captainRes.ok, false);
    if (!captainRes.ok) {
      assert.equal(captainRes.code, "PLAYER_NOT_ELIGIBLE");
    }

    const draftedPicks = buildValidPicks();
    draftedPicks[0] = { ...draftedPicks[0]!, playerId: "drafted-x" };
    const draftedRes = validateMockDraftSubmission({
      picks: draftedPicks,
      teams,
      poolPlayers,
    });
    assert.equal(draftedRes.ok, false);
    if (!draftedRes.ok) {
      assert.equal(draftedRes.code, "PLAYER_NOT_ELIGIBLE");
    }

    const unknownPicks = buildValidPicks();
    unknownPicks[0] = { ...unknownPicks[0]!, playerId: "unknown-player" };
    const unknownRes = validateMockDraftSubmission({
      picks: unknownPicks,
      teams,
      poolPlayers,
    });
    assert.equal(unknownRes.ok, false);
    if (!unknownRes.ok) {
      assert.equal(unknownRes.code, "PLAYER_NOT_ELIGIBLE");
    }
  });

  it("rejects swapped teamId for a Snake Draft slot", () => {
    const picks = buildValidPicks();
    // Slot #5 belongs to team-4 in round 2 reverse snake, swap to team-1
    picks[4] = { ...picks[4]!, teamId: "team-1" };

    const result = validateMockDraftSubmission({
      picks,
      teams,
      poolPlayers,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "TEAM_MISMATCH");
    }
  });

  it("rejects incomplete simulations, duplicate pickOrder, or unready draft order", () => {
    const incomplete = validateMockDraftSubmission({
      picks: buildValidPicks().slice(0, 15),
      teams,
      poolPlayers,
    });
    assert.equal(incomplete.ok, false);
    if (!incomplete.ok) {
      assert.equal(incomplete.code, "INCOMPLETE_SIMULATION");
    }

    const dupOrderPicks = buildValidPicks();
    dupOrderPicks[1] = { ...dupOrderPicks[1]!, pickOrder: 1 };
    const dupOrder = validateMockDraftSubmission({
      picks: dupOrderPicks,
      teams,
      poolPlayers,
    });
    assert.equal(dupOrder.ok, false);
    if (!dupOrder.ok) {
      assert.equal(dupOrder.code, "DUPLICATE_PICK_ORDER");
    }

    const notReady = validateMockDraftSubmission({
      picks: buildValidPicks(),
      teams: teams.map((t) => ({ ...t, draftOrder: null })),
      poolPlayers,
    });
    assert.equal(notReady.ok, false);
    if (!notReady.ok) {
      assert.equal(notReady.code, "DRAFT_ORDER_NOT_READY");
    }
  });
});

describe("mock-draft: computeSimulationScoreAndRank", () => {
  it("scores (teamId, playerId) regardless of slot, breaks ties by createdAt ASC, and shares rank on exact ties", () => {
    const officialDraftPicks = [
      { pickIndex: 0, teamId: "t1", playerId: "p1" }, // slot 1
      { pickIndex: 1, teamId: "t2", playerId: "p2" }, // slot 2
      { pickIndex: 2, teamId: "t3", playerId: "p3" }, // slot 3
      { pickIndex: 3, teamId: "t4", playerId: "p4" }, // slot 4
      { pickIndex: 4, teamId: "t4", playerId: "p5" }, // slot 5
    ];

    const simulations = [
      {
        id: 10,
        userId: "u-late",
        displayName: "Bruno",
        username: "bruno",
        role: "CAPTAIN" as const,
        createdAt: new Date(5000),
      },
      {
        id: 11,
        userId: "u-tie-b",
        displayName: "Daniel",
        username: "daniel",
        role: "MEMBER" as const,
        createdAt: 2000,
      },
      {
        id: 12,
        userId: "u-tie-a",
        displayName: "Ana",
        username: "ana",
        role: "ADMIN" as const,
        createdAt: new Date(2000),
      },
      {
        id: 13,
        userId: "u-top",
        displayName: "Carla",
        username: "carla",
        role: "MEMBER" as const,
        createdAt: 9000,
      },
    ];

    const simulationPicks = [
      // sim 13 (Carla): 4 team matches (2 exact slot, 2 different slot on same team)
      { simulationId: 13, pickOrder: 1, teamId: "t1", playerId: "p1" }, // exact slot + team
      { simulationId: 13, pickOrder: 2, teamId: "t2", playerId: "p2" }, // exact slot + team
      { simulationId: 13, pickOrder: 4, teamId: "t4", playerId: "p5" }, // same team t4, different slot (official was slot 5)
      { simulationId: 13, pickOrder: 5, teamId: "t4", playerId: "p4" }, // same team t4, different slot (official was slot 4)

      // sim 12 (Ana, createdAt=2000): 3 team matches
      { simulationId: 12, pickOrder: 1, teamId: "t1", playerId: "p1" },
      { simulationId: 12, pickOrder: 2, teamId: "t2", playerId: "p2" },
      { simulationId: 12, pickOrder: 3, teamId: "t3", playerId: "p3" },

      // sim 11 (Daniel, createdAt=2000): 3 team matches (different slot count, same team matches & createdAt)
      { simulationId: 11, pickOrder: 4, teamId: "t4", playerId: "p5" },
      { simulationId: 11, pickOrder: 5, teamId: "t4", playerId: "p4" },
      { simulationId: 11, pickOrder: 3, teamId: "t3", playerId: "p3" },

      // sim 10 (Bruno, createdAt=5000): 3 team matches (later timestamp -> rank 4)
      { simulationId: 10, pickOrder: 1, teamId: "t1", playerId: "p1" },
      { simulationId: 10, pickOrder: 2, teamId: "t2", playerId: "p2" },
      { simulationId: 10, pickOrder: 3, teamId: "t3", playerId: "p3" },
    ];

    const ranking = computeSimulationScoreAndRank({
      simulations,
      simulationPicks,
      officialDraftPicks,
    });

    assert.deepEqual(
      ranking.map((row) => ({
        rank: row.rank,
        userId: row.userId,
        exactTeamMatches: row.exactTeamMatches,
        exactSlotMatches: row.exactSlotMatches,
        totalPredictedPicks: row.totalPredictedPicks,
        createdAt: row.createdAt,
      })),
      [
        {
          rank: 1,
          userId: "u-top",
          exactTeamMatches: 4,
          exactSlotMatches: 2,
          totalPredictedPicks: 4,
          createdAt: 9000,
        },
        {
          rank: 2,
          userId: "u-tie-a",
          exactTeamMatches: 3,
          exactSlotMatches: 3,
          totalPredictedPicks: 3,
          createdAt: 2000,
        },
        {
          rank: 2,
          userId: "u-tie-b",
          exactTeamMatches: 3,
          exactSlotMatches: 1,
          totalPredictedPicks: 3,
          createdAt: 2000,
        },
        {
          rank: 4,
          userId: "u-late",
          exactTeamMatches: 3,
          exactSlotMatches: 3,
          totalPredictedPicks: 3,
          createdAt: 5000,
        },
      ],
    );
  });

  it("handles empty official picks gracefully", () => {
    const ranking = computeSimulationScoreAndRank({
      simulations: [
        {
          id: 1,
          userId: "u1",
          displayName: "Ana",
          username: "ana",
          role: "MEMBER",
          createdAt: 1000,
        },
      ],
      simulationPicks: [
        { simulationId: 1, pickOrder: 1, teamId: "t1", playerId: "p1" },
      ],
      officialDraftPicks: [],
    });

    assert.equal(ranking.length, 1);
    assert.equal(ranking[0]?.rank, 1);
    assert.equal(ranking[0]?.exactTeamMatches, 0);
    assert.equal(ranking[0]?.exactSlotMatches, 0);
  });
});
