# Command-line tool

`build.sh` compiles one zero-dependency Go archive per platform and writes `SHA256SUMS`. [`release.json`](release.json) says which platform each file is for.

```bash
./build.sh 0.1.0
```

After a release, install the program with (replace `acme/my-app` with your workspace and project; use `https://thoon-api.thoon.workers.dev` if pointing at the preview host):

```bash
curl -fsSL https://api.thoon.dev/u/acme/my-app/install.sh | sh
```

```powershell
irm https://api.thoon.dev/u/acme/my-app/install.ps1 | iex
```

## Runtime update check & Crash Guard

`hello-thoon` also shows how a CLI checks for updates and reports healthy launches using only the Go standard library:

```bash
hello-thoon --version         # prints the built version
hello-thoon --check-update    # reads generic.json over HTTPS and verifies the asset's SHA-256
hello-thoon --report-start    # sends POST /c/:project/boot-ok with X-Device-Id (5s timeout)
```

Point `--check-update` and `--report-start` at your project with `THOON_API_URL`, `THOON_WORKSPACE`, `THOON_PROJECT`, `THOON_CHANNEL`, and `THOON_DEVICE_ID`.

The install scripts check the SHA-256 of the download. To update from inside the program, read `generic.json`. `latest.json` is Tauri's feed and lists only signed files, so it is empty here.
