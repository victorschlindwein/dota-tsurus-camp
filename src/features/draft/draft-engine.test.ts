import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildPickOrderTeamIds,
  isPlayerEligibleForDraft,
  resolveSnakeTurn,
  validateDraftPreconditions,
} from "./draft-engine.ts";
import {
  adminOverridePickSchema,
  adminReplacePickSchema,
  adminSetDraftStateSchema,
  startDraftSchema,
} from "./draft-schemas.ts";

describe("draft-engine", () => {
  it("resolves Snake Draft order dynamically for N = 4, 5, 6, 7, 8", () => {
    for (const n of [4, 5, 6, 7, 8]) {
      const teams = Array.from({ length: n }, (_, i) => ({
        id: `t-${i + 1}`,
        draftOrder: i + 1,
      }));
      const sequence = buildPickOrderTeamIds(teams);
      assert.equal(sequence.length, 4 * n);

      const expectedR1 = Array.from({ length: n }, (_, i) => `t-${i + 1}`);
      const expectedR2 = [...expectedR1].reverse();

      assert.deepEqual(sequence.slice(0, n), expectedR1);
      assert.deepEqual(sequence.slice(n, 2 * n), expectedR2);
      assert.deepEqual(sequence.slice(2 * n, 3 * n), expectedR1);
      assert.deepEqual(sequence.slice(3 * n, 4 * n), expectedR2);

      // Verify roster slots and pickInRound per turn
      for (let i = 0; i < 4 * n; i++) {
        const turn = resolveSnakeTurn(i, n);
        assert.equal(turn.roundNumber, Math.floor(i / n) + 1);
        assert.equal(turn.targetRosterSlot, turn.roundNumber + 1);
        assert.equal(turn.pickInRound, (i % n) + 1);
      }
    }
  });

  it("throws when pickIndex or totalTeams are out of bounds", () => {
    assert.throws(() => resolveSnakeTurn(0, 3));
    assert.throws(() => resolveSnakeTurn(-1, 4));
    assert.throws(() => resolveSnakeTurn(16, 4));
  });

  it("validates preconditions (N >= 4, captains, contiguous draftOrder, 4*N pool)", () => {
    const makeFixtures = (n: number, extraPool = 0) => {
      const teams: Array<{
        id: string;
        name: string;
        tag: string;
        draftOrder: number | null;
        captainPlayerId: string | null;
      }> = Array.from({ length: n }, (_, i) => ({
        id: `team-${i + 1}`,
        name: `Team ${i + 1}`,
        tag: `T${i + 1}`,
        draftOrder: i + 1,
        captainPlayerId: `cap-${i + 1}`,
      }));
      const captains = teams.map((t, i) => ({
        id: `cap-${i + 1}`,
        tournamentId: "tour-1",
        status: "DRAFTED" as const,
        isCaptain: true,
        teamId: t.id,
        draftSlot: 1,
      }));
      const pool = Array.from({ length: 4 * n + extraPool }, (_, i) => ({
        id: `p-${i + 1}`,
        tournamentId: "tour-1",
        status: "AVAILABLE" as const,
        isCaptain: false,
        teamId: null,
        draftSlot: null,
      }));
      return { teams, players: [...captains, ...pool] };
    };

    // Valid N = 5
    const ok5 = makeFixtures(5, 2);
    const resOk = validateDraftPreconditions({
      tournamentId: "tour-1",
      ...ok5,
    });
    assert.equal(resOk.ok, true);

    // Fails when N = 3
    const bad3 = makeFixtures(3);
    const res3 = validateDraftPreconditions({
      tournamentId: "tour-1",
      ...bad3,
    });
    assert.equal(res3.ok, false);
    if (!res3.ok) assert.equal(res3.code, "MIN_TEAMS_NOT_MET");

    // Fails when a team misses captain
    const badCap = makeFixtures(4);
    badCap.teams[2]!.captainPlayerId = null;
    const resCap = validateDraftPreconditions({
      tournamentId: "tour-1",
      ...badCap,
    });
    assert.equal(resCap.ok, false);
    if (!resCap.ok) assert.equal(resCap.code, "CAPTAINS_INCOMPLETE");

    // Fails when draftOrder has gap
    const badOrder = makeFixtures(4);
    badOrder.teams[3]!.draftOrder = 5;
    const resOrder = validateDraftPreconditions({
      tournamentId: "tour-1",
      ...badOrder,
    });
    assert.equal(resOrder.ok, false);
    if (!resOrder.ok) assert.equal(resOrder.code, "INVALID_DRAFT_ORDER");

    // Fails when pool < 4 * N
    const badPool = makeFixtures(4, -1);
    const resPool = validateDraftPreconditions({
      tournamentId: "tour-1",
      ...badPool,
    });
    assert.equal(resPool.ok, false);
    if (!resPool.ok) assert.equal(resPool.code, "INSUFFICIENT_PLAYERS");
  });

  it("checks player eligibility strictly", () => {
    assert.equal(
      isPlayerEligibleForDraft(
        {
          tournamentId: "t1",
          status: "AVAILABLE",
          isCaptain: false,
          teamId: null,
        },
        "t1",
      ),
      true,
    );
    assert.equal(
      isPlayerEligibleForDraft(
        {
          tournamentId: "t1",
          status: "DRAFTED",
          isCaptain: false,
          teamId: "team-1",
        },
        "t1",
      ),
      false,
    );
    assert.equal(
      isPlayerEligibleForDraft(
        {
          tournamentId: "t1",
          status: "AVAILABLE",
          isCaptain: true,
          teamId: null,
        },
        "t1",
      ),
      false,
    );
    assert.equal(
      isPlayerEligibleForDraft(
        {
          tournamentId: "t2",
          status: "AVAILABLE",
          isCaptain: false,
          teamId: null,
        },
        "t1",
      ),
      false,
    );
  });

  it("rejects inconsistent captain assignments and duplicate draftOrder", () => {
    const teams = Array.from({ length: 4 }, (_, i) => ({
      id: `team-${i + 1}`,
      name: `Team ${i + 1}`,
      tag: `T${i + 1}`,
      draftOrder: i + 1,
      captainPlayerId: `cap-${i + 1}`,
    }));
    const captains = teams.map((t, i) => ({
      id: `cap-${i + 1}`,
      tournamentId: "tour-1",
      status: "DRAFTED" as const,
      isCaptain: true,
      teamId: t.id,
      draftSlot: 1,
    }));
    const pool = Array.from({ length: 16 }, (_, i) => ({
      id: `p-${i + 1}`,
      tournamentId: "tour-1",
      status: "AVAILABLE" as const,
      isCaptain: false,
      teamId: null,
      draftSlot: null,
    }));

    // Captain slot !== 1
    const badSlotCaptains = captains.map((c, idx) =>
      idx === 0 ? { ...c, draftSlot: 2 } : c,
    );
    const badSlotRes = validateDraftPreconditions({
      tournamentId: "tour-1",
      teams,
      players: [...badSlotCaptains, ...pool],
    });
    assert.equal(badSlotRes.ok, false);
    if (!badSlotRes.ok) assert.equal(badSlotRes.code, "CAPTAINS_INCOMPLETE");

    // Duplicate draftOrder
    const dupOrderTeams = teams.map((t, idx) =>
      idx === 3 ? { ...t, draftOrder: 1 } : t,
    );
    const dupOrderRes = validateDraftPreconditions({
      tournamentId: "tour-1",
      teams: dupOrderTeams,
      players: [...captains, ...pool],
    });
    assert.equal(dupOrderRes.ok, false);
    if (!dupOrderRes.ok) assert.equal(dupOrderRes.code, "INVALID_DRAFT_ORDER");
  });

  it("validates draft control Zod schemas", () => {
    assert.equal(
      startDraftSchema.safeParse({ tournamentId: "t1" }).success,
      true,
    );
    assert.equal(
      startDraftSchema.safeParse({ tournamentId: "" }).success,
      false,
    );

    assert.equal(
      adminOverridePickSchema.safeParse({
        tournamentId: "t1",
        playerId: "p1",
      }).success,
      true,
    );

    const replaceOk = adminReplacePickSchema.safeParse({
      tournamentId: "t1",
      pickIndex: "3",
      newPlayerId: "p2",
    });
    assert.equal(replaceOk.success, true);
    if (replaceOk.success) {
      assert.equal(replaceOk.data.pickIndex, 3);
    }
    assert.equal(
      adminReplacePickSchema.safeParse({
        tournamentId: "t1",
        pickIndex: -1,
        newPlayerId: "p2",
      }).success,
      false,
    );

    assert.equal(
      adminSetDraftStateSchema.safeParse({
        tournamentId: "t1",
        state: "PAUSED",
        remainingSeconds: 4,
      }).success,
      false,
    );
    assert.equal(
      adminSetDraftStateSchema.safeParse({
        tournamentId: "t1",
        state: "ACTIVE",
        remainingSeconds: 45,
      }).success,
      true,
    );
  });
});
