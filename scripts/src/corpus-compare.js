// Compares two corpus runs (build/corpus-results.json from before and after
// a rule refresh). A site that does worse after the refresh is what keeps the
// weekly refresh from merging by itself.

// A bot check that keeps a browser out answers the page itself with one of
// these. Hush never saw the site, so the run says nothing about the rules.
export const isWall = (httpStatus) => [403, 429].includes(httpStatus);

// Statuses in three groups: Hush did its job (answered, or stricter than
// asked), it did nothing (no answer, a load error), and it stored consent
// the level did not grant. A status this list does not know counts as
// doing nothing.
const GROUPS = {
  pass: 0,
  stricter: 0,
  "no-readback": 0,
  unanswered: 1,
  regressed: 1,
  error: 1,
  walled: 1,
  wrong: 2,
};
const group = (result) => GROUPS[result.status] ?? 1;

// Sites whose result after is in a worse group than before. Moving within a
// group (pass to stricter, unanswered to error) does not count, and neither
// does a site the before run lacks or one a bot check walled after: adidas.se
// lets some loads through and walls others, whatever the rules.
export const worseSites = (before, after) => {
  const previous = new Map(before.map((result) => [result.name, result]));
  return after
    .filter((result) => {
      const was = previous.get(result.name);
      return was !== undefined && result.status !== "walled" &&
        group(result) > group(was);
    })
    .map((result) => result.name);
};

// The after run with a second try's results in place of the first's, for
// the sites the second run covered. Live sites flake, so a site that did
// worse gets one more try before it holds the merge.
export const withRetry = (after, retry) => {
  const again = new Map(retry.map((result) => [result.name, result]));
  return after.map((result) => again.get(result.name) ?? result);
};
