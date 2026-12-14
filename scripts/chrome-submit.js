// The Chrome Web Store item through its API:
//   chrome-submit.js status        its live and submitted revisions
//   chrome-submit.js submit <zip>  upload the zip and submit it for review,
//                                  staged: it goes live only when someone
//                                  presses Publish in the developer dashboard
// CWS_SERVICE_ACCOUNT_KEY is the path of the service account's JSON key
// (`make chrome_submit` reads it from 1Password DEV with op-agents).
import { readFileSync } from "node:fs";
import { STORE_EXTENSION_ID } from "./src/chrome.js";
import { fetchStatus, submit } from "./src/web-store.js";

const [command, zipPath] = process.argv.slice(2);
if (
  !["status", "submit"].includes(command) ||
  (command === "submit" && !zipPath)
) {
  console.error("usage: chrome-submit.js status | submit <zip>");
  process.exit(2);
}
const key = JSON.parse(
  readFileSync(process.env.CWS_SERVICE_ACCOUNT_KEY, "utf8"),
);
const itemId = STORE_EXTENSION_ID;
const result = command === "status"
  ? await fetchStatus({ key, itemId }).then((status) => ({
    item: status.itemId,
    published: status.publishedItemRevisionStatus ?? null,
    submitted: status.submittedItemRevisionStatus ?? null,
    lastUpload: status.lastAsyncUploadState ?? null,
    takenDown: status.takenDown ?? false,
    warned: status.warned ?? false,
  }))
  : await submit({ key, itemId, zip: readFileSync(zipPath) });
console.log(JSON.stringify(result, null, 2));
