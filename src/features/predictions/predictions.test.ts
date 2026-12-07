import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canPredictMatch,
  computeMatchVoteBreakdown,
  isPredictedTeamInMatch,
  predictMatchSchema,
  rankPredictionLeaderboard,
  timestampToEpochMs,
} from "./prediction-utils.ts";

describe("predictions: predictMatchSchema", () => {
  it("validates and trims predictedWinnerTeamId", () => {
    const valid = predictMatchSchema.safeParse({
      predictedWinnerTeamId: "  team-a  ",
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.predictedWinnerTeamId, "team-a");
    }

    assert.equal(
      predictMatchSchema.safeParse({ predictedWinnerTeamId: "" }).success,
      false,
    );
    assert.equal(
      predictMatchSchema.safeParse({ predictedWinnerTeamId: "   " }).success,
      false,
    );
    assert.equal(predictMatchSchema.safeParse({}).success, false);
  });
});

describe("predictions: pre-game lock (canPredictMatch & isPredictedTeamInMatch)", () => {
  it("allows predictions when status is READY or PENDING with both teams and no winner", () => {
    assert.deepEqual(
      canPredictMatch({
        teamAId: "team-a",
        teamBId: "team-b",
        status: "READY",
        winnerTeamId: null,
      }),
      { ok: true },
    );

    assert.deepEqual(
      canPredictMatch({
        teamAId: "team-a",
        teamBId: "team-b",
        status: "PENDING",
        winnerTeamId: null,
      }),
      { ok: true },
    );
  });

  it("rejects when either team is missing", () => {
    const missingA = canPredictMatch({
      teamAId: null,
      teamBId: "team-b",
      status: "PENDING",
      winnerTeamId: null,
    });
    assert.equal(missingA.ok, false);
    if (!missingA.ok) {
      assert.equal(missingA.code, "TEAMS_NOT_DEFINED");
    }

    const missingB = canPredictMatch({
      teamAId: "team-a",
      teamBId: null,
      status: "READY",
      winnerTeamId: null,
    });
    assert.equal(missingB.ok, false);
    if (!missingB.ok) {
      assert.equal(missingB.code, "TEAMS_NOT_DEFINED");
    }
  });

  it("rejects when match is LIVE, FINISHED, or already has a winnerTeamId", () => {
    const live = canPredictMatch({
      teamAId: "team-a",
      teamBId: "team-b",
      status: "LIVE",
      winnerTeamId: null,
    });
    assert.equal(live.ok, false);
    if (!live.ok) {
      assert.equal(live.code, "MATCH_ALREADY_STARTED");
    }

    const finished = canPredictMatch({
      teamAId: "team-a",
      teamBId: "team-b",
      status: "FINISHED",
      winnerTeamId: "team-a",
    });
    assert.equal(finished.ok, false);
    if (!finished.ok) {
      assert.equal(finished.code, "MATCH_ALREADY_FINISHED");
    }

    const winnerSet = canPredictMatch({
      teamAId: "team-a",
      teamBId: "team-b",
      status: "READY",
      winnerTeamId: "team-b",
    });
    assert.equal(winnerSet.ok, false);
    if (!winnerSet.ok) {
      assert.equal(winnerSet.code, "MATCH_ALREADY_FINISHED");
    }
  });

  it("checks whether predictedWinnerTeamId belongs to the match", () => {
    const match = { teamAId: "team-a", teamBId: "team-b" };
    assert.equal(isPredictedTeamInMatch(match, "team-a"), true);
    assert.equal(isPredictedTeamInMatch(match, "team-b"), true);
    assert.equal(isPredictedTeamInMatch(match, "team-c"), false);
  });
});

describe("predictions: computeMatchVoteBreakdown", () => {
  it("returns zeroed breakdown when there are no votes", () => {
    const summary = computeMatchVoteBreakdown({
      matchId: "m-1",
      teamAId: "team-a",
      teamBId: "team-b",
      votes: [],
      viewerUserId: "user-1",
    });

    assert.deepEqual(summary, {
      matchId: "m-1",
      totalVotes: 0,
      teamA: {
        teamId: "team-a",
        count: 0,
        percentage: 0,
        voters: [],
      },
      teamB: {
        teamId: "team-b",
        count: 0,
        percentage: 0,
        voters: [],
      },
      userPredictedTeamId: null,
    });
  });

  it("computes counts, percentages summing to 100, voter lists sorted by createdAt, and viewer pick", () => {
    const summary = computeMatchVoteBreakdown({
      matchId: "m-2",
      teamAId: "team-a",
      teamBId: "team-b",
      viewerUserId: "u2",
      votes: [
        {
          userId: "u3",
          displayName: "Carlos",
          predictedWinnerTeamId: "team-b",
          createdAt: new Date(3000),
        },
        {
          userId: "u1",
          displayName: "Ana",
          predictedWinnerTeamId: "team-a",
          createdAt: 1000,
        },
        {
          userId: "u2",
          displayName: "Bruno",
          predictedWinnerTeamId: "team-b",
          createdAt: new Date(2000),
        },
      ],
    });

    assert.equal(summary.totalVotes, 3);
    assert.equal(summary.userPredictedTeamId, "team-b");
    assert.equal(summary.teamA.count, 1);
    assert.equal(summary.teamA.percentage, 33);
    assert.deepEqual(summary.teamA.voters, [
      { userId: "u1", displayName: "Ana", createdAt: 1000 },
    ]);

    assert.equal(summary.teamB.count, 2);
    assert.equal(summary.teamB.percentage, 67);
    assert.deepEqual(summary.teamB.voters, [
      { userId: "u2", displayName: "Bruno", createdAt: 2000 },
      { userId: "u3", displayName: "Carlos", createdAt: 3000 },
    ]);
  });

  it("keeps percentages summing to 100 even on half-up rounding edge cases", () => {
    const votes = [
      {
        userId: "u-a",
        displayName: "Single",
        predictedWinnerTeamId: "team-a",
        createdAt: 1,
      },
      ...Array.from({ length: 199 }, (_, idx) => ({
        userId: `u-b-${idx}`,
        displayName: `Voter ${idx}`,
        predictedWinnerTeamId: "team-b",
        createdAt: idx + 2,
      })),
    ];

    const summary = computeMatchVoteBreakdown({
      matchId: "m-edge",
      teamAId: "team-a",
      teamBId: "team-b",
      votes,
    });

    assert.equal(summary.totalVotes, 200);
    assert.equal(summary.teamA.percentage + summary.teamB.percentage, 100);
    assert.equal(summary.teamA.percentage, 1);
    assert.equal(summary.teamB.percentage, 99);
  });
});

describe("predictions: rankPredictionLeaderboard", () => {
  it("orders by correctPredictions DESC, lastCorrectVoteAt ASC with nulls last, and shares rank on exact ties", () => {
    const ranked = rankPredictionLeaderboard([
      {
        userId: "u-zero-1",
        displayName: "Zé",
        username: "ze",
        role: "MEMBER",
        correctPredictions: 0,
        totalPredictions: 2,
        lastCorrectVoteAt: null,
      },
      {
        userId: "u-late",
        displayName: "Bruno",
        username: "bruno",
        role: "CAPTAIN",
        correctPredictions: 3,
        totalPredictions: 4,
        lastCorrectVoteAt: new Date(5000),
      },
      {
        userId: "u-tie-2",
        displayName: "Daniel",
        username: "daniel",
        role: "MEMBER",
        correctPredictions: 3,
        totalPredictions: 3,
        lastCorrectVoteAt: 2000,
      },
      {
        userId: "u-tie-1",
        displayName: "Ana",
        username: "ana",
        role: "ADMIN",
        correctPredictions: 3,
        totalPredictions: 5,
        lastCorrectVoteAt: new Date(2000),
      },
      {
        userId: "u-mid",
        displayName: "Carla",
        username: "carla",
        role: "MEMBER",
        correctPredictions: 1,
        totalPredictions: 3,
        lastCorrectVoteAt: 1000,
      },
      {
        userId: "u-zero-2",
        displayName: "Edu",
        username: "edu",
        role: "MEMBER",
        correctPredictions: 0,
        totalPredictions: 1,
        lastCorrectVoteAt: null,
      },
    ]);

    assert.deepEqual(
      ranked.map((row) => ({
        rank: row.rank,
        userId: row.userId,
        correctPredictions: row.correctPredictions,
        lastCorrectVoteAt: row.lastCorrectVoteAt,
      })),
      [
        {
          rank: 1,
          userId: "u-tie-1",
          correctPredictions: 3,
          lastCorrectVoteAt: 2000,
        },
        {
          rank: 1,
          userId: "u-tie-2",
          correctPredictions: 3,
          lastCorrectVoteAt: 2000,
        },
        {
          rank: 3,
          userId: "u-late",
          correctPredictions: 3,
          lastCorrectVoteAt: 5000,
        },
        {
          rank: 4,
          userId: "u-mid",
          correctPredictions: 1,
          lastCorrectVoteAt: 1000,
        },
        {
          rank: 5,
          userId: "u-zero-2",
          correctPredictions: 0,
          lastCorrectVoteAt: null,
        },
        {
          rank: 5,
          userId: "u-zero-1",
          correctPredictions: 0,
          lastCorrectVoteAt: null,
        },
      ],
    );
  });
});

describe("predictions: timestampToEpochMs", () => {
  const expected = Date.UTC(2026, 11, 7, 1, 11, 27, 490);

  it("treats offset-less Postgres timestamp strings as UTC", () => {
    assert.equal(timestampToEpochMs("2026-12-07 01:11:27.490701"), expected);
    assert.equal(timestampToEpochMs("2026-12-07T01:11:27.490"), expected);
  });

  it("respects explicit offsets", () => {
    assert.equal(timestampToEpochMs("2026-12-07T01:11:27.490Z"), expected);
    assert.equal(timestampToEpochMs("2026-12-06 22:11:27.490-03"), expected);
    assert.equal(timestampToEpochMs("2026-12-06T22:11:27.490-03:00"), expected);
  });

  it("passes through Date and epoch values", () => {
    assert.equal(timestampToEpochMs(new Date(expected)), expected);
    assert.equal(timestampToEpochMs(expected), expected);
  });

  it("returns null for empty or invalid values", () => {
    assert.equal(timestampToEpochMs(null), null);
    assert.equal(timestampToEpochMs(undefined), null);
    assert.equal(timestampToEpochMs(""), null);
    assert.equal(timestampToEpochMs("not a date"), null);
    assert.equal(timestampToEpochMs(new Date("invalid")), null);
    assert.equal(timestampToEpochMs(Number.NaN), null);
  });
});
