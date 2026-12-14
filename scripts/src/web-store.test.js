import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fetchStatus,
  PUBLISHER_ID,
  SCOPE,
  signedAssertion,
  submit,
} from "./web-store.js";

// A throwaway key in the shape of a Google service account JSON key. No
// request leaves the test: every call goes to a fake fetch.
const pair = await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
);
const pkcs8 = new Uint8Array(
  await crypto.subtle.exportKey("pkcs8", pair.privateKey),
);
const key = {
  client_email: "cws-publisher@example.iam.gserviceaccount.com",
  private_key_id: "kid-1",
  private_key: `-----BEGIN PRIVATE KEY-----\n${
    btoa(String.fromCharCode(...pkcs8))
  }\n-----END PRIVATE KEY-----\n`,
  token_uri: "https://oauth2.googleapis.com/token",
};
const itemId = "megbdpijbohdgindboffkkklekhhnamp";
const item =
  `https://chromewebstore.googleapis.com/v2/publishers/${PUBLISHER_ID}/items/${itemId}`;

const fromBase64url = (text) =>
  Uint8Array.from(
    atob(text.replaceAll("-", "+").replaceAll("_", "/")),
    (char) => char.charCodeAt(0),
  );

const fakeStore = (replies) => {
  const calls = [];
  const fetchImpl = (url, init) => {
    calls.push({ url, ...init });
    const reply = replies.shift();
    if (!reply) throw new Error(`unexpected request ${init.method} ${url}`);
    return Promise.resolve(new Response(JSON.stringify(reply)));
  };
  return { calls, fetchImpl };
};

test("The assertion is a JWT the service account's key signs", async () => {
  const [header, claims, signature] = (await signedAssertion(key, 1000)).split(
    ".",
  );
  const decode = (part) =>
    JSON.parse(new TextDecoder().decode(fromBase64url(part)));
  assert.deepEqual(decode(header), { alg: "RS256", typ: "JWT", kid: "kid-1" });
  assert.deepEqual(decode(claims), {
    iss: key.client_email,
    scope: SCOPE,
    aud: key.token_uri,
    iat: 1000,
    exp: 4600,
  });
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    pair.publicKey,
    fromBase64url(signature),
    new TextEncoder().encode(`${header}.${claims}`),
  );
  assert.deepEqual(valid, true);
});

test("Status trades the assertion for a token, then reads the item", async () => {
  const { calls, fetchImpl } = fakeStore([
    { access_token: "t1" },
    { itemId, lastAsyncUploadState: "SUCCEEDED" },
  ]);
  const status = await fetchStatus({ key, itemId, fetchImpl });
  assert.deepEqual(status.itemId, itemId);
  assert.deepEqual(
    calls[0].body.get("grant_type"),
    "urn:ietf:params:oauth:grant-type:jwt-bearer",
  );
  assert.deepEqual(
    [calls[1].method, calls[1].url],
    ["GET", `${item}:fetchStatus`],
  );
  assert.deepEqual(calls[1].headers.Authorization, "Bearer t1");
});

const noWait = () => Promise.resolve();
const requests = (calls) =>
  calls.slice(1).map((call) => `${call.method} ${call.url}`);
const uploadUrl =
  `https://chromewebstore.googleapis.com/upload/v2/publishers/${PUBLISHER_ID}/items/${itemId}:upload`;

test("Submit uploads, waits out an async upload, then submits it staged", async () => {
  const zip = new Uint8Array([80, 75, 3, 4]);
  const { calls, fetchImpl } = fakeStore([
    { access_token: "t1" },
    // A rejected submission does not block an upload, so it stays.
    { itemId, submittedItemRevisionStatus: { state: "REJECTED" } },
    { uploadState: "IN_PROGRESS" },
    { lastAsyncUploadState: "SUCCEEDED" },
    { state: "PENDING_REVIEW", itemId },
  ]);
  const result = await submit({ key, itemId, zip, fetchImpl, wait: noWait });
  assert.deepEqual(result, { state: "PENDING_REVIEW", itemId, replaced: null });
  assert.deepEqual(requests(calls), [
    `GET ${item}:fetchStatus`,
    `POST ${uploadUrl}`,
    `GET ${item}:fetchStatus`,
    `POST ${item}:publish`,
  ]);
  assert.deepEqual(calls[2].body, zip);
  assert.deepEqual(calls[2].headers["Content-Type"], "application/zip");
  assert.deepEqual(JSON.parse(calls[4].body), {
    publishType: "STAGED_PUBLISH",
  });
});

for (const state of ["PENDING_REVIEW", "STAGED"]) {
  test(`Submit cancels a submission that is ${state} before uploading`, async () => {
    const { calls, fetchImpl } = fakeStore([
      { access_token: "t1" },
      {
        itemId,
        submittedItemRevisionStatus: {
          state,
          distributionChannels: [{
            deployPercentage: 100,
            crxVersion: "1.0.300",
          }],
        },
      },
      {},
      { uploadState: "SUCCEEDED" },
      { state: "PENDING_REVIEW", itemId },
    ]);
    const result = await submit({
      key,
      itemId,
      zip: new Uint8Array([1]),
      fetchImpl,
      wait: noWait,
    });
    assert.deepEqual(result.replaced, { state, version: "1.0.300" });
    assert.deepEqual(requests(calls), [
      `GET ${item}:fetchStatus`,
      `POST ${item}:cancelSubmission`,
      `POST ${uploadUrl}`,
      `POST ${item}:publish`,
    ]);
  });
}

test("Submit stops before submitting a rejected upload", async () => {
  const { calls, fetchImpl } = fakeStore([
    { access_token: "t1" },
    { itemId },
    { uploadState: "FAILED" },
  ]);
  await assert.rejects(
    () =>
      submit({
        key,
        itemId,
        zip: new Uint8Array([1]),
        fetchImpl,
        wait: noWait,
      }),
    { message: /upload ended FAILED/ },
  );
  assert.deepEqual(requests(calls), [
    `GET ${item}:fetchStatus`,
    `POST ${uploadUrl}`,
  ]);
});
