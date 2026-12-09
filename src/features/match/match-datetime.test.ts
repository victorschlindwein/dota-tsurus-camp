import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatSaoPaulo, parseSaoPauloLocalToUtc } from "../../lib/datetime.ts";

describe("datetime: parseSaoPauloLocalToUtc (Spec 09 §3.1)", () => {
  it("interprets datetime-local input in America/Sao_Paulo, not in the process time zone", () => {
    assert.equal(
      parseSaoPauloLocalToUtc("2026-12-12T20:00").toISOString(),
      "2026-12-12T23:00:00.000Z",
    );
  });

  it("crosses the UTC day boundary correctly", () => {
    assert.equal(
      parseSaoPauloLocalToUtc("2026-12-31T22:30").toISOString(),
      "2027-01-01T01:30:00.000Z",
    );
    assert.equal(
      parseSaoPauloLocalToUtc("2027-01-01T00:00").toISOString(),
      "2027-01-01T03:00:00.000Z",
    );
  });

  it("uses the historical offset when Brazil still had daylight saving time (Intl-based, no fixed -03:00)", () => {
    // Jan/2018: horário de verão em vigor em São Paulo (UTC-2).
    assert.equal(
      parseSaoPauloLocalToUtc("2018-01-15T20:00").toISOString(),
      "2018-01-15T22:00:00.000Z",
    );
  });

  it("rejects malformed and nonexistent dates", () => {
    for (const bad of [
      "",
      "2026-12-12",
      "2026-12-12 20:00",
      "2026-12-12T20:00:00Z",
      "2026-02-30T10:00",
      "2026-13-01T10:00",
      "2026-12-12T24:00",
      "2026-12-12T20:60",
    ]) {
      assert.throws(() => parseSaoPauloLocalToUtc(bad), RangeError, bad);
    }
  });

  it("rejects a wall-clock time skipped by a daylight-saving transition", () => {
    // 2018-11-04 00:00 não existiu em São Paulo (relógio pulou para 01:00).
    assert.throws(
      () => parseSaoPauloLocalToUtc("2018-11-04T00:30"),
      RangeError,
    );
  });
});

describe("datetime: formatSaoPaulo", () => {
  it("round-trips formatSaoPaulo(parse(x), 'input') === x", () => {
    for (const local of [
      "2026-12-12T20:00",
      "2026-01-01T00:00",
      "2026-06-30T23:59",
      "2027-03-15T09:05",
      "2018-01-15T20:00",
    ]) {
      assert.equal(
        formatSaoPaulo(parseSaoPauloLocalToUtc(local), "input"),
        local,
      );
    }
  });

  it("formats epoch ms in Brasília time regardless of the host time zone", () => {
    const epoch = Date.parse("2026-12-12T23:00:05.000Z");
    assert.equal(formatSaoPaulo(epoch), "12/12/2026 20:00");
    assert.equal(formatSaoPaulo(epoch, "datetime"), "12/12/2026 20:00");
    assert.equal(formatSaoPaulo(epoch, "short"), "12/12 20:00");
    assert.equal(formatSaoPaulo(epoch, "short-seconds"), "12/12 20:00:05");
    assert.equal(formatSaoPaulo(epoch, "date"), "12/12/2026");
    assert.equal(formatSaoPaulo(epoch, "time"), "20:00");
    assert.match(formatSaoPaulo(epoch, "long"), /^sáb\.?, 12\/12\/2026 20:00$/);
  });

  it("accepts Date instances and handles midnight UTC (previous day in São Paulo)", () => {
    assert.equal(
      formatSaoPaulo(new Date("2027-01-01T00:00:00.000Z"), "datetime"),
      "31/12/2026 21:00",
    );
  });
});
