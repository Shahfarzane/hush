import assert from "node:assert/strict";
import { test } from "node:test";
import { isWall, withRetry, worseSites } from "./corpus-compare.js";

const run = (statuses) =>
  Object.entries(statuses).map(([name, status]) => ({ name, status }));

test("a site that stops being answered did worse", () => {
  assert.deepEqual(
    worseSites(
      run({ "a.com": "pass", "b.com": "stricter", "c.com": "no-readback" }),
      run({ "a.com": "regressed", "b.com": "error", "c.com": "unanswered" }),
    ),
    ["a.com", "b.com", "c.com"],
  );
});

test("storing consent the level did not grant is worse than no answer", () => {
  assert.deepEqual(
    worseSites(
      run({ "a.com": "regressed", "b.com": "pass", "c.com": "wrong" }),
      run({ "a.com": "wrong", "b.com": "wrong", "c.com": "wrong" }),
    ),
    ["a.com", "b.com"],
  );
});

test("moves within a group and improvements are not worse", () => {
  assert.deepEqual(
    worseSites(
      run({
        "a.com": "pass",
        "b.com": "regressed",
        "c.com": "error",
        "d.com": "wrong",
      }),
      run({
        "a.com": "stricter",
        "b.com": "pass",
        "c.com": "regressed",
        "d.com": "pass",
      }),
    ),
    [],
  );
});

test("a site the before run lacks is not compared", () => {
  assert.deepEqual(worseSites([], run({ "new.com": "error" })), []);
});

test("a site a bot check walled after is not compared", () => {
  assert.deepEqual(
    worseSites(
      run({ "a.com": "pass", "b.com": "stricter", "c.com": "pass" }),
      run({ "a.com": "walled", "b.com": "walled", "c.com": "unanswered" }),
    ),
    ["c.com"],
  );
});

test("consent stored where the before run was walled still counts", () => {
  assert.deepEqual(
    worseSites(
      run({ "a.com": "walled", "b.com": "walled" }),
      run({ "a.com": "wrong", "b.com": "unanswered" }),
    ),
    ["a.com"],
  );
});

test("only a refused page is a wall, not a missing or broken one", () => {
  assert.deepEqual([403, 429].map(isWall), [true, true]);
  assert.deepEqual(
    [200, 304, 404, 500, 503, undefined].map(isWall),
    [false, false, false, false, false, false],
  );
});

test("an unknown status counts as no answer", () => {
  assert.deepEqual(
    worseSites(run({ "a.com": "pass" }), run({ "a.com": "timeout" })),
    ["a.com"],
  );
  assert.deepEqual(
    worseSites(run({ "a.com": "timeout" }), run({ "a.com": "error" })),
    [],
  );
});

test("a retry replaces the first try only for the sites it ran", () => {
  const after = run({ "a.com": "error", "b.com": "regressed" });
  const merged = withRetry(after, run({ "a.com": "pass" }));
  assert.deepEqual(merged, run({ "a.com": "pass", "b.com": "regressed" }));
  assert.deepEqual(
    worseSites(run({ "a.com": "pass", "b.com": "pass" }), merged),
    ["b.com"],
  );
});
