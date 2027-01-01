// Checks a published release from the outside, as an updater sees it.
// Usage: node scripts/verify.mjs <example> <version>
import assert from "node:assert/strict";
import { createPublicKey, verify as verifySignature } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { gunzipSync } from "node:zlib";
import { API_URL, PROJECT, WORKSPACE, assertSafeUrl, digest, findProjectId, readRelease, request, signIn } from "./thoon.mjs";

const [example, version] = process.argv.slice(2);
if (!example || !version) throw new Error("Usage: node scripts/verify.mjs <example> <version>");

const DASHBOARD_URL = process.env.THOON_DASH_URL?.trim()
  ? assertSafeUrl(process.env.THOON_DASH_URL.trim(), "THOON_DASH_URL")
  : null;
const FEED_DEADLINE_MS = 120_000; // Feeds are cached for up to a minute

const { channel, assets } = await readRelease(example, version);
const channelPath = `/u/${WORKSPACE}/${PROJECT}${channel === "stable" ? "" : `/ch/${channel}`}`;
const assetOf = (platform, kind = "full") => assets.find((a) => a.platform === platform && (a.kind ?? "full") === kind);
const readPublicKey = async () => (await readFile(new URL(`../${example}/dist/public-key.txt`, import.meta.url), "utf8")).trim();

let failures = 0;
async function check(name, run) {
  try {
    await run();
    console.log(`ok    ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`FAIL  ${name}\n      ${err.message.replaceAll("\n", "\n      ")}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::error title=${name}::${err.message.split("\n")[0]}`);
  }
}

/** Reads a feed until it has this version. */
async function readFeed(origin, file) {
  const url = `${origin}${channelPath}/${file}`;
  const deadline = Date.now() + FEED_DEADLINE_MS;
  for (;;) {
    const res = await request(url);
    const text = await res.text();
    if (res.status === 200 && text.includes(version)) return { url, res, text };
    if (Date.now() > deadline) throw new Error(`${url} answered ${res.status} without ${version}: ${text.slice(0, 200)}`);
    await sleep(5_000);
  }
}

async function checkNotModified({ url, res }) {
  const etag = res.headers.get("etag");
  assert.ok(etag, `${url} has no ETag`);
  const again = await request(url, { headers: { "If-None-Match": etag } });
  assert.equal(again.status, 304, `${url} answered ${again.status} to its own ETag`);
}

async function checkDownload(url, asset) {
  const res = await request(url);
  assert.equal(res.status, 200);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.equal(digest("sha256", bytes), digest("sha256", asset.bytes), `SHA-256 of ${asset.fileName}`);
  return bytes;
}

async function checkRange(url, asset) {
  const res = await request(url, { headers: { Range: "bytes=100-199" } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("content-range"), `bytes 100-199/${asset.bytes.length}`);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), asset.bytes.subarray(100, 200));
}

/** Ed25519 over raw key bytes. */
function isSigned(message, publicKey, signature) {
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), publicKey]);
  return verifySignature(null, message, createPublicKey({ key: spki, format: "der", type: "spki" }), signature);
}

/** Tauri wraps minisign files in base64. The signature covers a BLAKE2b hash of the file. */
function isTauriSigned(bytes, publicKeyFile, signatureFile) {
  const lineOf = (file, index) => Buffer.from(file, "base64").toString().split("\n")[index];
  const key = Buffer.from(lineOf(publicKeyFile, 1), "base64");
  const signature = Buffer.from(lineOf(signatureFile, 1), "base64");
  assert.equal(signature.subarray(0, 2).toString(), "ED");
  assert.deepEqual(signature.subarray(2, 10), key.subarray(2, 10), "key ID");
  return isSigned(digest("blake2b512", bytes, null), key.subarray(10), signature.subarray(10));
}

const checksByExample = {
  "cli-app": async (origin, name) => {
    await check(`${name} generic.json: SHA-256, Range, ETag and ?thn=`, async () => {
      const feed = await readFeed(origin, "generic.json");
      const release = JSON.parse(feed.text);
      assert.equal(release.version, version);
      assert.equal(release.assets.length, assets.length);
      await checkNotModified(feed);
      await Promise.all(
        assets.map(async (asset) => {
          const listed = release.assets.find((a) => a.fileName === asset.fileName);
          assert.equal(listed?.sha256, digest("sha256", asset.bytes));
          await checkDownload(listed.url, asset);
          await checkRange(listed.url, asset);
          const tagged = new URL(listed.url);
          tagged.searchParams.set("thn", "e2e");
          const res = await request(tagged);
          await res.body?.cancel();
          assert.match(res.headers.get("content-disposition") ?? "", /__thn_e2e__/);
        }),
      );
    });
    for (const [file, platforms] of [["install.sh", ["darwin", "linux"]], ["install.ps1", ["windows"]]]) {
      await check(`${name} ${file} pins the checksums`, async () => {
        const { text } = await readFeed(origin, file);
        for (const platform of platforms) {
          assert.ok(text.includes(digest("sha256", assetOf(platform).bytes)), `${platform} checksum missing`);
        }
      });
    }
    await check(`${name} changelog as JSON, Atom and Markdown`, async () => {
      const [json] = await Promise.all(["changelog.json", "changelog.xml", "changelog.md"].map((f) => readFeed(origin, f)));
      assert.ok(JSON.parse(json.text).releases.some((release) => release.version === version));
      await checkNotModified(json);
    });
    await check(`${name} start and crash reports`, async () => {
      const report = async (path, body) => {
        const res = await request(`${origin}/c/${PROJECT}${path}?org=${WORKSPACE}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Device-Id": `examples-e2e-${name}` },
          body: JSON.stringify({ version, channel, platform: "linux", arch: "x86_64", ...body }),
        });
        assert.equal(res.status, 202);
        const answer = await res.json();
        assert.equal(answer.accepted, true);
        return answer;
      };
      await report("/boot-ok", { campaign: "e2e" });
      const crash = await report("", { errorType: "ExampleCrash", message: "Sent by the end-to-end test" });
      // It takes crashes from several networks to halt a release
      assert.equal(crash.halted, false);
    });
  },

  "tauri-app": (origin, name) =>
    check(`${name} latest.json: signatures and 204 when up to date`, async () => {
      const feed = await readFeed(origin, "latest.json");
      const { version: offered, platforms } = JSON.parse(feed.text);
      assert.equal(offered, version);
      await checkNotModified(feed);
      const publicKey = await readPublicKey();
      for (const asset of assets) {
        const target = platforms[`${asset.platform}-${asset.arch}`];
        const bytes = await checkDownload(target.url, asset);
        assert.ok(isTauriSigned(bytes, publicKey, target.signature), `signature of ${asset.fileName}`);
      }
      const query = `platform=darwin&arch=aarch64&currentVersion=${version}`;
      assert.equal((await request(`${origin}${channelPath}/latest.json?${query}`)).status, 204);
    }),

  "electron-app": async (origin, name) => {
    for (const [file, platform] of [["latest-mac.yml", "darwin"], ["latest.yml", "windows"]]) {
      await check(`${name} ${file}: SHA-512, Range and blockmap`, async () => {
        const feed = await readFeed(origin, file);
        const asset = assetOf(platform);
        assert.match(feed.text, new RegExp(`^version: "?${version.replaceAll(".", "\\.")}"?$`, "m"));
        assert.ok(feed.text.includes(digest("sha512", asset.bytes, "base64")), "SHA-512 missing");
        await checkNotModified(feed);
        const url = new URL(/- url: "?([^"\n]+)/.exec(feed.text)[1], feed.url);
        await checkDownload(url, asset);
        await checkRange(url, asset);
        // electron-updater adds .blockmap to the address of the file
        url.pathname += ".blockmap";
        const blockmap = JSON.parse(gunzipSync(await checkDownload(url, assetOf(platform, "blockmap"))));
        const covered = blockmap.files[0].sizes.reduce((sum, size) => sum + size, 0);
        assert.equal(covered, asset.bytes.length, "bytes covered by the blockmap");
      });
    }
  },

  "sparkle-macos": (origin, name) =>
    check(`${name} appcast.xml: EdDSA signature, length and minimum system`, async () => {
      const feed = await readFeed(origin, "appcast.xml");
      const [asset] = assets;
      const attribute = (attr) => new RegExp(` ${attr}="([^"]+)"`).exec(/<enclosure[^>]*>/.exec(feed.text)[0])[1].replaceAll("&amp;", "&");
      assert.match(feed.text, new RegExp(`<sparkle:version>${version.replaceAll(".", "\\.")}</sparkle:version>`));
      assert.ok(feed.text.includes(`<sparkle:minimumSystemVersion>${asset.minOsVersion}<`));
      assert.equal(Number(attribute("length")), asset.bytes.length);
      await checkNotModified(feed);
      const bytes = await checkDownload(attribute("url"), asset);
      const signature = Buffer.from(attribute("sparkle:edSignature"), "base64");
      assert.ok(isSigned(bytes, Buffer.from(await readPublicKey(), "base64"), signature), "EdDSA signature");
    }),

  "squirrel-windows": (origin, name) =>
    check(`${name} RELEASES: SHA-1 and size`, async () => {
      const feed = await readFeed(origin, "RELEASES");
      const [asset] = assets;
      const [sha1, url, size] = feed.text.trim().split(" ");
      assert.equal(sha1, digest("sha1", asset.bytes).toUpperCase());
      assert.equal(Number(size), asset.bytes.length);
      await checkNotModified(feed);
      await checkDownload(new URL(url, feed.url), asset);
    }),
};

/** The hosted MCP server, with the same token that published the release. */
async function checkMcp(origin, name, { token, projectId }) {
  const send = (method, params, authorization = `Bearer ${token}`) =>
    request(`${origin}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  const call = async (method, params) => {
    const res = await send(method, params);
    assert.equal(res.status, 200);
    const { result, error } = await res.json();
    assert.equal(error, undefined);
    return result;
  };
  await check(`${name} health and MCP`, async () => {
    assert.deepEqual(await (await request(`${origin}/health`)).json(), { ok: true });
    const refused = await send("tools/list", {}, null);
    assert.equal(refused.status, 401);
    assert.match(refused.headers.get("www-authenticate") ?? "", /resource_metadata=/);
    const { serverInfo } = await call("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "thoon-examples", version: "1.0.0" },
    });
    assert.equal(serverInfo.name, "thoon");
    const { tools } = await call("tools/list", {});
    assert.ok(tools.some((tool) => tool.name === "releases_list"));
    const { structuredContent } = await call("tools/call", {
      name: "releases_list",
      arguments: { projectId, channel, limit: 5 },
    });
    assert.ok(structuredContent.releases.some((release) => release.version === version));
  });
}

const origins = [["api", API_URL], ...(DASHBOARD_URL ? [["dash", DASHBOARD_URL]] : [])];
const session = await signIn();
const projectId = await findProjectId(session.api);
await Promise.all(
  origins.map(async ([name, origin]) => {
    await checksByExample[example](origin, name);
    if (example === "cli-app") await checkMcp(origin, name, { token: session.token, projectId });
  }),
);
if (failures > 0) {
  console.log(`${failures} failed`);
  process.exitCode = 1;
}
