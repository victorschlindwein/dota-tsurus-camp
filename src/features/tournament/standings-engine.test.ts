import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeGroupStandings,
  generateRoundRobinMatches,
  validateMatchScore,
} from "./standings-engine.ts";
import type { MatchDTO } from "../../types/realtime.ts";

function makeMatch(
  overrides: Partial<MatchDTO> & {
    id: string;
    teamAId: string;
    teamBId: string;
  },
): MatchDTO {
  return {
    stage: "GROUP_STAGE",
    bracketSlot: null,
    roundNumber: 1,
    matchOrder: 1,
    bestOf: 1,
    scoreTeamA: 0,
    scoreTeamB: 0,
    killsTeamA: 0,
    killsTeamB: 0,
    isWalkover: false,
    winnerTeamId: null,
    loserTeamId: null,
    status: "FINISHED",
    nextWinnerMatchId: null,
    nextWinnerSlot: null,
    nextLoserMatchId: null,
    nextLoserSlot: null,
    finishedAt: 1000,
    ...overrides,
  };
}

describe("standings-engine", () => {
  it("generates exact Berger Round Robin schedules for N = 4..8 without BYE dummy matches", () => {
    for (const n of [4, 5, 6, 7, 8]) {
      const teams = Array.from({ length: n }, (_, i) => ({ id: `t-${i + 1}` }));
      const matches = generateRoundRobinMatches(teams, 1);

      const expectedCount = (n * (n - 1)) / 2;
      assert.equal(matches.length, expectedCount);

      const expectedRounds = n % 2 === 0 ? n - 1 : n;
      const roundsSeen = new Set(matches.map((m) => m.roundNumber));
      assert.equal(roundsSeen.size, expectedRounds);

      // Every unordered pair plays exactly once, and no team plays twice in a round
      const pairs = new Set<string>();
      const roundTeams = new Map<number, Set<string>>();

      for (const m of matches) {
        assert.notEqual(m.teamAId, m.teamBId);
        const pairKey = [m.teamAId, m.teamBId].sort().join(":");
        assert.equal(
          pairs.has(pairKey),
          false,
          `Duplicate pair ${pairKey} for N=${n}`,
        );
        pairs.add(pairKey);

        const rt = roundTeams.get(m.roundNumber) ?? new Set<string>();
        assert.equal(
          rt.has(m.teamAId),
          false,
          `Team ${m.teamAId} played twice in R${m.roundNumber}`,
        );
        assert.equal(
          rt.has(m.teamBId),
          false,
          `Team ${m.teamBId} played twice in R${m.roundNumber}`,
        );
        rt.add(m.teamAId);
        rt.add(m.teamBId);
        roundTeams.set(m.roundNumber, rt);
      }

      if (n % 2 === 1) {
        for (let r = 1; r <= expectedRounds; r++) {
          const matchesInRound = matches.filter((m) => m.roundNumber === r);
          assert.equal(matchesInRound.length, (n - 1) / 2);
        }
      }
    }
  });

  it("validates scores strictly for Md1, Md2, Md3, Md5 and W.O. kills=0", () => {
    // Md1
    assert.equal(
      validateMatchScore({
        bestOf: 1,
        stage: "GROUP_STAGE",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 25,
        killsTeamB: 10,
        isWalkover: false,
        teamAId: "A",
        teamBId: "B",
      }).ok,
      true,
    );
    assert.equal(
      validateMatchScore({
        bestOf: 1,
        stage: "GROUP_STAGE",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 5,
        killsTeamB: 0,
        isWalkover: true,
        teamAId: "A",
        teamBId: "B",
      }).ok,
      false,
    );

    // Md2 (allowed only in groups; 1-1 draw forbidden in W.O.)
    const md2Draw = validateMatchScore({
      bestOf: 2,
      stage: "GROUP_STAGE",
      scoreTeamA: 1,
      scoreTeamB: 1,
      killsTeamA: 30,
      killsTeamB: 32,
      isWalkover: false,
      teamAId: "A",
      teamBId: "B",
    });
    assert.equal(md2Draw.ok, true);
    if (md2Draw.ok) assert.equal(md2Draw.winnerTeamId, null);

    assert.equal(
      validateMatchScore({
        bestOf: 2,
        stage: "GROUP_STAGE",
        scoreTeamA: 1,
        scoreTeamB: 1,
        killsTeamA: 0,
        killsTeamB: 0,
        isWalkover: true,
        teamAId: "A",
        teamBId: "B",
      }).ok,
      false,
    );

    assert.equal(
      validateMatchScore({
        bestOf: 2,
        stage: "UPPER_BRACKET",
        scoreTeamA: 2,
        scoreTeamB: 0,
        killsTeamA: 10,
        killsTeamB: 5,
        isWalkover: false,
        teamAId: "A",
        teamBId: "B",
      }).ok,
      false,
    );

    // Md3 & Md5
    assert.equal(
      validateMatchScore({
        bestOf: 3,
        stage: "UPPER_BRACKET",
        scoreTeamA: 2,
        scoreTeamB: 1,
        killsTeamA: 60,
        killsTeamB: 45,
        isWalkover: false,
        teamAId: "A",
        teamBId: "B",
      }).ok,
      true,
    );
    assert.equal(
      validateMatchScore({
        bestOf: 3,
        stage: "UPPER_BRACKET",
        scoreTeamA: 2,
        scoreTeamB: 2,
        killsTeamA: 60,
        killsTeamB: 60,
        isWalkover: false,
        teamAId: "A",
        teamBId: "B",
      }).ok,
      false,
    );
    assert.equal(
      validateMatchScore({
        bestOf: 5,
        stage: "GRAND_FINAL",
        scoreTeamA: 2,
        scoreTeamB: 3,
        killsTeamA: 110,
        killsTeamB: 120,
        isWalkover: false,
        teamAId: "A",
        teamBId: "B",
      }).ok,
      true,
    );
    assert.equal(
      validateMatchScore({
        bestOf: 5,
        stage: "GRAND_FINAL",
        scoreTeamA: 3,
        scoreTeamB: 1,
        killsTeamA: 0,
        killsTeamB: 0,
        isWalkover: true,
        teamAId: "A",
        teamBId: "B",
      }).ok,
      false,
    );
  });

  it("resolves two-team tie via Head-to-Head even if loser has more kills", () => {
    const teams = [
      { id: "A", name: "Alpha", tag: "ALP" },
      { id: "B", name: "Bravo", tag: "BRV" },
      { id: "C", name: "Charlie", tag: "CHR" },
      { id: "D", name: "Delta", tag: "DLT" },
    ];
    // A=6, B=6 (B beat A H2H, even though A has higher kills), C=3, D=3 (C beat D)
    const matches: MatchDTO[] = [
      makeMatch({
        id: "m1",
        teamAId: "A",
        teamBId: "B",
        scoreTeamA: 0,
        scoreTeamB: 1,
        killsTeamA: 10,
        killsTeamB: 20,
        winnerTeamId: "B",
        loserTeamId: "A",
      }),
      makeMatch({
        id: "m2",
        teamAId: "A",
        teamBId: "C",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 50,
        killsTeamB: 5,
        winnerTeamId: "A",
        loserTeamId: "C",
      }),
      makeMatch({
        id: "m3",
        teamAId: "A",
        teamBId: "D",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 50,
        killsTeamB: 5,
        winnerTeamId: "A",
        loserTeamId: "D",
      }),
      makeMatch({
        id: "m4",
        teamAId: "B",
        teamBId: "C",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 15,
        killsTeamB: 5,
        winnerTeamId: "B",
        loserTeamId: "C",
      }),
      makeMatch({
        id: "m5",
        teamAId: "B",
        teamBId: "D",
        scoreTeamA: 0,
        scoreTeamB: 1,
        killsTeamA: 5,
        killsTeamB: 15,
        winnerTeamId: "D",
        loserTeamId: "B",
      }),
      makeMatch({
        id: "m6",
        teamAId: "C",
        teamBId: "D",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 20,
        killsTeamB: 10,
        winnerTeamId: "C",
        loserTeamId: "D",
      }),
    ];
    // Wait: let's check points: A=6 (wins C,D), B=6 (wins A,C), C=3 (win D), D=3 (win B).
    const { standings, hasUnresolvedTie } = computeGroupStandings(
      teams,
      matches,
    );
    assert.equal(hasUnresolvedTie, false);
    assert.deepEqual(
      standings.map((s) => s.teamId),
      ["B", "A", "C", "D"],
    );
    assert.equal(standings[0]!.tiebreakerNote, "HEAD_TO_HEAD");
    assert.equal(standings[1]!.tiebreakerNote, "HEAD_TO_HEAD");
  });

  it("resolves circular three-way tie by totalKills, ignoring W.O. kills, and flags UNRESOLVED_TIE when kills also tie", () => {
    const teams = [
      { id: "A", name: "Alpha", tag: "ALP" },
      { id: "B", name: "Bravo", tag: "BRV" },
      { id: "C", name: "Charlie", tag: "CHR" },
      { id: "D", name: "Delta", tag: "DLT" },
    ];
    // Circular among A, B, C (6 pts each: A>B, B>C, C>A, all beat D)
    // A beats D by W.O. (kills=0), B & C tie on kills!
    const matches: MatchDTO[] = [
      makeMatch({
        id: "m1",
        teamAId: "A",
        teamBId: "B",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 20,
        killsTeamB: 15,
        winnerTeamId: "A",
        loserTeamId: "B",
      }),
      makeMatch({
        id: "m2",
        teamAId: "B",
        teamBId: "C",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 25,
        killsTeamB: 15,
        winnerTeamId: "B",
        loserTeamId: "C",
      }),
      makeMatch({
        id: "m3",
        teamAId: "C",
        teamBId: "A",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 25,
        killsTeamB: 10,
        winnerTeamId: "C",
        loserTeamId: "A",
      }),
      makeMatch({
        id: "m4",
        teamAId: "A",
        teamBId: "D",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 0,
        killsTeamB: 0,
        isWalkover: true,
        winnerTeamId: "A",
        loserTeamId: "D",
      }),
      makeMatch({
        id: "m5",
        teamAId: "B",
        teamBId: "D",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 10,
        killsTeamB: 5,
        winnerTeamId: "B",
        loserTeamId: "D",
      }),
      makeMatch({
        id: "m6",
        teamAId: "C",
        teamBId: "D",
        scoreTeamA: 1,
        scoreTeamB: 0,
        killsTeamA: 10,
        killsTeamB: 5,
        winnerTeamId: "C",
        loserTeamId: "D",
      }),
    ];
    // Total kills: A = 20+10+0 = 30; B = 15+25+10 = 50; C = 15+25+10 = 50; D = 10.
    const { standings, hasUnresolvedTie } = computeGroupStandings(
      teams,
      matches,
    );
    assert.equal(hasUnresolvedTie, true);
    assert.equal(standings[0]!.tiebreakerNote, "UNRESOLVED_TIE");
    assert.equal(standings[1]!.tiebreakerNote, "UNRESOLVED_TIE");
    assert.equal(standings[2]!.teamId, "A");
    assert.equal(standings[2]!.tiebreakerNote, "TOTAL_KILLS");
    assert.equal(standings[3]!.teamId, "D");
    assert.equal(standings[3]!.tiebreakerNote, "POINTS");
  });
});
