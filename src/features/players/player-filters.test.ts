import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PLAYER_FILTER_CRITERIA,
  filterPlayers,
  hasActivePlayerFilters,
  type FilterablePlayer,
} from "./player-filters.ts";
import { PLAYER_ROLE_ORDER, type PlayerDTO } from "../../types/domain.ts";

interface TestPlayer extends FilterablePlayer {
  id: string;
}

const SAMPLE_PLAYERS: readonly TestPlayer[] = [
  {
    id: "p-1",
    nickname: "ArteezyBR",
    roles: ["POS_1"],
    status: "AVAILABLE",
    name: "Arthur Silva",
  },
  {
    id: "p-2",
    nickname: "TopsonSul",
    roles: ["POS_2", "POS_4"],
    status: "AVAILABLE",
    displayName: "Topias Oliveira",
  },
  {
    id: "p-3",
    nickname: "CebTsuru",
    roles: ["POS_3", "POS_4", "POS_5"],
    status: "DRAFTED",
    steamPersonaName: "Sébastien Brusque",
  },
  {
    id: "p-4",
    nickname: "FlexMaster",
    roles: [...PLAYER_ROLE_ORDER],
    status: "AVAILABLE",
  },
  {
    id: "p-5",
    nickname: "PuppeyDrafted",
    roles: ["POS_4", "POS_5"],
    status: "DRAFTED",
    name: "Clement Souza",
  },
];

describe("filterPlayers", () => {
  it("returns all players in original order for empty or default criteria without mutating input", () => {
    const input = [...SAMPLE_PLAYERS];
    const snapshot = input.map((player) => player.id);

    const omittedResult = filterPlayers(input);
    const defaultResult = filterPlayers(input, DEFAULT_PLAYER_FILTER_CRITERIA);

    assert.deepEqual(
      omittedResult.map((player) => player.id),
      snapshot,
    );
    assert.deepEqual(
      defaultResult.map((player) => player.id),
      snapshot,
    );
    assert.notEqual(omittedResult, input);
    assert.deepEqual(
      input.map((player) => player.id),
      snapshot,
    );
  });

  it("filters by a single role", () => {
    const result = filterPlayers(SAMPLE_PLAYERS, { roles: ["POS_1"] });
    assert.deepEqual(
      result.map((player) => player.id),
      ["p-1", "p-4"],
    );
  });

  it("filters multiple roles in OR mode (default and explicit)", () => {
    const implicitOr = filterPlayers(SAMPLE_PLAYERS, {
      roles: ["POS_1", "POS_2"],
    });
    const explicitOr = filterPlayers(SAMPLE_PLAYERS, {
      roles: ["POS_1", "POS_2"],
      roleMode: "OR",
    });

    assert.deepEqual(
      implicitOr.map((player) => player.id),
      ["p-1", "p-2", "p-4"],
    );
    assert.deepEqual(
      explicitOr.map((player) => player.id),
      ["p-1", "p-2", "p-4"],
    );
  });

  it("filters multiple roles in AND mode (including Flex player vs partial roles)", () => {
    const twoRolesAnd = filterPlayers(SAMPLE_PLAYERS, {
      roles: ["POS_4", "POS_5"],
      roleMode: "AND",
    });
    assert.deepEqual(
      twoRolesAnd.map((player) => player.id),
      ["p-3", "p-4", "p-5"],
    );

    const threeRolesAnd = filterPlayers(SAMPLE_PLAYERS, {
      roles: ["POS_2", "POS_4", "POS_5"],
      roleMode: "AND",
    });
    assert.deepEqual(
      threeRolesAnd.map((player) => player.id),
      ["p-4"],
    );

    const allFiveAnd = filterPlayers(SAMPLE_PLAYERS, {
      roles: [...PLAYER_ROLE_ORDER],
      roleMode: "AND",
    });
    assert.deepEqual(
      allFiveAnd.map((player) => player.id),
      ["p-4"],
    );
  });

  it("performs case-insensitive search across nickname and optional name fields with trimming", () => {
    const byNickname = filterPlayers(SAMPLE_PLAYERS, {
      search: "  arteezy  ",
    });
    assert.deepEqual(
      byNickname.map((player) => player.id),
      ["p-1"],
    );

    const byName = filterPlayers(SAMPLE_PLAYERS, {
      search: "SILVA",
    });
    assert.deepEqual(
      byName.map((player) => player.id),
      ["p-1"],
    );

    const byDisplayName = filterPlayers(SAMPLE_PLAYERS, {
      search: "topias",
    });
    assert.deepEqual(
      byDisplayName.map((player) => player.id),
      ["p-2"],
    );

    const bySteamPersona = filterPlayers(SAMPLE_PLAYERS, {
      search: "BRUSQUE",
    });
    assert.deepEqual(
      bySteamPersona.map((player) => player.id),
      ["p-3"],
    );

    const whitespaceOnly = filterPlayers(SAMPLE_PLAYERS, {
      search: "   \t  ",
    });
    assert.equal(whitespaceOnly.length, SAMPLE_PLAYERS.length);
  });

  it("filters out DRAFTED players when onlyAvailable is true", () => {
    const availableOnly = filterPlayers(SAMPLE_PLAYERS, {
      onlyAvailable: true,
    });
    assert.deepEqual(
      availableOnly.map((player) => player.id),
      ["p-1", "p-2", "p-4"],
    );

    const allStatuses = filterPlayers(SAMPLE_PLAYERS, {
      onlyAvailable: false,
    });
    assert.equal(allStatuses.length, SAMPLE_PLAYERS.length);
  });

  it("combines roles, roleMode, search, and onlyAvailable", () => {
    const orCombined = filterPlayers(SAMPLE_PLAYERS, {
      roles: ["POS_3", "POS_4"],
      roleMode: "OR",
      search: "tsuru",
      onlyAvailable: false,
    });
    assert.deepEqual(
      orCombined.map((player) => player.id),
      ["p-3"],
    );

    const orCombinedAvailableOnly = filterPlayers(SAMPLE_PLAYERS, {
      roles: ["POS_3", "POS_4"],
      roleMode: "OR",
      search: "tsuru",
      onlyAvailable: true,
    });
    assert.deepEqual(orCombinedAvailableOnly, []);

    const andCombined = filterPlayers(SAMPLE_PLAYERS, {
      roles: ["POS_4", "POS_5"],
      roleMode: "AND",
      search: "master",
      onlyAvailable: true,
    });
    assert.deepEqual(
      andCombined.map((player) => player.id),
      ["p-4"],
    );
  });

  it("works directly with PlayerDTO arrays", () => {
    const dtos: PlayerDTO[] = [
      {
        id: "dto-1",
        tournamentId: "t-1",
        nickname: "CarryOne",
        mmr: 5000,
        rankLabel: "Divine",
        roles: ["POS_1"],
        status: "AVAILABLE",
        teamId: null,
        isCaptain: false,
        draftSlot: null,
      },
      {
        id: "dto-2",
        tournamentId: "t-1",
        nickname: "HardSup",
        mmr: null,
        rankLabel: null,
        roles: ["POS_5"],
        status: "DRAFTED",
        teamId: "team-1",
        isCaptain: true,
        draftSlot: 1,
      },
    ];

    const filtered = filterPlayers(dtos, {
      roles: ["POS_1"],
      onlyAvailable: true,
    });
    assert.deepEqual(
      filtered.map((player) => player.id),
      ["dto-1"],
    );
  });
});

describe("hasActivePlayerFilters", () => {
  it("returns false for default or empty criteria", () => {
    assert.equal(hasActivePlayerFilters({}), false);
    assert.equal(hasActivePlayerFilters(DEFAULT_PLAYER_FILTER_CRITERIA), false);
    assert.equal(
      hasActivePlayerFilters({
        roles: [],
        roleMode: "AND",
        search: "   ",
        onlyAvailable: false,
      }),
      false,
    );
  });

  it("returns true when roles, search, or onlyAvailable is active", () => {
    assert.equal(hasActivePlayerFilters({ roles: ["POS_1"] }), true);
    assert.equal(hasActivePlayerFilters({ search: "ceb" }), true);
    assert.equal(hasActivePlayerFilters({ onlyAvailable: true }), true);
    assert.equal(
      hasActivePlayerFilters({
        roles: ["POS_2", "POS_4"],
        roleMode: "AND",
        search: "top",
        onlyAvailable: true,
      }),
      true,
    );
  });
});
