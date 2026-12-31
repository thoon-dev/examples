// Publishes an example's dist/ folder. Usage: node scripts/publish.mjs <example> <version>
import { digest, findProjectId, publish, readRelease, signIn, upload } from "./thoon.mjs";

const [example, version] = process.argv.slice(2);
if (!example || !version) throw new Error("Usage: node scripts/publish.mjs <example> <version>");

const { channel, assets } = await readRelease(example, version);
const { api } = await signIn();
const projectId = await findProjectId(api);
const uploadIds = await Promise.all(assets.map((asset) => upload(api, projectId, asset)));

const release = await publish(api, projectId, {
  channel,
  version,
  publishImmediately: true,
  changelogMd: process.env.RELEASE_NOTES || `Release ${version} of ${example}.`,
  assets: assets.map(({ bytes, ...asset }, index) => ({
    ...asset,
    uploadId: uploadIds[index],
    sizeBytes: bytes.length,
    sha1: digest("sha1", bytes),
    sha256: digest("sha256", bytes),
    sha512: digest("sha512", bytes, "base64"), // electron-updater reads base64
  })),
});
if (release.status !== "published") throw new Error(`Release ${release.id} is ${release.status}, not published`);
console.log(`Published ${version} on channel ${channel} as ${release.id}`);
