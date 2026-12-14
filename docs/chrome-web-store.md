# Hush Extra on the Chrome Web Store

Hush Extra for Chrome and Helium ships as an Unlisted item: installable from its store link, not shown in search. The browsers then update it themselves. Every version is reviewed before it goes live; `<all_urls>` with `scripting` makes that review take longer.

## Building the upload

```sh
make chrome_store   # build/hush-extra-chrome-<version>.zip
```

It is `make chrome` into `build/ChromeStore` as the store copy (`CHROME_COPY=store`: none of the dev copy's name, version_name or marked icons) with the manifest's `key` removed: the store rejects a `key`, and the private half of this one was never saved. The store item has an ID of its own, `megbdpijbohdgindboffkkklekhhnamp` (given by the dashboard on the first upload, 2026-11-13). `make chrome_host` registers the host for it next to the unpacked build's `peklpnngkdekjbeheogkeabpllgmnefj` (`STORE_EXTENSION_ID` in `scripts/src/chrome.js`); run it again on each Mac after this change. The version is Safari's (`WebExtension/manifest.json`); each upload needs a higher one.

## Publishing a version

```sh
make chrome_store_status  # live and submitted revisions, from the API
make chrome_submit        # make chrome_store, upload, submit for review, staged
```

The store build's version is `<Safari version>.<commits on HEAD>` (1.0 was the first upload; the next is 1.0.<commits>), so each commit uploads higher. `scripts/chrome-submit.js` calls the Chrome Web Store API v2 (`scripts/src/web-store.js`) with a service account that is linked to the publisher in the dashboard (Settings > Service account) and has no Cloud roles. Its JSON key is the 1Password DEV document "Chrome Web Store API service account", read with `op-agents` into a temp folder removed on exit. An upload the store rejects stops before submitting. Every submission is a staged publish (`publishType: STAGED_PUBLISH`): Google reviews it, and then it waits as "staged" until someone presses Publish in the developer dashboard, which puts it live, Unlisted. A staged version not published within 30 days turns back into a draft and needs submitting again. A submission still in review or staged is cancelled before the next upload, so the newest version is the one that waits.

A release does this in CI: a version tag uploads to TestFlight, drafts the GitHub Release, and then runs the Release workflow's "Chrome Web Store" job, which builds the zip from the tag on a full clone (`make chrome_store` refuses a shallow one, which would count too few commits) and submits it, staged, with the same key, stored as the `CWS_SERVICE_ACCOUNT_KEY` secret of the `release` environment. Google's review runs while the release gate runs on the TestFlight build; after the gate, Publish in the dashboard ships Chrome, apart from publishing the GitHub draft, which ships the DMG. A manual run of the workflow on a branch builds the zip and reads the status only. A refused upload or submission fails only that job, which can be re-run alone. Use `make chrome_submit` for a version outside a release.

## Listing

Name (from the manifest): Hush Extra

Summary (manifest `description`): Answers cookie banners with the cookie level you chose in Hush Extra.

Category: Privacy & Security. Language: English.

Description:

```
Hush Extra answers cookie banners for you. Pick a cookie level once (Maximum privacy, Functional only, Balanced, or Custom) and it answers each banner with that level, using the open-source Consent-O-Matic and DuckDuckGo autoconsent rules plus its own. A banner with no way to refuse is hidden, never accepted.

On a Mac with the Hush Extra app, Chrome and Helium follow the app's settings (cookie level, mode, paused sites) through a small helper program, so Safari and Chrome answer the same way. Without the helper it answers at Functional only.

It runs in your browser. No analytics, no accounts, and no network requests of its own.

Hush Extra is a fork of Hush by Joel Arvidsson. Source code: https://github.com/Shahfarzane/hush
```

Store icon: `WebExtension/images/icon-128.png`. Screenshot (1280x800) and small promo tile (440x280): `docs/chrome-web-store/`.

Privacy policy: https://github.com/Shahfarzane/hush/blob/master/PRIVACY.md

## Privacy practices tab

Single purpose:

```
Answers cookie consent banners on the pages the user visits with the cookie level the user chose, and hides banners that cannot be answered.
```

Permission justifications:

| Permission | Justification |
|---|---|
| storage | Keeps the banner it answered per tab in session storage, for the toolbar popup, and a copy of the settings for when the Mac app cannot be reached. |
| nativeMessaging | Reads the cookie level, mode and paused sites from the Hush Extra Mac app through its helper, and saves "Pause on this site" there. |
| scripting | Injects the consent engines that answer a banner, and the per-site CSS that hides one, into the page that shows it. |
| declarativeNetRequest | Blocks known cookie notice scripts with static rule lists in the package. In answer mode it leaves the consent platforms the engines can answer; "Only hide it" mode blocks those too. |
| Host permissions (<all_urls>) | Cookie banners appear on any site, and answering one means reading and clicking it on that page. |

Remote code: No. All code, rules and lists ship in the package.

Data usage, collected: none.

Certifications, all three ticked: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used to determine creditworthiness or for lending.
