---
title: 'Shipping a Rust Mac app without the App Store'
date: '2026-12-13T18:00:00Z'
summary: 'How I ship Vigia, a Rust macOS app, as a DMG on Cloudflare Workers static assets from my own subdomain, and what I give up by skipping notarization.'
description: 'How I ship Vigia, a Rust macOS app, as a DMG on Cloudflare Workers static assets from my own subdomain, and what I give up by skipping notarization.'
tags: ['macos', 'cloudflare', 'rust', 'shipping']
---

Vigia is a security-camera dashboard I wrote in Rust. It finds ONVIF and Intelbras cameras on the local network, builds camera walls and shows detection events. It is Apple Silicon only, macOS 13 or newer.

I wanted people to be able to try it without me going through App Store review. So it ships as a DMG, downloaded from `vigia.matheus-silva.com`. The whole pipeline is three shell scripts and a Cloudflare config. This is how it works, and what it costs me.

## From a cargo binary to a .app

A Rust release build gives you one executable. macOS wants a bundle. `scripts/bundle.sh` builds it by hand: no cargo plugin, just `cargo build --release` and some directory layout.

The icon starts as a single PNG. The script scales it into an iconset and lets `iconutil` produce the `.icns`:

```sh
for s in 16 32 128 256 512; do
  sips -z $s $s assets/icon.png --out dist/icon.iconset/icon_${s}x${s}.png >/dev/null
  sips -z $((s*2)) $((s*2)) assets/icon.png --out dist/icon.iconset/icon_${s}x${s}@2x.png >/dev/null
done
iconutil -c icns dist/icon.iconset -o "$APP/Contents/Resources/Vigia.icns"
```

The `Info.plist` is a heredoc. The version comes straight out of `Cargo.toml`, so there is one place to bump it:

```sh
VERSION=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
```

Two keys matter more than the rest. `LSMinimumSystemVersion` is `13.0`. And because the app talks to cameras on the LAN, there is an `NSLocalNetworkUsageDescription` plus `_onvif._tcp` under `NSBonjourServices`. Without those, the local network permission prompt does not behave.

Last step is signing:

```sh
SIGN_ID=${VIGIA_SIGN_ID:-$(security find-identity -p codesigning -v | awk '/Apple Development/ {print $2; exit}')}
codesign --force --deep -s "${SIGN_ID:--}" "$APP"
```

It uses the first Apple Development identity in my keychain, or an override from the environment. I will come back to why that matters.

## The DMG

`scripts/dmg.sh` stages a temp folder with the app and a symlink to `/Applications`, so the user sees the drag-here layout when the image opens:

```sh
cp -R dist/Vigia.app "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -quiet -volname Vigia -srcfolder "$STAGE" -fs HFS+ -format ULFO dist/Vigia.dmg
shasum -a 256 dist/Vigia.dmg
```

`ULFO` is the LZFSE-compressed format, which keeps the download small. The DMG comes out around 12 MB. The script prints the SHA-256 at the end, and that hash ends up on the landing page.

## Hosting: static assets, no R2

Binary downloads usually end up in object storage. I did not need it. Cloudflare Workers static assets allow files up to 25 MiB each, and a 12 MB DMG fits. So the DMG is just another file in the assets directory, next to `index.html`.

The config is small:

```jsonc
{
  "name": "vigia-landing",
  "account_id": "<personal-account-id>",
  "compatibility_date": "2026-12-01",
  "assets": { "directory": "./dist" },
  "routes": [{ "pattern": "vigia.matheus-silva.com", "custom_domain": true }],
  "workers_dev": false
}
```

Three lines in there earn their place.

`custom_domain: true` makes Cloudflare create the DNS record and the certificate on deploy. I did not touch the DNS dashboard.

`account_id` is pinned on purpose. My wrangler login has more than one account, a work one and a personal one. With the pin, `wrangler deploy` always targets the personal account, no matter which one the login would pick.

`workers_dev: false` keeps a stray `*.workers.dev` URL from existing.

One more file, `_headers`, makes the browser save the DMG instead of trying to do something clever with it:

```
/download/*
  Content-Disposition: attachment; filename="Vigia.dmg"
  Cache-Control: public, max-age=300
```

The short cache lifetime means a new release is visible within minutes.

## Deploy script

`deploy.sh` builds the DMG, computes the metadata, and fills placeholders in the landing page:

```sh
VERSION=$(sed -n 's/^version = "\(.*\)"/\1/p' "$APP_REPO/Cargo.toml" | head -1)
SHA=$(shasum -a 256 "$DMG" | cut -d' ' -f1)
SIZE=$(du -m "$DMG" | awk '{print $1" MB"}')
...
sed -e "s/__VERSION__/$VERSION/" -e "s/__SHA256__/$SHA/" -e "s/__SIZE__/$SIZE/" index.html > dist/index.html
```

`index.html` contains literal `__VERSION__`, `__SHA256__` and `__SIZE__` tokens. The page can never claim a hash that does not match the file next to it, because both come from the same run. There is no template engine and no build step beyond `sed`.

`./deploy.sh --dry-run` stops after building `dist/` and prints the version and hash. Without the flag it runs `wrangler deploy`. That is the whole release process: bump `Cargo.toml`, run the script.

## The honest part: signing

Here is the tradeoff. The app is signed with an Apple Development certificate. That is not a Developer ID certificate, and the app is not notarized. On my machine it runs fine. On someone else's Mac, Gatekeeper blocks the first launch.

The landing page says so, right under the download button. There are two ways around it:

1. Open System Settings, go to Privacy & Security, and click Open Anyway.
2. Or run this in a terminal:

```sh
xattr -dr com.apple.quarantine /Applications/Vigia.app
```

I do not love this. Asking users to strip a quarantine attribute is a bad habit to teach, and some people will close the tab instead. I would rather say it plainly than hide it.

This is also why the SHA-256 is on the page. If you are going to override your OS warning, you should at least be able to check that the file you got is the file I built:

```sh
shasum -a 256 ~/Downloads/Vigia.dmg
```

A hash shown on the same site as the download only protects against a corrupted or truncated file, not a compromised site. I do not pretend otherwise. It is still better than nothing, and it costs one `sed` expression.

## What a clean first launch needs

The fix is known. A clean first launch needs a paid Apple Developer account, a Developer ID Application certificate, and notarization with `notarytool`. Then Gatekeeper accepts the app without any prompt beyond the usual "downloaded from the internet" dialog.

I have not done that yet. I may add it later. The pipeline is already shaped for it: `bundle.sh` takes the signing identity from `VIGIA_SIGN_ID`, so swapping in a Developer ID certificate is a configuration change, and notarization is one more step between `dmg.sh` and the deploy.

## Was it worth it

For a project at this stage, yes. The pieces are boring on purpose: a shell script for the bundle, a shell script for the DMG, static files on Cloudflare, one custom domain. There is nothing to keep running, and a release is one command.

If you are choosing between the App Store and a direct download, the real question is how much friction your first users will accept. For now I am paying that price with an extra click and a documented workaround. If your users will not accept that, pay for the Developer ID and notarize.
