# Thoon examples

Reference examples for shipping and updating client-installed software (desktop apps, CLIs, mobile, and embedded systems) with [Thoon](https://thoon.dev) from GitHub Actions, without a stored key. Full documentation is at [docs.thoon.dev](https://docs.thoon.dev).

| Example | Updater | Feed | What is published |
| --- | --- | --- | --- |
| [`cli-app`](cli-app) | Install scripts | `install.sh`, `install.ps1`, `generic.json` | A Go program for macOS arm64, Linux x64 and Windows x64 |
| [`tauri-app`](tauri-app) | Tauri v2 | `latest.json` | `.app.tar.gz` and `-setup.exe` with `.sig` files |
| [`electron-app`](electron-app) | electron-updater | `latest.yml`, `latest-mac.yml` | `.zip` and `.exe` with `.blockmap` files |
| [`sparkle-macos`](sparkle-macos) | Sparkle 2 | `appcast.xml` | A signed `.zip` |
| [`squirrel-windows`](squirrel-windows) | Squirrel.Windows | `RELEASES` | A `-full.nupkg` |

The desktop examples have the file formats, signatures and settings of the real frameworks, but not the frameworks. Inside each package is the same Go program, so a run takes minutes and the files stay under 2 MB. The files are not code-signed or notarized, which a real app needs.

## Try it

You need Go 1.25, Node.js 24, `zip` and `shasum`. `sparkle-macos` also needs a Mac.

```bash
./cli-app/build.sh 0.1.0
./tauri-app/package.sh 0.1.0
```

Each example writes to its own `dist` folder.

## Try it offline with zero account

Build `cli-app`, generate static update feeds locally with `thoon export-static`, and run the local mock smoke test — no Thoon account or network calls required:

```bash
./cli-app/build.sh 0.1.0
thoon export-static --from-dir cli-app/dist --version 0.1.0 --base-url https://updates.example.com --out /tmp/thoon-out
node scripts/smoke-local.mjs
```

## Release from your fork

1. Create a project in Thoon, and set these repository variables. They are not secrets.

   | Variable | Value |
   | --- | --- |
   | `THOON_WORKSPACE` | The name of your workspace in feed addresses |
   | `THOON_PROJECT` | The name of your project in feed addresses |
   | `THOON_WORKSPACE_ID` | `ten_...`, from `thoon whoami` |

2. Run the workflow **Show OIDC claims** and copy `sub`. GitHub gives repositories created after July 15, 2026 a subject with IDs in it, such as `repo:acme@123456/examples@456789:ref:refs/heads/main`. Older ones have `repo:acme/examples:ref:refs/heads/main`.

3. Let that job publish to your project, and to nothing else:

   ```bash
   thoon oidc create --name examples-e2e --provider github --project <project> \
     --subject '<sub>' \
     --claim repository_id=<repository_id> \
     --claim workflow_ref=<owner>/examples/.github/workflows/e2e-publish.yml@refs/heads/main
   ```

4. Save the policy's ID as the variable `THOON_OIDC_POLICY_ID`, and run **End-to-end publish**.

## What the workflow does

[`e2e-publish.yml`](.github/workflows/e2e-publish.yml) packages every example, publishes each on its own channel, and then acts as a user would:

- Reads every feed, and asks again with its `ETag`
- Downloads each file, whole and in part, and compares it with the one that was built
- Checks the Tauri and Sparkle signatures
- Runs the install scripts on macOS, Linux and Windows
- Sends a start report and a crash report
- Lists the releases over MCP

[`scripts/thoon.mjs`](scripts/thoon.mjs) has the API calls: sign in, upload, publish. If a run fails, use **Re-run all jobs**, which picks a new version. A published version cannot be replaced.

## License

[MIT](LICENSE)
