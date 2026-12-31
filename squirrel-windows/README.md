# Squirrel.Windows

`package.sh` builds the `-full.nupkg` that Squirrel installs, with the app in `lib/net45`.

```bash
./package.sh 0.1.0
```

A real app gets this file from `Squirrel --releasify` or Electron Forge. Publish only the `.nupkg`: Thoon writes `RELEASES` with its SHA-1, address and size. Point the app at the channel, without a file name:

```csharp
using var manager = new UpdateManager("https://thoon-api.thoon.workers.dev/u/thoon-test-001/thoon-test-cli/ch/squirrel");
await manager.UpdateApp();
```
