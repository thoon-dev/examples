# Command-line tool

`build.sh` compiles one archive per platform and writes `SHA256SUMS`. [`release.json`](release.json) says which platform each file is for.

```bash
./build.sh 0.1.0
```

After a release, install the program with:

```bash
curl -fsSL https://thoon-api.thoon.workers.dev/u/thoon-test-001/thoon-test-cli/install.sh | sh
```

```powershell
irm https://thoon-api.thoon.workers.dev/u/thoon-test-001/thoon-test-cli/install.ps1 | iex
```

The scripts check the SHA-256 of the download. To update from inside the program, read `generic.json`. `latest.json` is Tauri's feed and lists only signed files, so it is empty here.
