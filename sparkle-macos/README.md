# Sparkle 2

`package.sh` builds a zipped `.app` and signs it with Sparkle's `sign_update`. It needs macOS.

```bash
./package.sh 0.1.0
```

Without a key it creates one for that run. A real app needs the same key for every release, because the public half is in each installed copy. Create it with Sparkle's `generate_keys`, export it with `generate_keys -x`, and set `SPARKLE_PRIVATE_KEY` to the contents of that file.

[`Info.plist`](Info.plist) has the feed address (`acme/my-app` placeholder — replace with your workspace and project) and the public key. Thoon writes `appcast.xml` with the signature, the length and the minimum macOS version from [`release.json`](release.json).

> **Build numbers:** This example sets both `CFBundleShortVersionString` and `CFBundleVersion` to `{version}` for simplicity. In a real macOS app, Sparkle compares `CFBundleVersion` (`sparkle:version`) as a monotonically increasing numeric build number (for example `42`, passed as `build-number` when publishing) rather than only the marketing version.
