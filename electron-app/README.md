# Electron

`package.sh` writes a `.zip` for macOS, an `.exe` for Windows, and their `.blockmap` files, which it makes with electron-builder's own tool.

```bash
npm ci
./package.sh 0.1.0
```

[`electron-builder.yml`](electron-builder.yml) and [`main.mjs`](main.mjs) are the settings and code a real app needs. Build that with `npx electron-builder --publish never`.

Thoon writes `latest.yml` and `latest-mac.yml`, so do not upload those. Publish the blockmaps with every release: electron-updater compares the old one with the new one, and downloads only what changed.
