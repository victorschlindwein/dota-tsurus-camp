import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyPlayoffMatchMutation,
  dryRunCascadeImpact,
  generatePlayoffBracket,
} from "./bracket-engine.ts";
import type { MatchDTO } from "../../types/realtime.ts";

function makeSeededTeams(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    teamId: `seed-${i + 1}`,
    seed: i + 1,
  }));
}

function getSlot(matches: ReadonlyArray<MatchDTO>, slot: string): MatchDTO {
  const found = matches.find((m) => m.bracketSlot === slot);
  assert.ok(found, `Expected bracketSlot ${slot} to exist`);
  return found;
}

describe("bracket-engine", () => {
  it("generates dynamic ASYMMETRIC_DOUBLE_ELIMINATION with N + 2 matches for N = 4, 5, 6, 7, 8, 9", () => {
    for (const n of [4, 5, 6, 7, 8, 9]) {
      const bracket = generatePlayoffBracket({
        seededTeams: makeSeededTeams(n),
        playoffBestOf: 3,
        grandFinalBestOf: 5,
      });

      assert.equal(
        bracket.length,
        n + 2,
        `Expected ${n + 2} matches for N=${n}`,
      );

      // Upper bracket fixed for all N >= 4
      const ub1 = getSlot(bracket, "UB_R1_M1");
      assert.equal(ub1.teamAId, "seed-1");
      assert.equal(ub1.teamBId, "seed-4");
      assert.equal(ub1.status, "READY");

      const ub2 = getSlot(bracket, "UB_R1_M2");
      assert.equal(ub2.teamAId, "seed-2");
      assert.equal(ub2.teamBId, "seed-3");
      assert.equal(ub2.status, "READY");

      const ubFinal = getSlot(bracket, "UB_FINAL");
      assert.equal(ubFinal.status, "PENDING");

      const gf = getSlot(bracket, "GRAND_FINAL");
      assert.equal(gf.bestOf, 5);
      assert.equal(gf.status, "PENDING");
    }

    // Specific topology assertions for N = 5 (Seed 5 static bye to LB_R2(A))
    const b5 = generatePlayoffBracket({
      seededTeams: makeSeededTeams(5),
      playoffBestOf: 3,
      grandFinalBestOf: 3,
    });
    assert.equal(getSlot(b5, "LB_R2").teamAId, "seed-5");
    assert.equal(
      getSlot(b5, "LB_R1").nextWinnerMatchId,
      getSlot(b5, "LB_R2").id,
    );

    // Specific topology assertions for N = 7 (Seed 5 bye to LB_R2_M2(B), LB_R1 = Seed 6 vs Seed 7)
    const b7 = generatePlayoffBracket({
      seededTeams: makeSeededTeams(7),
      playoffBestOf: 3,
      grandFinalBestOf: 3,
    });
    const lb7R1 = getSlot(b7, "LB_R1");
    assert.equal(lb7R1.teamAId, "seed-6");
    assert.equal(lb7R1.teamBId, "seed-7");
    assert.equal(lb7R1.status, "READY");
    assert.equal(getSlot(b7, "LB_R2_M2").teamBId, "seed-5");

    // Specific topology assertions for N = 9 (LB_R1 = Seed 8 vs Seed 9, LB_R2_M1 = Seed 6 vs Seed 7 READY!)
    const b9 = generatePlayoffBracket({
      seededTeams: makeSeededTeams(9),
      playoffBestOf: 3,
      grandFinalBestOf: 3,
    });
    const lb9R1 = getSlot(b9, "LB_R1");
    assert.equal(lb9R1.teamAId, "seed-8");
    assert.equal(lb9R1.teamBId, "seed-9");
    assert.equal(lb9R1.status, "READY");

    const lb9R2M1 = getSlot(b9, "LB_R2_M1");
    assert.equal(lb9R2M1.teamAId, "seed-6");
    assert.equal(lb9R2M1.teamBId, "seed-7");
    assert.equal(lb9R2M1.status, "READY");

    const lb9R2M2 = getSlot(b9, "LB_R2_M2");
    assert.equal(lb9R2M2.teamAId, "seed-5");
    assert.equal(lb9R2M2.teamBId, null);
    assert.equal(lb9R2M2.status, "PENDING");
  });

  it("handles full progression, cascade confirmation, and parallel-branch preservation on DAG revert/edit", () => {
    let matches = generatePlayoffBracket({
      seededTeams: makeSeededTeams(6),
      playoffBestOf: 3,
      grandFinalBestOf: 3,
    });

    const applyUpdate = (
      slot: string,
      winnerTeamId: string,
      loserTeamId: string,
      scoreA: number,
      scoreB: number,
      confirmCascade = false,
    ) => {
      const m = getSlot(matches, slot);
      const res = applyPlayoffMatchMutation(matches, {
        type: "SET_RESULT",
        matchId: m.id,
        scoreTeamA: scoreA,
        scoreTeamB: scoreB,
        killsTeamA: 30,
        killsTeamB: 20,
        isWalkover: false,
        winnerTeamId,
        loserTeamId,
        finishedAt: 2000,
        confirmCascade,
      });
      if (res.ok) {
        const updatedById = new Map(res.updatedMatches.map((u) => [u.id, u]));
        matches = matches.map((orig) => updatedById.get(orig.id) ?? orig);
      }
      return res;
    };

    // Finish UB_R1_M1 (seed-1 beats seed-4) and UB_R1_M2 (seed-2 beats seed-3)
    assert.equal(applyUpdate("UB_R1_M1", "seed-1", "seed-4", 2, 0).ok, true);
    assert.equal(applyUpdate("UB_R1_M2", "seed-2", "seed-3", 2, 1).ok, true);

    // Finish UB_FINAL (seed-1 beats seed-2)
    assert.equal(applyUpdate("UB_FINAL", "seed-1", "seed-2", 2, 0).ok, true);
    // Finish LB_R1_M1 (seed-4 beats seed-6) and LB_R1_M2 (seed-3 beats seed-5)
    assert.equal(applyUpdate("LB_R1_M1", "seed-4", "seed-6", 2, 0).ok, true);
    assert.equal(applyUpdate("LB_R1_M2", "seed-3", "seed-5", 2, 0).ok, true);
    // Finish LB_R2 (seed-4 beats seed-3)
    assert.equal(applyUpdate("LB_R2", "seed-4", "seed-3", 2, 1).ok, true);

    // Editing UB_R1_M1 with same winner updates score only, zero descendant disruption!
    const sameWinner = applyUpdate("UB_R1_M1", "seed-1", "seed-4", 2, 1, false);
    assert.equal(sameWinner.ok, true);
    assert.equal(getSlot(matches, "UB_FINAL").status, "FINISHED");
    assert.equal(getSlot(matches, "LB_R2").status, "FINISHED");

    // Changing winner of UB_R1_M1 without confirmCascade requires confirmation
    const impact = dryRunCascadeImpact(
      matches,
      getSlot(matches, "UB_R1_M1").id,
    );
    assert.equal(impact.hasActiveOrFinishedDescendants, true);
    assert.ok(impact.impactedBracketSlots.includes("UB_FINAL"));
    assert.ok(impact.impactedBracketSlots.includes("LB_R1_M1"));
    assert.ok(impact.impactedBracketSlots.includes("LB_R2"));
    assert.equal(impact.impactedBracketSlots.includes("LB_R1_M2"), false);

    const needsConfirm = applyUpdate(
      "UB_R1_M1",
      "seed-4",
      "seed-1",
      0,
      2,
      false,
    );
    assert.equal(needsConfirm.ok, false);
    if (!needsConfirm.ok) {
      assert.equal(needsConfirm.code, "CASCADE_CONFIRMATION_REQUIRED");
    }

    // Confirm cascade: UB_R1_M1 flips to seed-4 winning; parallel branch UB_R1_M2 -> UB_FINAL(B) and LB_R1_M2 -> LB_R2(B) STAY INTACT!
    const confirmed = applyUpdate("UB_R1_M1", "seed-4", "seed-1", 0, 2, true);
    assert.equal(confirmed.ok, true);

    const ubFinalAfter = getSlot(matches, "UB_FINAL");
    assert.equal(ubFinalAfter.teamAId, "seed-4");
    assert.equal(ubFinalAfter.teamBId, "seed-2"); // Preserved from parallel branch UB_R1_M2!
    assert.equal(ubFinalAfter.status, "READY");
    assert.equal(ubFinalAfter.winnerTeamId, null);

    const lbR1M1After = getSlot(matches, "LB_R1_M1");
    assert.equal(lbR1M1After.teamAId, "seed-1"); // New loser of UB_R1_M1
    assert.equal(lbR1M1After.teamBId, "seed-6"); // Original starter preserved!
    assert.equal(lbR1M1After.status, "READY");

    const lbR1M2After = getSlot(matches, "LB_R1_M2");
    assert.equal(lbR1M2After.status, "FINISHED"); // Parallel branch completely untouched!
    assert.equal(lbR1M2After.winnerTeamId, "seed-3");

    const lbR2After = getSlot(matches, "LB_R2");
    assert.equal(lbR2After.teamAId, null); // Cleared from LB_R1_M1 cascade
    assert.equal(lbR2After.teamBId, "seed-3"); // Preserved from LB_R1_M2!
    assert.equal(lbR2After.status, "PENDING");
  });

  it("reverts GRAND_FINAL and regresses tournament status from FINISHED back to PLAYOFFS, preserving static BYEs in N=5", () => {
    let matches = generatePlayoffBracket({
      seededTeams: makeSeededTeams(5),
      playoffBestOf: 3,
      grandFinalBestOf: 5,
    });

    const runMutation = (
      mutation: Parameters<typeof applyPlayoffMatchMutation>[1],
    ) => {
      const res = applyPlayoffMatchMutation(matches, mutation);
      if (res.ok) {
        const updatedById = new Map(res.updatedMatches.map((u) => [u.id, u]));
        matches = matches.map((orig) => updatedById.get(orig.id) ?? orig);
      }
      return res;
    };

    // Play out N=5 bracket to GRAND_FINAL FINISHED
    assert.equal(
      runMutation({
        type: "SET_RESULT",
        matchId: getSlot(matches, "UB_R1_M1").id,
        scoreTeamA: 2,
        scoreTeamB: 0,
        killsTeamA: 40,
        killsTeamB: 20,
        isWalkover: false,
        winnerTeamId: "seed-1",
        loserTeamId: "seed-4",
        finishedAt: 1000,
        confirmCascade: false,
      }).ok,
      true,
    );
    assert.equal(
      runMutation({
        type: "SET_RESULT",
        matchId: getSlot(matches, "UB_R1_M2").id,
        scoreTeamA: 2,
        scoreTeamB: 1,
        killsTeamA: 50,
        killsTeamB: 40,
        isWalkover: false,
        winnerTeamId: "seed-2",
        loserTeamId: "seed-3",
        finishedAt: 1000,
        confirmCascade: false,
      }).ok,
      true,
    );
    assert.equal(
      runMutation({
        type: "SET_RESULT",
        matchId: getSlot(matches, "UB_FINAL").id,
        scoreTeamA: 2,
        scoreTeamB: 0,
        killsTeamA: 30,
        killsTeamB: 15,
        isWalkover: false,
        winnerTeamId: "seed-1",
        loserTeamId: "seed-2",
        finishedAt: 1000,
        confirmCascade: false,
      }).ok,
      true,
    );
    assert.equal(
      runMutation({
        type: "SET_RESULT",
        matchId: getSlot(matches, "LB_R1").id,
        scoreTeamA: 2,
        scoreTeamB: 0,
        killsTeamA: 35,
        killsTeamB: 12,
        isWalkover: false,
        winnerTeamId: "seed-4",
        loserTeamId: "seed-3",
        finishedAt: 1000,
        confirmCascade: false,
      }).ok,
      true,
    );
    assert.equal(
      runMutation({
        type: "SET_RESULT",
        matchId: getSlot(matches, "LB_R2").id,
        scoreTeamA: 2,
        scoreTeamB: 1,
        killsTeamA: 45,
        killsTeamB: 40,
        isWalkover: false,
        winnerTeamId: "seed-5",
        loserTeamId: "seed-4",
        finishedAt: 1000,
        confirmCascade: false,
      }).ok,
      true,
    );
    assert.equal(
      runMutation({
        type: "SET_RESULT",
        matchId: getSlot(matches, "LB_FINAL").id,
        scoreTeamA: 0,
        scoreTeamB: 2,
        killsTeamA: 22,
        killsTeamB: 38,
        isWalkover: false,
        winnerTeamId: "seed-5",
        loserTeamId: "seed-2",
        finishedAt: 1000,
        confirmCascade: false,
      }).ok,
      true,
    );
    const gfRes = runMutation({
      type: "SET_RESULT",
      matchId: getSlot(matches, "GRAND_FINAL").id,
      scoreTeamA: 3,
      scoreTeamB: 2,
      killsTeamA: 120,
      killsTeamB: 110,
      isWalkover: false,
      winnerTeamId: "seed-1",
      loserTeamId: "seed-5",
      finishedAt: 1000,
      confirmCascade: false,
    });
    assert.equal(gfRes.ok, true);
    if (gfRes.ok) assert.equal(gfRes.tournamentStatus, "FINISHED");

    // Revert LB_R1 with cascade confirmation: LB_R2 keeps static bye seed-5 in slot A!
    const revertLbR1 = runMutation({
      type: "REVERT",
      matchId: getSlot(matches, "LB_R1").id,
      confirmCascade: true,
    });
    assert.equal(revertLbR1.ok, true);
    if (revertLbR1.ok) assert.equal(revertLbR1.tournamentStatus, "PLAYOFFS");

    const lbR2 = getSlot(matches, "LB_R2");
    assert.equal(lbR2.teamAId, "seed-5"); // Static BYE preserved!
    assert.equal(lbR2.teamBId, null);
    assert.equal(lbR2.status, "PENDING");

    const gf = getSlot(matches, "GRAND_FINAL");
    assert.equal(gf.teamAId, "seed-1"); // Upper branch preserved!
    assert.equal(gf.teamBId, null);
    assert.equal(gf.status, "PENDING");
  });
});
