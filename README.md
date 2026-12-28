<div align="center">
  <a href="https://oblador.github.io/hush/"><img src="https://user-images.githubusercontent.com/378279/102943111-6dfe0500-44b7-11eb-9e9a-1c77d53a04ab.png" width="256" height="256"></a>
  <h1>Hush</h1>
  <p>
    <b>Block nags to accept cookies and privacy invasive tracking in Safari</b>
  </p>
  <br>
  <br>
  <br>
</div>

## This fork: Hush Extra

Hush hides cookie banners. This fork can also answer them with a level you pick, so sites store your choice instead of asking again.

Install the beta on iPhone, iPad or Mac through TestFlight: https://testflight.apple.com/join/N9yxQHND (the link opens once Apple's beta review approves a build). After installing, turn on Hush Extra in Safari's extension settings and allow All Websites. The fork needs iOS 26 or macOS 26 or later.

- Levels: Maximum privacy, Functional only, Balanced, or Custom (functional, performance, advertising and other, each on or off). Necessary cookies are always allowed.
- Answers come from Hush's own site rules (`data/site-rules.json`) and two open-source rule sets: [Consent-O-Matic](https://github.com/cavi-au/Consent-O-Matic) (MIT) for per-category answers, and DuckDuckGo's [autoconsent](https://github.com/duckduckgo/autoconsent) (MPL-2.0) as a fallback that refuses unless every category is allowed. Hush's fixes to those live in `data/consent-o-matic-overrides.json` and `data/consent-rules.json`.
- A banner with no way to refuse is hidden, never accepted. Banners no rule answers stay hidden by Hush's block and hide lists, as in the original Hush. Safari shows one Hush extension; the lists that used to be a separate content blocker now ship inside it.
- Pause Hush on a site from the app or the Safari toolbar popup. The popup also shows what Hush did on the page.
- Settings sync between iPhone, iPad and Mac through iCloud. The latest change wins.
- "Only hide it" mode keeps the original behavior.

Privacy: answering a banner means reading and clicking it, so the Safari web extension needs access to all websites. Everything runs on the device. Only your settings (level, mode, paused sites) leave it, through iCloud key-value storage, and each device can turn that off. Details in [PRIVACY.md](PRIVACY.md).

Build and test:

```sh
make test_unit      # unit tests, in Node's test runner
make test_swift     # settings sync tests (macOS)
make test_corpus    # loads real consent pages in WebKit and reads back what each site stored
make refresh_rules  # fetches the Fanboy list and both consent engines at their newest versions
make testflight ASC_KEY_PATH=AuthKey.p8 ASC_KEY_ID=<key id> ASC_ISSUER_ID=<issuer id>
make dmg ASC_KEY_PATH=AuthKey.p8 ASC_KEY_ID=<key id> ASC_ISSUER_ID=<issuer id>
```

`make dmg` builds `build/Hush-Extra.dmg`, a notarized Mac disk image, signed with Developer ID, with `Hush Extra.app` in it, for installing without TestFlight. It needs the Developer ID Application certificate in the keychain and the Developer ID provisioning profiles named in `ExportOptions-DeveloperID.plist`. It installs the same app as TestFlight (same bundle ID), so it replaces a TestFlight copy. Versions up to 1.0.2 were called `Hush.app`; delete that copy after installing, or Safari finds the extension twice. On GitHub, pushing a version tag (`v1.2.0`) runs the release workflow on a macOS runner: it builds the disk image, uploads both apps to TestFlight with the same build number (`make testflight SIGNING=manual`, signed with the Apple Distribution certificate and App Store profiles instead of this Mac's development identity), and then attaches the disk image to a draft GitHub Release; a second job submits the same tag to the Chrome Web Store as a staged publish, so Google reviews it while the release is tested but it does not go live by itself. Only the internal TestFlight group gets that build, and the release is tested on it. After that, publishing the draft (on GitHub, or `gh release edit <tag> --draft=false`) makes the disk image public, and Publish in the Chrome Web Store dashboard puts the reviewed Chrome version live. Run by hand from the Actions tab on a version tag, it releases that tag the same way; on a branch it is a dry run that keeps the disk image and the Chrome zip with the run, checks the store key by reading the item's status, and uploads nothing. Pull requests build both apps and run the Swift tests on a macOS runner.

`make test_corpus` needs Playwright's WebKit once (`npx playwright install webkit`) and also takes site names and `CORPUS_FLAGS="--mobile --level=balanced"`. `--gpc` sends Global Privacy Control the way Safari does with that setting on; some consent platforms (CookieFirst, Complianz) then refuse without showing a banner, so Hush has nothing to answer there. Rules ship frozen in each build; engine versions are pinned in `data/vendor/pins.json`. Every Monday the "Rule refresh" workflow runs `make refresh_rules`, runs the unit tests and the corpus before and after, and opens or updates one pull request (`rules/refresh`) with the difference. When the app builds and tests pass on that commit and no corpus site does worse than before (a site that did worse gets one more try, and one whose bot check kept the runner out is not compared), it merges the pull request, tags the next version and starts the release workflow on that tag, which uploads to TestFlight's internal group, drafts the GitHub Release and submits the Chrome version for review, staged. Publishing the draft and the Chrome version stays a person's step. A site that did worse leaves the pull request open and fails the run. Design notes and results per phase are in [docs/plan.md](docs/plan.md).

Chrome and Helium on the Mac run the same extension and share the app's settings (level, mode, paused sites) through a small native messaging host, `hush-chrome-host`, built from the app's own settings code:

```sh
make chrome        # builds build/ChromeExtension, the dev copy
make chrome_host   # builds and signs the host, installs it in ~/Library/Application Support/Hush Extra, registers it with Chrome and Helium
make chrome_store  # builds build/hush-extra-chrome-<version>.zip, the Chrome Web Store upload
make chrome_submit  # builds it, uploads it and submits it for review, staged, through the Chrome Web Store API
```

The extension is moving to the Chrome Web Store as an Unlisted item; the listing and permission answers are in [docs/chrome-web-store.md](docs/chrome-web-store.md).

Then in each browser open `chrome://extensions`, turn on Developer mode, choose Load unpacked and pick `build/ChromeExtension`. After the next `make chrome`, press the reload button on the extension's card. The key in `WebExtension/manifest.chrome.json` fixes the unpacked extension's ID (`peklpnngkdekjbeheogkeabpllgmnefj`); the host lets in that ID and the Chrome Web Store item's (`megbdpijbohdgindboffkkklekhhnamp`). The host has no iCloud, so a site paused in Chrome reaches your other devices the next time the app or Safari's extension runs. `make chrome_host` needs the Developer ID Application certificate, and needs running again when `Shared/Models/ConsentSettings.swift` changes. `make test_corpus_chrome` runs the corpus against the Chrome build in Chrome for Testing (`CHROMIUM_PATH=<binary>`, since branded Chrome ignores `--load-extension`). Notes in [docs/chrome-plan.md](docs/chrome-plan.md).

Each browser can hold two copies side by side. Production is the Chrome Web Store item, which the browser updates by itself. The dev copy is `make chrome` loaded unpacked, and it shows that it is: it is called "Hush Extra (dev)", its card on `chrome://extensions` gives the commit it was built from as its version (`1.0 dev f67a04a`, with `-dirty` when the checkout had uncommitted changes), and its toolbar and extension icons carry a blue dot. Both copies answer every cookie banner, so while you test the dev copy, switch the store copy off on its card in `chrome://extensions`; switching it off keeps its data, and switching it back on brings it back as it was. Both read the same settings through the host. `make chrome_store` builds without the dev name, version and icons, and stops if any of them gets in.

The download links below are for the original Hush by Joel Arvidsson.

>I’d recommend Hush to anyone who uses Safari

– John Gruber, [Daring Fireball](https://daringfireball.net/linked/2021/01/23/hush) 23 January 2021

Hush is private, free and fast – [read more on the website](https://oblador.github.io/hush/).

## Download

### iOS

[![](https://linkmaker.itunes.apple.com/assets/shared/badges/en-us/appstore-lrg.svg)](https://apps.apple.com/app/id1544743900)

Requires iOS 14 or later.

### macOS

[![](https://linkmaker.itunes.apple.com/assets/shared/badges/en-us/macappstore-lrg.svg)](https://apps.apple.com/app/id1544743900)

Requires macOS 11 or later. [Direct download](https://github.com/oblador/hush/releases/latest/download/Hush.dmg).

## Screenshots

<img width="432" src="https://user-images.githubusercontent.com/378279/102943263-da790400-44b7-11eb-9c4e-ee6870da3c24.png">

## Features

### Private
Unlike some blockers, Hush has absolutely no access to your browser habits or passwords. Nor does it track behavior or collect crash reports - nothing leaves your device.

### Free
Everything is free of charge. Forever. No in-app purchases, no nonsense. However, any help towards covering the yearly Apple Developer fee is greatly appreciated.

### Fast
The app is primarily a host of rules that integrates with Safari in a native, lightweight way, making the blocking efficient and fast.

### Simple
It's as easy as downloading the app and enabling it in Safari settings ⭢ Content Blockers. No configuration or maintenance needed.

### Open Source
The source code is published under the permissive MIT license.

### Modern
Hush is written in Apple's latest programming paradigm Swift UI and has native support for M1 processors.

### Tiny
The app download clocks in at less than half a megabyte.

## FAQ

#### Does Hush accept or deny permission to site cookies?

Neither! Hush will block specific scripts and elements on the website, but can't and won't interact with the website itself and thus won't click on any buttons. According to GDPR laws the user needs to explicitly consent to non-essential cookies and tracking.

#### Can't websites still use cookies/tracking without my consent?

Absolutely, being compliant and respecting your choices is up to the website owners. It's possible to block all cookies, but that also breaks a lot of websites. I personally use incognito mode so I don't have to trust website owners' good intents and implementations, but that means they constantly "forget" my cookie choices. Ergo Hush.

#### Does it block ads?

Hush doesn't block ads on purpose. Nobody wants to read nor display cookie notices. But ads – however annoying – might be crucial for makers and businesses on the internet and I don't want to steal their lunch.

#### Why does website X display nags with Hush enabled?

On some sites it's not possible to block/hide cookie notices or tracking consent screens without also breaking the site. Other sites have obfuscations in place to prevent blocking. Regardless, you may open an issue on GitHub or [fill in a form](https://docs.google.com/forms/d/e/1FAIpQLSeox139lwja1Yl94dIZLSg8Ga8Wt4PAWSmRwtIe7NPb7WtHMA/viewform) to report it.

#### Why does website X break with Hush enabled?

First ensure that it's actually Hush breaking it by disabling it in settings and reloading the page. If it works after this, please report it by opening an issue.

## Building from source

To build the app in Xcode, you need to have [Node](https://nodejs.org) installed first. The build installs the npm packages in `package-lock.json` itself (`npm ci`) when they are missing or out of date:

```sh
brew install node
xcode-select --install
```

## Contributing

### Tests

Run unit tests (lists, rules, engines) with:
```bash
make test_unit
```

Run UI tests with:

```bash
make test_ui
```

### Checks before a commit

Install the pre-commit hook once per clone (needs `brew install lefthook swiftlint`). It checks the formatting of staged scripts and runs SwiftLint on staged Swift files:
```bash
make hooks
```

Run SwiftLint on every Swift file with:
```bash
make lint_swift
```

### Extension

Build the Safari web extension, with its block rules (`rules/`), hide stylesheet (`hide.css`) and per-site hide rules, into `build/WebExtension` (part of the Xcode build):
```bash
make extension
```

## License

Hush: [MIT License](http://opensource.org/licenses/mit-license.html). © Joel Arvidsson 2020-present

[Fanboy List](https://easylist.to): [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). © Rick Petnel and contributors 2005
