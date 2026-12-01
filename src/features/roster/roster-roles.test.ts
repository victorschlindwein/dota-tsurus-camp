import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatPlayerRolesText,
  isValidPlayerRole,
  normalizePlayerRoles,
  parseRolesJson,
} from "../../lib/utils.ts";
import { PLAYER_ROLE_ORDER, type PlayerRole } from "../../types/domain.ts";
import { createPlayerSchema, updatePlayerSchema } from "./roster-schemas.ts";
import { hashPassword, verifyPassword } from "../../server/auth/password.ts";

describe("player roles domain helpers", () => {
  it("normalizes 1 to 5 roles with deduplication and canonical POS_1..POS_5 ordering", () => {
    assert.deepEqual(normalizePlayerRoles(["POS_1"]), ["POS_1"]);
    assert.deepEqual(normalizePlayerRoles(["POS_5", "POS_1", "POS_5"]), [
      "POS_1",
      "POS_5",
    ]);
    assert.deepEqual(normalizePlayerRoles(["POS_4", "POS_2", "POS_3"]), [
      "POS_2",
      "POS_3",
      "POS_4",
    ]);
    assert.deepEqual(
      normalizePlayerRoles(["POS_5", "POS_4", "POS_3", "POS_2", "POS_1"]),
      [...PLAYER_ROLE_ORDER],
    );
    assert.deepEqual(
      normalizePlayerRoles(["POS_3", "INVALID" as PlayerRole, "POS_1"]),
      ["POS_1", "POS_3"],
    );
  });

  it("parses roles_json defensively with canonical ordering and fallback to ['POS_1']", () => {
    assert.deepEqual(parseRolesJson('["POS_5","POS_2","POS_5"]'), [
      "POS_2",
      "POS_5",
    ]);
    assert.deepEqual(
      parseRolesJson('["POS_5","POS_4","POS_3","POS_2","POS_1"]'),
      [...PLAYER_ROLE_ORDER],
    );
    assert.deepEqual(parseRolesJson('["POS_3","BOGUS"]'), ["POS_3"]);
    assert.deepEqual(parseRolesJson("[]"), ["POS_1"]);
    assert.deepEqual(parseRolesJson('{"role":"POS_2"}'), ["POS_1"]);
    assert.deepEqual(parseRolesJson("not-valid-json"), ["POS_1"]);
  });

  it("validates roles and formats short labels including 5-role Flex", () => {
    assert.equal(isValidPlayerRole("POS_1"), true);
    assert.equal(isValidPlayerRole("POS_5"), true);
    assert.equal(isValidPlayerRole("POS_6"), false);
    assert.equal(isValidPlayerRole(null), false);

    assert.equal(formatPlayerRolesText(["POS_4", "POS_1"]), "P1, P4");
    assert.equal(
      formatPlayerRolesText(["POS_5", "POS_4", "POS_3", "POS_2", "POS_1"]),
      "Todas (P1–P5)",
    );
  });
});

describe("roster Zod schemas (createPlayerSchema & updatePlayerSchema)", () => {
  it("accepts 1..5 roles, deduplicates, and normalizes canonical order", () => {
    const res1 = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "SoloCarry",
      roles: ["POS_1"],
    });
    assert.equal(res1.success, true);
    if (res1.success) {
      assert.deepEqual(res1.data.roles, ["POS_1"]);
    }

    const resDedup = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "MultiRole",
      roles: ["POS_5", "POS_2", "POS_5", "POS_1"],
    });
    assert.equal(resDedup.success, true);
    if (resDedup.success) {
      assert.deepEqual(resDedup.data.roles, ["POS_1", "POS_2", "POS_5"]);
    }

    const resAll5 = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "FlexKing",
      roles: ["POS_5", "POS_4", "POS_3", "POS_2", "POS_1"],
    });
    assert.equal(resAll5.success, true);
    if (resAll5.success) {
      assert.deepEqual(resAll5.data.roles, [...PLAYER_ROLE_ORDER]);
    }
  });

  it("rejects empty arrays, >5 items, duplicate submission beyond 5, and invalid role values", () => {
    const emptyRes = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "NoRoles",
      roles: [],
    });
    assert.equal(emptyRes.success, false);

    const tooManyRes = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "TooMany",
      roles: ["POS_1", "POS_2", "POS_3", "POS_4", "POS_5", "POS_1"],
    });
    assert.equal(tooManyRes.success, false);

    const invalidRoleRes = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "BadRole",
      roles: ["POS_1", "COACH"],
    });
    assert.equal(invalidRoleRes.success, false);
  });

  it("validates updatePlayerSchema with optional roles and rejects empty roles", () => {
    const withoutRoles = updatePlayerSchema.safeParse({
      tournamentId: "t-1",
      playerId: "p-1",
      nickname: "Renamed",
    });
    assert.equal(withoutRoles.success, true);
    if (withoutRoles.success) {
      assert.equal(withoutRoles.data.roles, undefined);
    }

    const withRoles = updatePlayerSchema.safeParse({
      tournamentId: "t-1",
      playerId: "p-1",
      roles: ["POS_4", "POS_2"],
    });
    assert.equal(withRoles.success, true);
    if (withRoles.success) {
      assert.deepEqual(withRoles.data.roles, ["POS_2", "POS_4"]);
    }

    const withEmptyRoles = updatePlayerSchema.safeParse({
      tournamentId: "t-1",
      playerId: "p-1",
      roles: [],
    });
    assert.equal(withEmptyRoles.success, false);
  });
});

describe("password hashing helpers (scrypt)", () => {
  it("hashes with random salt and verifies in constant time", () => {
    const hashA = hashPassword("tsurus-secret-123");
    const hashB = hashPassword("tsurus-secret-123");

    assert.notEqual(hashA, hashB);
    assert.match(hashA, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.equal(verifyPassword("tsurus-secret-123", hashA), true);
    assert.equal(verifyPassword("tsurus-secret-123", hashB), true);
    assert.equal(verifyPassword("wrong-password", hashA), false);
    assert.equal(verifyPassword("", hashA), false);
    assert.equal(verifyPassword("tsurus-secret-123", "invalid-hash"), false);
  });
});
