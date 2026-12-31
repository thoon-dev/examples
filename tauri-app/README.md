# Tauri v2

`package.sh` writes the files that `tauri build` makes when `createUpdaterArtifacts` is on, and signs them with `tauri signer`.

```bash
./package.sh 0.1.0
```

Without a key it creates one for that run. A real app needs the same key for every release, because the public half is in each installed copy:

```bash
npx @tauri-apps/cli signer generate -w ~/.tauri/hello.key
```

Put the private key in the secret `TAURI_SIGNING_PRIVATE_KEY`, its password in `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, and the public key in [`tauri.conf.json`](tauri.conf.json). To run `package.sh` with your key, also set `TAURI_PUBLIC_KEY`.

Thoon writes `latest.json` with a signature and an address per platform. An app that is up to date gets `204`.
