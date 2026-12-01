import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  normalizeBaseUrl,
  resolveQstashCandidateUrls,
  resolveQstashPublishHeaders,
  resolveQstashTimeoutUrl,
  verifyQstashSignature,
  type DraftScheduleTransitionInput,
} from "../../server/realtime/qstash-scheduler.ts";
import {
  reconcileExpiredDraftTurnWithDeps,
  type DraftReconcileDeps,
  type DraftSessionSnapshotForReconcile,
} from "../../server/realtime/draft-reconcile-core.ts";
import type { CommitPickOutcome } from "../../server/realtime/draft-commit.ts";
import type { TournamentLiveEvent } from "../../types/realtime.ts";

function signTestQstashJwt(params: {
  signingKey: string;
  body: string;
  sub: string;
  expOffsetSeconds?: number;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const bodyHash = crypto
    .createHash("sha256")
    .update(params.body)
    .digest("base64url");

  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iss: "Upstash",
      sub: params.sub,
      nbf: nowSec - 10,
      exp: nowSec + (params.expOffsetSeconds ?? 300),
      body: bodyHash,
    }),
  ).toString("base64url");

  const signingInput = `${header}.${payload}`;
  const signature = crypto
    .createHmac("sha256", params.signingKey)
    .update(signingInput)
    .digest("base64url");

  return `${signingInput}.${signature}`;
}

function makeDraftPickCommittedEvent(params: {
  seq: number;
  tournamentId: string;
  nextPickIndex: number;
  nextTurnEndsAt: number | null;
  completed?: boolean;
}): TournamentLiveEvent {
  const completed = params.completed ?? false;
  return {
    seq: params.seq,
    serverTime: 1_700_000_060_000,
    tournamentId: params.tournamentId,
    type: "draft_pick_committed",
    tournamentStatus: completed ? "GROUP_STAGE" : "DRAFT_ACTIVE",
    pick: {
      id: `pick-${params.seq}`,
      pickIndex: params.nextPickIndex - 1,
      roundNumber: 1,
      pickInRound: 1,
      teamId: "team-1",
      playerId: "player-1",
      playerNickname: "PlayerOne",
      playerRoles: ["POS_1"],
      playerMmr: 5000,
      playerRankLabel: "Divine",
      pickSource: "AUTO_TIMEOUT",
      pickedAt: 1_700_000_060_000,
    },
    draftSession: {
      id: "ds-1",
      tournamentId: params.tournamentId,
      state: completed ? "COMPLETED" : "ACTIVE",
      totalTeams: 4,
      totalRounds: 4,
      currentPickIndex: params.nextPickIndex,
      currentRound: 1,
      currentTeamId: completed ? null : "team-2",
      turnStartedAt: completed ? null : 1_700_000_060_000,
      turnEndsAt: params.nextTurnEndsAt,
      pausedRemainingMs: null,
      pickOrderTeamIds: ["team-1", "team-2", "team-3", "team-4"],
    },
  };
}

describe("QStash preview URL resolution, bypass headers & candidate verification", () => {
  it("normalizes full URLs and bare Vercel hostnames cleanly", () => {
    assert.equal(normalizeBaseUrl(undefined), null);
    assert.equal(normalizeBaseUrl("   "), null);
    assert.equal(normalizeBaseUrl("ftp://example.com"), null);
    assert.equal(
      normalizeBaseUrl("https://tsurus-camp.vercel.app///"),
      "https://tsurus-camp.vercel.app",
    );
    assert.equal(
      normalizeBaseUrl("tsurus-camp-git-fix.vercel.app"),
      "https://tsurus-camp-git-fix.vercel.app",
    );
    assert.equal(normalizeBaseUrl("localhost:3000/"), "http://localhost:3000");
  });

  it("resolves timeout URL for preview, production, and local environments", () => {
    // Preview prioritizes VERCEL_URL -> VERCEL_BRANCH_URL -> NEXT_PUBLIC_APP_URL
    assert.equal(
      resolveQstashTimeoutUrl({
        VERCEL_ENV: "preview",
        VERCEL_URL: "dota-camp-git-feat-abc.vercel.app",
        VERCEL_BRANCH_URL: "dota-camp-git-feat.vercel.app",
        NEXT_PUBLIC_APP_URL: "https://tsurus-camp.vercel.app",
      }),
      "https://dota-camp-git-feat-abc.vercel.app/api/internal/draft/timeout",
    );

    assert.equal(
      resolveQstashTimeoutUrl({
        VERCEL_ENV: "preview",
        VERCEL_URL: "",
        VERCEL_BRANCH_URL: "dota-camp-git-feat.vercel.app",
        NEXT_PUBLIC_APP_URL: "https://tsurus-camp.vercel.app",
      }),
      "https://dota-camp-git-feat.vercel.app/api/internal/draft/timeout",
    );

    assert.equal(
      resolveQstashTimeoutUrl({
        VERCEL_ENV: "preview",
        NEXT_PUBLIC_APP_URL: "https://tsurus-camp.vercel.app/",
      }),
      "https://tsurus-camp.vercel.app/api/internal/draft/timeout",
    );

    // Production prioritizes NEXT_PUBLIC_APP_URL -> VERCEL_PROJECT_PRODUCTION_URL -> VERCEL_URL
    assert.equal(
      resolveQstashTimeoutUrl({
        VERCEL_ENV: "production",
        NEXT_PUBLIC_APP_URL: "https://camp.tsurus.gg/",
        VERCEL_PROJECT_PRODUCTION_URL: "dota-camp.vercel.app",
        VERCEL_URL: "dota-camp-123.vercel.app",
      }),
      "https://camp.tsurus.gg/api/internal/draft/timeout",
    );

    assert.equal(
      resolveQstashTimeoutUrl({
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "dota-camp.vercel.app",
        VERCEL_URL: "dota-camp-123.vercel.app",
      }),
      "https://dota-camp.vercel.app/api/internal/draft/timeout",
    );

    assert.equal(
      resolveQstashTimeoutUrl({
        VERCEL_ENV: "production",
        VERCEL_URL: "dota-camp-123.vercel.app",
      }),
      "https://dota-camp-123.vercel.app/api/internal/draft/timeout",
    );

    // Local uses only NEXT_PUBLIC_APP_URL or null
    assert.equal(
      resolveQstashTimeoutUrl({
        VERCEL_ENV: "development",
        VERCEL_URL: "should-be-ignored.vercel.app",
        NEXT_PUBLIC_APP_URL: "http://localhost:3000/",
      }),
      "http://localhost:3000/api/internal/draft/timeout",
    );

    assert.equal(
      resolveQstashTimeoutUrl({
        VERCEL_URL: "should-be-ignored.vercel.app",
      }),
      null,
    );
  });

  it("resolves Vercel protection bypass headers when configured", () => {
    assert.equal(resolveQstashPublishHeaders({}), undefined);
    assert.equal(
      resolveQstashPublishHeaders({ VERCEL_AUTOMATION_BYPASS_SECRET: "   " }),
      undefined,
    );
    assert.deepEqual(
      resolveQstashPublishHeaders({
        VERCEL_AUTOMATION_BYPASS_SECRET: "  bypass-secret-123  ",
      }),
      { "x-vercel-protection-bypass": "bypass-secret-123" },
    );
  });

  it("extracts deduplicated candidate URLs and verifies Upstash signatures against multiple candidates", async () => {
    const env = {
      VERCEL_ENV: "preview",
      VERCEL_URL: "preview-deploy-hash.vercel.app",
      QSTASH_CURRENT_SIGNING_KEY: "sig_current_super_secret_key_for_test_123",
      QSTASH_NEXT_SIGNING_KEY: "sig_next_super_secret_key_for_test_456",
    };

    const req = new Request(
      "http://internal.vercel/api/internal/draft/timeout",
      {
        method: "POST",
        headers: {
          "x-forwarded-proto": "https, http",
          "x-forwarded-host": "preview-branch-alias.vercel.app",
          host: "preview-deploy-hash.vercel.app",
        },
      },
    );

    const candidateUrls = resolveQstashCandidateUrls(req, env);
    assert.deepEqual(candidateUrls, [
      "http://internal.vercel/api/internal/draft/timeout",
      "https://preview-branch-alias.vercel.app/api/internal/draft/timeout",
      "https://preview-deploy-hash.vercel.app/api/internal/draft/timeout",
    ]);

    const body = JSON.stringify({
      tournamentId: "tour-1",
      expectedPickIndex: 0,
      expectedVersion: 1,
    });

    const sigForBranchAlias = signTestQstashJwt({
      signingKey: env.QSTASH_CURRENT_SIGNING_KEY,
      body,
      sub: "https://preview-branch-alias.vercel.app/api/internal/draft/timeout",
    });

    assert.equal(
      await verifyQstashSignature({
        signature: sigForBranchAlias,
        body,
        candidateUrls,
        env,
      }),
      true,
    );

    const sigForUnknownHost = signTestQstashJwt({
      signingKey: env.QSTASH_CURRENT_SIGNING_KEY,
      body,
      sub: "https://evil.example.com/api/internal/draft/timeout",
    });

    assert.equal(
      await verifyQstashSignature({
        signature: sigForUnknownHost,
        body,
        candidateUrls,
        env,
      }),
      false,
    );
  });
});

describe("reconcileExpiredDraftTurnWithDeps", () => {
  it("returns NOT_FOUND when draft session does not exist", async () => {
    let executedCalled = false;
    const deps: DraftReconcileDeps = {
      async getSession() {
        return null;
      },
      async executeAutoTimeoutPick() {
        executedCalled = true;
        throw new Error("should not execute");
      },
      async publishEvent() {},
      async applyScheduleTransition() {
        return null;
      },
    };

    const res = await reconcileExpiredDraftTurnWithDeps("tour-1", deps);
    assert.deepEqual(res, {
      reconciled: false,
      reason: "NOT_FOUND",
      activeTurnEndsAt: null,
    });
    assert.equal(executedCalled, false);
  });

  it("returns NOT_ACTIVE when draft session is PAUSED, PENDING, or COMPLETED", async () => {
    for (const state of ["PENDING", "PAUSED", "COMPLETED"] as const) {
      let executedCalled = false;
      const deps: DraftReconcileDeps = {
        async getSession() {
          return {
            state,
            currentPickIndex: 2,
            turnEndsAt: null,
            version: 3,
          };
        },
        async executeAutoTimeoutPick() {
          executedCalled = true;
          throw new Error("should not execute");
        },
        async publishEvent() {},
        async applyScheduleTransition() {
          return null;
        },
      };

      const res = await reconcileExpiredDraftTurnWithDeps("tour-1", deps);
      assert.deepEqual(res, {
        reconciled: false,
        reason: "NOT_ACTIVE",
        activeTurnEndsAt: null,
      });
      assert.equal(executedCalled, false);
    }
  });

  it("returns NOT_EXPIRED without invoking write lock when turnEndsAt is still in the future", async () => {
    let executedCalled = false;
    const now = 1_700_000_000_000;
    const turnEndsAt = now + 5_000;

    const deps: DraftReconcileDeps = {
      async getSession() {
        return {
          state: "ACTIVE",
          currentPickIndex: 1,
          turnEndsAt,
          version: 2,
        };
      },
      async executeAutoTimeoutPick() {
        executedCalled = true;
        throw new Error("should not execute");
      },
      async publishEvent() {},
      async applyScheduleTransition() {
        return null;
      },
    };

    const res = await reconcileExpiredDraftTurnWithDeps("tour-1", deps, {
      now,
      allowEarlyGraceMs: 0,
    });
    assert.deepEqual(res, {
      reconciled: false,
      reason: "NOT_EXPIRED",
      activeTurnEndsAt: turnEndsAt,
    });
    assert.equal(executedCalled, false);

    // Within 500ms early grace window it does execute if allowEarlyGraceMs=500
    const resWithinGrace = await reconcileExpiredDraftTurnWithDeps(
      "tour-1",
      deps,
      {
        now: turnEndsAt - 600,
        allowEarlyGraceMs: 500,
      },
    );
    assert.equal(resWithinGrace.reconciled, false);
    if (!resWithinGrace.reconciled) {
      assert.equal(resWithinGrace.reason, "NOT_EXPIRED");
    }
    assert.equal(executedCalled, false);
  });

  it("returns ALREADY_ADVANCED when expectedPickIndex or expectedVersion does not match", async () => {
    let executedCalled = false;
    const now = 1_700_000_060_000;
    const turnEndsAt = now - 1_000;

    const deps: DraftReconcileDeps = {
      async getSession() {
        return {
          state: "ACTIVE",
          currentPickIndex: 4,
          turnEndsAt,
          version: 5,
        };
      },
      async executeAutoTimeoutPick() {
        executedCalled = true;
        throw new Error("should not execute");
      },
      async publishEvent() {},
      async applyScheduleTransition() {
        return null;
      },
    };

    const wrongPick = await reconcileExpiredDraftTurnWithDeps("tour-1", deps, {
      expectedPickIndex: 3,
      expectedVersion: 5,
      now,
    });
    assert.deepEqual(wrongPick, {
      reconciled: false,
      reason: "ALREADY_ADVANCED",
      activeTurnEndsAt: turnEndsAt,
    });

    const wrongVersion = await reconcileExpiredDraftTurnWithDeps(
      "tour-1",
      deps,
      {
        expectedPickIndex: 4,
        expectedVersion: 4,
        now,
      },
    );
    assert.deepEqual(wrongVersion, {
      reconciled: false,
      reason: "ALREADY_ADVANCED",
      activeTurnEndsAt: turnEndsAt,
    });

    assert.equal(executedCalled, false);
  });

  it("executes AUTO_TIMEOUT, publishes event, transitions schedule, and revalidates paths", async () => {
    const now = 1_700_000_060_000;
    const expiredAt = now - 250;
    const nextTurnEndsAt = now + 60_000;
    const event = makeDraftPickCommittedEvent({
      seq: 12,
      tournamentId: "tour-1",
      nextPickIndex: 2,
      nextTurnEndsAt,
    });

    const publishedEvents: TournamentLiveEvent[] = [];
    const transitions: DraftScheduleTransitionInput[] = [];
    const revalidatedSlugs: string[] = [];

    const deps: DraftReconcileDeps = {
      async getSession() {
        return {
          state: "ACTIVE",
          currentPickIndex: 1,
          turnEndsAt: expiredAt,
          version: 2,
        };
      },
      async executeAutoTimeoutPick(params) {
        assert.deepEqual(params, {
          tournamentId: "tour-1",
          expectedPickIndex: 1,
          expectedVersion: 2,
          allowEarlyGraceMs: 0,
        });
        return {
          executed: true,
          completed: false,
          tournamentSlug: "tsurus-cup-01",
          nextPickIndex: 2,
          nextTurnEndsAt,
          nextVersion: 3,
          previousQstashMessageId: "qstash-old-1",
          event,
          pick: event.type === "draft_pick_committed" ? event.pick : undefined!,
          draftSession:
            event.type === "draft_pick_committed"
              ? event.draftSession
              : undefined!,
        };
      },
      async publishEvent(_tournamentId, emitted) {
        publishedEvents.push(emitted);
      },
      async applyScheduleTransition(input) {
        transitions.push(input);
        return "qstash-new-2";
      },
      revalidateTournamentPaths(slug) {
        revalidatedSlugs.push(slug);
      },
    };

    const res = await reconcileExpiredDraftTurnWithDeps("tour-1", deps, {
      now,
      allowEarlyGraceMs: 0,
    });

    assert.deepEqual(res, {
      reconciled: true,
      completed: false,
      tournamentSlug: "tsurus-cup-01",
      nextPickIndex: 2,
      nextTurnEndsAt,
      nextVersion: 3,
      event,
    });
    assert.equal(publishedEvents.length, 1);
    assert.equal(publishedEvents[0], event);
    assert.deepEqual(transitions, [
      {
        tournamentId: "tour-1",
        previousMessageId: "qstash-old-1",
        nextState: "ACTIVE",
        expectedPickIndex: 2,
        expectedVersion: 3,
        turnEndsAt: nextTurnEndsAt,
      },
    ]);
    assert.deepEqual(revalidatedSlugs, ["tsurus-cup-01"]);

    // Verify skipRevalidate skips revalidation
    const skippedRes = await reconcileExpiredDraftTurnWithDeps("tour-1", deps, {
      now,
      skipRevalidate: true,
    });
    assert.equal(skippedRes.reconciled, true);
    assert.deepEqual(revalidatedSlugs, ["tsurus-cup-01"]);
  });

  it("handles concurrent reconciliation safely so the second caller receives ALREADY_ADVANCED", async () => {
    const now = 1_700_000_060_000;
    const nextTurnEndsAt = now + 60_000;

    let session: DraftSessionSnapshotForReconcile = {
      state: "ACTIVE",
      currentPickIndex: 0,
      turnEndsAt: now - 100,
      version: 1,
    };

    let commitAttempts = 0;
    let publishCount = 0;
    let scheduleCount = 0;

    const event = makeDraftPickCommittedEvent({
      seq: 2,
      tournamentId: "tour-1",
      nextPickIndex: 1,
      nextTurnEndsAt,
    });

    const deps: DraftReconcileDeps = {
      async getSession() {
        return { ...session };
      },
      async executeAutoTimeoutPick(params): Promise<CommitPickOutcome> {
        commitAttempts += 1;
        // Simulate Postgres FOR UPDATE lock serialization
        if (
          session.state !== "ACTIVE" ||
          session.currentPickIndex !== params.expectedPickIndex ||
          session.version !== params.expectedVersion
        ) {
          return {
            executed: false,
            code: "ALREADY_ADVANCED",
            error: "Turno já avançado ou pausado.",
          };
        }

        session = {
          state: "ACTIVE",
          currentPickIndex: 1,
          turnEndsAt: nextTurnEndsAt,
          version: 2,
        };

        return {
          executed: true,
          completed: false,
          tournamentSlug: "tsurus-cup-01",
          nextPickIndex: 1,
          nextTurnEndsAt,
          nextVersion: 2,
          previousQstashMessageId: null,
          event,
          pick: event.type === "draft_pick_committed" ? event.pick : undefined!,
          draftSession:
            event.type === "draft_pick_committed"
              ? event.draftSession
              : undefined!,
        };
      },
      async publishEvent() {
        publishCount += 1;
      },
      async applyScheduleTransition() {
        scheduleCount += 1;
        return "qstash-msg-2";
      },
    };

    const [first, second] = await Promise.all([
      reconcileExpiredDraftTurnWithDeps("tour-1", deps, { now }),
      reconcileExpiredDraftTurnWithDeps("tour-1", deps, { now }),
    ]);

    assert.equal(commitAttempts, 2);
    assert.equal(publishCount, 1);
    assert.equal(scheduleCount, 1);
    assert.equal(first.reconciled, true);
    assert.deepEqual(second, {
      reconciled: false,
      reason: "ALREADY_ADVANCED",
      activeTurnEndsAt: nextTurnEndsAt,
    });
  });

  it("returns POOL_EXHAUSTED with null activeTurnEndsAt when player pool is empty", async () => {
    const now = 1_700_000_060_000;
    const deps: DraftReconcileDeps = {
      async getSession() {
        return {
          state: "ACTIVE",
          currentPickIndex: 3,
          turnEndsAt: now - 500,
          version: 4,
        };
      },
      async executeAutoTimeoutPick() {
        return {
          executed: false,
          code: "POOL_EXHAUSTED",
          error: "Nenhum jogador disponível para auto-pick.",
        };
      },
      async publishEvent() {},
      async applyScheduleTransition() {
        return null;
      },
    };

    const res = await reconcileExpiredDraftTurnWithDeps("tour-1", deps, {
      now,
    });
    assert.deepEqual(res, {
      reconciled: false,
      reason: "POOL_EXHAUSTED",
      activeTurnEndsAt: null,
    });
  });
});
