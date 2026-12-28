// Compares two corpus runs (build/corpus-results.json from before and after a
// rule refresh) and prints Markdown for the refresh pull request: the count
// per status and every site whose result changed. Sites a bot check walled
// after the refresh are listed but not compared.
//
//   node scripts/corpus-diff.js [--worse] <before> <after> [<retry>]
//
// <retry> is a second run of some sites with the new rules; its results
// replace the after run's for those sites. --worse prints only the names of
// the sites that did worse after the refresh, one per line.
import { readFile } from "node:fs/promises";
import { withRetry, worseSites } from "./src/corpus-compare.js";

const args = process.argv.slice(2);
const WORSE = args.includes("--worse");
const [beforePath, afterPath, retryPath] = args.filter((arg) =>
  !arg.startsWith("--")
);
const read = async (path) => JSON.parse(await readFile(path, "utf8"));
const before = await read(beforePath);
const after = withRetry(
  await read(afterPath),
  retryPath ? await read(retryPath) : [],
);
const worse = worseSites(before, after);

if (WORSE) {
  if (worse.length) console.log(worse.join("\n"));
  process.exit(0);
}

const STATUSES = [
  "pass",
  "stricter",
  "no-readback",
  "unanswered",
  "walled",
  "wrong",
  "regressed",
  "error",
];
const counts = (results) =>
  STATUSES.map((status) =>
    `${results.filter((result) => result.status === status).length} ${status}`
  ).join(", ");
const describe = (result) =>
  result ? `${result.status}${result.cmp ? ` (${result.cmp})` : ""}` : "-";

const previous = new Map(before.map((result) => [result.name, result]));
const changed = after.filter((result) =>
  describe(previous.get(result.name)) !== describe(result)
);
const wrong = after.filter((result) => result.status === "wrong");
const walled = after.filter((result) => result.status === "walled");

console.log(`Corpus before: ${counts(before)}`);
console.log(`Corpus after: ${counts(after)}`);
if (wrong.length) {
  console.log(
    `\nStores consent the level did not grant: ${
      wrong.map((result) => result.name).join(", ")
    }`,
  );
}
if (worse.length) {
  console.log(`\nDid worse with the new rules: ${worse.join(", ")}`);
}
if (walled.length) {
  console.log(
    `\nWalled by a bot check, so not compared: ${
      walled.map((result) => result.name).join(", ")
    }`,
  );
}
if (!changed.length) {
  console.log("\nNo site changed.");
} else {
  console.log("\n| Site | Before | After |\n|---|---|---|");
  for (const result of changed) {
    console.log(
      `| ${result.name} | ${describe(previous.get(result.name))} | ${
        describe(result)
      } |`,
    );
  }
}
