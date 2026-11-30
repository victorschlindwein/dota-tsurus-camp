import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  createUserSchema,
  linkUserToPlayerSchema,
  linkUserToTeamCaptainSchema,
  loginSchema,
  normalizeUsername,
  resetUserPasswordSchema,
  updateUserSchema,
  usernameSchema,
} from "./auth-schemas.ts";
import { submitCaptainPickSchema } from "../draft/draft-schemas.ts";
import {
  buildTournamentEventsKey,
  buildTournamentLatestSeqKey,
  getRedisClient,
  getRedisEnvPrefix,
} from "../../server/realtime/redis-pubsub.ts";
import {
  calculateQstashDelaySeconds,
  resolveQstashTimeoutUrl,
  scheduleDraftTimeout,
  verifyQstashSignature,
} from "../../server/realtime/qstash-scheduler.ts";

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

describe("auth schemas & username normalization", () => {
  it("normalizes usernames with trim and lowercase", () => {
    assert.equal(normalizeUsername("  Admin.User  "), "admin.user");
    assert.equal(normalizeUsername("CAPTAIN_TSR"), "captain_tsr");

    const parsedLogin = loginSchema.safeParse({
      username: "  CapTain_A ",
      password: "secret",
    });
    assert.equal(parsedLogin.success, true);
    if (parsedLogin.success) {
      assert.equal(parsedLogin.data.username, "captain_a");
    }

    const validUsername = usernameSchema.safeParse("  Player.01-br ");
    assert.equal(validUsername.success, true);
    if (validUsername.success) {
      assert.equal(validUsername.data, "player.01-br");
    }

    const invalidUsername = usernameSchema.safeParse("user with spaces!");
    assert.equal(invalidUsername.success, false);
  });

  it("validates createUserSchema, updateUserSchema, resetUserPasswordSchema, and link schemas", () => {
    const createOk = createUserSchema.safeParse({
      username: "  Captain_One ",
      displayName: "  Capitão Um ",
      password: "password123",
      role: "CAPTAIN",
      teamId: "team-1",
    });
    assert.equal(createOk.success, true);
    if (createOk.success) {
      assert.equal(createOk.data.username, "captain_one");
      assert.equal(createOk.data.displayName, "Capitão Um");
      assert.equal(createOk.data.role, "CAPTAIN");
      assert.equal(createOk.data.mustChangePassword, false);
    }

    const shortPass = createUserSchema.safeParse({
      username: "valid_user",
      displayName: "Valid User",
      password: "123",
      role: "MEMBER",
    });
    assert.equal(shortPass.success, false);

    const updateOk = updateUserSchema.safeParse({
      userId: "user-1",
      role: "ADMIN",
      isActive: false,
      teamId: null,
      playerId: "player-2",
    });
    assert.equal(updateOk.success, true);

    const resetOk = resetUserPasswordSchema.safeParse({
      userId: "user-1",
      newPassword: "new-password-123",
      mustChangePassword: true,
    });
    assert.equal(resetOk.success, true);

    const linkPlayerOk = linkUserToPlayerSchema.safeParse({
      userId: "user-1",
      tournamentId: "tour-1",
      playerId: null,
    });
    assert.equal(linkPlayerOk.success, true);

    const linkCaptainOk = linkUserToTeamCaptainSchema.safeParse({
      userId: "user-1",
      tournamentId: "tour-1",
      teamId: "team-1",
    });
    assert.equal(linkCaptainOk.success, true);
  });

  it("validates submitCaptainPickSchema without requiring legacy URL token", () => {
    const withoutToken = submitCaptainPickSchema.safeParse({
      tournamentId: "tour-1",
      teamId: "team-1",
      playerId: "player-1",
    });
    assert.equal(withoutToken.success, true);

    const withLegacyToken = submitCaptainPickSchema.safeParse({
      tournamentId: "tour-1",
      teamId: "team-1",
      playerId: "player-1",
      token: "legacy-token",
    });
    assert.equal(withLegacyToken.success, true);
  });
});

describe("Upstash Redis environment key prefixing & graceful fallback", () => {
  it("prefixes Redis keys using VERCEL_ENV with fallback to NODE_ENV and development", () => {
    assert.equal(
      getRedisEnvPrefix({ VERCEL_ENV: "production", NODE_ENV: "production" }),
      "production",
    );
    assert.equal(
      getRedisEnvPrefix({ VERCEL_ENV: "preview", NODE_ENV: "production" }),
      "preview",
    );
    assert.equal(
      getRedisEnvPrefix({ VERCEL_ENV: "", NODE_ENV: "test" }),
      "test",
    );
    assert.equal(getRedisEnvPrefix({}), "development");

    assert.equal(
      buildTournamentLatestSeqKey("tour-123", "preview"),
      "preview:tournament:tour-123:latest_seq",
    );
    assert.equal(
      buildTournamentEventsKey("tour-123", "production"),
      "production:tournament:tour-123:events",
    );
  });

  it("returns null gracefully from getRedisClient when env vars are missing", () => {
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    const prevKvUrl = process.env.UPSTASH_REDIS_KV_REST_API_URL;
    const prevKvToken = process.env.UPSTASH_REDIS_KV_REST_API_TOKEN;

    try {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      delete process.env.UPSTASH_REDIS_KV_REST_API_URL;
      delete process.env.UPSTASH_REDIS_KV_REST_API_TOKEN;
      assert.equal(getRedisClient(), null);
    } finally {
      if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevToken !== undefined)
        process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
      if (prevKvUrl !== undefined)
        process.env.UPSTASH_REDIS_KV_REST_API_URL = prevKvUrl;
      if (prevKvToken !== undefined)
        process.env.UPSTASH_REDIS_KV_REST_API_TOKEN = prevKvToken;
    }
  });
});

describe("QStash scheduler & signature verification", () => {
  it("computes delay seconds clamped to at least 1s and resolves timeout URL", () => {
    const now = 1_700_000_000_000;
    assert.equal(calculateQstashDelaySeconds(now + 15_200, now), 16);
    assert.equal(calculateQstashDelaySeconds(now - 5_000, now), 1);

    assert.equal(
      resolveQstashTimeoutUrl({
        NEXT_PUBLIC_APP_URL: "https://tsurus-camp.vercel.app/",
      }),
      "https://tsurus-camp.vercel.app/api/internal/draft/timeout",
    );
    assert.equal(resolveQstashTimeoutUrl({}), null);
  });

  it("returns null without throwing when QStash env vars are missing", async () => {
    const prevToken = process.env.QSTASH_TOKEN;
    const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;

    try {
      delete process.env.QSTASH_TOKEN;
      delete process.env.NEXT_PUBLIC_APP_URL;
      const messageId = await scheduleDraftTimeout({
        tournamentId: "tour-1",
        expectedPickIndex: 0,
        expectedVersion: 1,
        turnEndsAt: Date.now() + 30_000,
      });
      assert.equal(messageId, null);
    } finally {
      if (prevToken !== undefined) process.env.QSTASH_TOKEN = prevToken;
      if (prevAppUrl !== undefined)
        process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
    }
  });

  it("verifies valid Upstash-Signature JWTs and rejects invalid/missing signatures or keys", async () => {
    const body = JSON.stringify({
      tournamentId: "tour-1",
      expectedPickIndex: 2,
      expectedVersion: 4,
    });
    const url = "https://tsurus-camp.vercel.app/api/internal/draft/timeout";
    const env = {
      QSTASH_CURRENT_SIGNING_KEY: "sig_current_super_secret_key_for_test_123",
      QSTASH_NEXT_SIGNING_KEY: "sig_next_super_secret_key_for_test_456",
      NEXT_PUBLIC_APP_URL: "https://tsurus-camp.vercel.app",
    };

    const validSigCurrent = signTestQstashJwt({
      signingKey: env.QSTASH_CURRENT_SIGNING_KEY,
      body,
      sub: url,
    });
    assert.equal(
      await verifyQstashSignature({ signature: validSigCurrent, body, env }),
      true,
    );

    const validSigNext = signTestQstashJwt({
      signingKey: env.QSTASH_NEXT_SIGNING_KEY,
      body,
      sub: url,
    });
    assert.equal(
      await verifyQstashSignature({ signature: validSigNext, body, env }),
      true,
    );

    // Rejects tampered body
    assert.equal(
      await verifyQstashSignature({
        signature: validSigCurrent,
        body: JSON.stringify({
          tournamentId: "tour-1",
          expectedPickIndex: 99,
          expectedVersion: 4,
        }),
        env,
      }),
      false,
    );

    // Rejects wrong URL subject
    const wrongUrlSig = signTestQstashJwt({
      signingKey: env.QSTASH_CURRENT_SIGNING_KEY,
      body,
      sub: "https://evil.example.com/api/internal/draft/timeout",
    });
    assert.equal(
      await verifyQstashSignature({ signature: wrongUrlSig, body, env }),
      false,
    );

    // Rejects expired signature
    const expiredSig = signTestQstashJwt({
      signingKey: env.QSTASH_CURRENT_SIGNING_KEY,
      body,
      sub: url,
      expOffsetSeconds: -60,
    });
    assert.equal(
      await verifyQstashSignature({ signature: expiredSig, body, env }),
      false,
    );

    // Rejects missing signature or missing keys
    assert.equal(
      await verifyQstashSignature({ signature: null, body, env }),
      false,
    );
    assert.equal(
      await verifyQstashSignature({
        signature: validSigCurrent,
        body,
        env: {},
      }),
      false,
    );
  });
});
