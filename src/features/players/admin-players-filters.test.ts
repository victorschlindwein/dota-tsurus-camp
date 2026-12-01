import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_ADMIN_PLAYERS_FILTER_CRITERIA,
  filterAdminPlayers,
  hasActiveAdminPlayersFilters,
  summarizeAdminPlayers,
  type FilterableAdminPlayer,
} from "./admin-players-filters.ts";

interface TestAdminPlayer extends FilterableAdminPlayer {
  id: string;
}

const SAMPLE_ADMIN_PLAYERS: readonly TestAdminPlayer[] = [
  {
    id: "p-1",
    tournamentId: "t-1",
    nickname: "Rovaris",
    steamPersonaName: "Rovaris.BR",
    steamId64: "76561198012345678",
    steamAccountId32: 52079950,
    linkedUsername: "rovaris_cap",
    linkedDisplayName: "Gabriel Rovaris",
    botLobbyReady: true,
  },
  {
    id: "p-2",
    tournamentId: "t-1",
    nickname: "MidOneSul",
    steamPersonaName: null,
    steamId64: null,
    steamAccountId32: null,
    linkedUsername: "mid_sul",
    linkedDisplayName: "Lucas Mid",
    botLobbyReady: false,
  },
  {
    id: "p-3",
    tournamentId: "t-2",
    nickname: "BrusquePos5",
    steamPersonaName: "TsurusSupport",
    steamId64: "76561198099999999",
    steamAccountId32: 139734271,
    linkedUsername: null,
    linkedDisplayName: null,
    botLobbyReady: true,
  },
  {
    id: "p-4",
    tournamentId: "t-2",
    nickname: "OfflaneZero",
    steamPersonaName: null,
    steamId64: null,
    steamAccountId32: null,
    linkedUsername: null,
    linkedDisplayName: null,
    botLobbyReady: false,
  },
];

describe("filterAdminPlayers", () => {
  it("returns all players in original order for empty or default criteria without mutating input", () => {
    const input = [...SAMPLE_ADMIN_PLAYERS];
    const snapshot = input.map((p) => p.id);

    const omitted = filterAdminPlayers(input);
    const defaults = filterAdminPlayers(
      input,
      DEFAULT_ADMIN_PLAYERS_FILTER_CRITERIA,
    );

    assert.deepEqual(
      omitted.map((p) => p.id),
      snapshot,
    );
    assert.deepEqual(
      defaults.map((p) => p.id),
      snapshot,
    );
    assert.notEqual(omitted, input);
  });

  it("filters by tournamentId", () => {
    const t1 = filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, {
      tournamentId: "t-1",
    });
    assert.deepEqual(
      t1.map((p) => p.id),
      ["p-1", "p-2"],
    );

    const t2 = filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, {
      tournamentId: "t-2",
    });
    assert.deepEqual(
      t2.map((p) => p.id),
      ["p-3", "p-4"],
    );
  });

  it("filters by Bot Lobby readiness (READY and PENDING)", () => {
    const ready = filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, {
      readiness: "READY",
    });
    assert.deepEqual(
      ready.map((p) => p.id),
      ["p-1", "p-3"],
    );

    const pending = filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, {
      readiness: "PENDING",
    });
    assert.deepEqual(
      pending.map((p) => p.id),
      ["p-2", "p-4"],
    );
  });

  it("searches across nickname, steamPersonaName, steamId64, steamAccountId32, and username (with or without @)", () => {
    assert.deepEqual(
      filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, { search: "  midonesul " }).map(
        (p) => p.id,
      ),
      ["p-2"],
    );

    assert.deepEqual(
      filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, { search: "tsurussupport" }).map(
        (p) => p.id,
      ),
      ["p-3"],
    );

    assert.deepEqual(
      filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, {
        search: "76561198012345678",
      }).map((p) => p.id),
      ["p-1"],
    );

    assert.deepEqual(
      filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, { search: "139734271" }).map(
        (p) => p.id,
      ),
      ["p-3"],
    );

    assert.deepEqual(
      filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, { search: "rovaris_cap" }).map(
        (p) => p.id,
      ),
      ["p-1"],
    );

    assert.deepEqual(
      filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, { search: "@mid_sul" }).map(
        (p) => p.id,
      ),
      ["p-2"],
    );
  });

  it("combines tournamentId, readiness, and search", () => {
    const combined = filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, {
      tournamentId: "t-2",
      readiness: "READY",
      search: "brusque",
    });
    assert.deepEqual(
      combined.map((p) => p.id),
      ["p-3"],
    );

    const noMatch = filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, {
      tournamentId: "t-1",
      readiness: "PENDING",
      search: "rovaris",
    });
    assert.deepEqual(noMatch, []);
  });
});

describe("summarizeAdminPlayers", () => {
  it("computes total, ready, and pending counts accurately", () => {
    assert.deepEqual(summarizeAdminPlayers([]), {
      total: 0,
      ready: 0,
      pending: 0,
    });

    assert.deepEqual(summarizeAdminPlayers(SAMPLE_ADMIN_PLAYERS), {
      total: 4,
      ready: 2,
      pending: 2,
    });

    const t1Only = filterAdminPlayers(SAMPLE_ADMIN_PLAYERS, {
      tournamentId: "t-1",
    });
    assert.deepEqual(summarizeAdminPlayers(t1Only), {
      total: 2,
      ready: 1,
      pending: 1,
    });
  });
});

describe("hasActiveAdminPlayersFilters", () => {
  it("returns false for default or empty criteria and true when any filter is set", () => {
    assert.equal(hasActiveAdminPlayersFilters({}), false);
    assert.equal(
      hasActiveAdminPlayersFilters(DEFAULT_ADMIN_PLAYERS_FILTER_CRITERIA),
      false,
    );
    assert.equal(hasActiveAdminPlayersFilters({ tournamentId: "t-1" }), true);
    assert.equal(hasActiveAdminPlayersFilters({ readiness: "PENDING" }), true);
    assert.equal(hasActiveAdminPlayersFilters({ search: "52079950" }), true);
  });
});
