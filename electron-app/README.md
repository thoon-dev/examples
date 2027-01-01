# Electron

`package.sh` writes a `.zip` for macOS, an `.exe` for Windows, and their `.blockmap` files, which it makes with electron-builder's own tool.

```bash
npm ci
./package.sh 0.1.0
```

[`electron-builder.yml`](electron-builder.yml) and [`main.mjs`](main.mjs) are reference files to copy into a real Electron project (this folder only installs `app-builder-bin` to generate `.blockmap` files, not `electron` or `electron-builder`). In your own Electron project, build with `npx electron-builder --publish never`. Replace `acme/my-app` with your workspace and project (or set `THOON_API_URL=https://thoon-api.thoon.workers.dev` if pointing at the preview host).

Thoon writes `latest.yml` and `latest-mac.yml`, so do not upload those. Publish the blockmaps with every release: electron-updater compares the old one with the new one, and downloads only what changed.
