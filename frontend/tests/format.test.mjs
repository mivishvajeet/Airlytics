import assert from "node:assert/strict";
import test from "node:test";
import {
  escapeHtml,
  formatAltitude,
  formatHeading,
  formatSpeedFromKts,
  formatSpeedNumber,
  formatUtcTime,
} from "../src/services/format.ts";

test("formatSpeedFromKts handles null and converts units accurately", () => {
  assert.equal(formatSpeedFromKts(null, "kts"), "—");
  assert.equal(formatSpeedFromKts(350.4, "kts"), "350 kts");
  assert.equal(formatSpeedFromKts(194.384, "m/s"), "100.0 m/s");
  assert.equal(formatSpeedFromKts(194.384, "km/h"), "360 km/h");
  assert.equal(formatSpeedNumber(null, "km/h"), "—");
});

test("formatAltitude distinguishes null from zero", () => {
  assert.equal(formatAltitude(null, "ft"), "—");
  assert.equal(formatAltitude(0, "ft"), "0 ft");
  assert.equal(formatAltitude(1000, "m"), "1,000 m");
  assert.equal(formatAltitude(1000, "ft"), "3,281 ft");
});

test("formatHeading produces zero-padded bearing and compass point", () => {
  assert.equal(formatHeading(null), "—");
  assert.equal(formatHeading(0), "000° N");
  assert.equal(formatHeading(90), "090° E");
  assert.equal(formatHeading(225), "225° SW");
});

test("formatUtcTime parses valid ISO timestamps and rejects invalid strings", () => {
  assert.equal(formatUtcTime(null), "—");
  assert.equal(formatUtcTime("not-a-date"), "—");
  assert.equal(formatUtcTime("2026-12-24T05:14:09+00:00"), "05:14:09 UTC");
});

test("escapeHtml neutralizes HTML injection characters", () => {
  assert.equal(
    escapeHtml(`<img src=x onerror="alert('x')">`),
    "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;",
  );
});
