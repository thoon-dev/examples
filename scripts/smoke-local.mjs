// Offline end-to-end smoke test for scripts/thoon.mjs, scripts/publish.mjs, and scripts/verify.mjs.
// Uses only Node.js built-ins and a local 127.0.0.1 mock Thoon API server (zero network or account required).
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const cliDistDir = join(repoRoot, "cli-app", "dist");

const VERSION = "0.0.0-smoke";
const WORKSPACE = "acme";
const PROJECT = "smoke-app";
const PROJECT_ID = "prj_smoke_001";
const API_KEY = "thn_smoke_test_key";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, { "Content-Type": "application/json", ...extraHeaders });
  res.end(body);
}

function sendWithEtag(req, res, contentType, body) {
  const etag = `"${sha256(Buffer.from(body)).slice(0, 16)}"`;
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, { ETag: etag });
    res.end();
    return;
  }
  res.writeHead(200, { "Content-Type": contentType, ETag: etag });
  res.end(body);
}

async function startMockServer() {
  const uploads = new Map();
  const assetsById = new Map();
  const releases = [];
  const bootReports = [];
  const crashReports = [];
  let nextUpload = 1;
  let nextAsset = 1;
  let baseUrl = "";

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, baseUrl);
      const { pathname } = url;

      if (req.method === "GET" && pathname === "/health") {
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === "GET" && pathname === "/v1/projects") {
        assert.equal(req.headers.authorization, `Bearer ${API_KEY}`);
        return sendJson(res, 200, { projects: [{ id: PROJECT_ID, slug: PROJECT }] });
      }

      if (req.method === "POST" && pathname === `/v1/projects/${PROJECT_ID}/uploads`) {
        assert.equal(req.headers.authorization, `Bearer ${API_KEY}`);
        const meta = JSON.parse((await readBody(req)).toString("utf8"));
        const id = `upl_${nextUpload++}`;
        uploads.set(id, { ...meta, completed: false, bytes: null });
        return sendJson(res, 201, {
          id,
          upload: {
            url: `${baseUrl}/upload-target/${id}`,
            method: "PUT",
            headers: { "Content-Type": meta.contentType || "application/octet-stream" },
          },
        });
      }

      const uploadTarget = /^\/upload-target\/([^/]+)$/.exec(pathname);
      if (req.method === "PUT" && uploadTarget) {
        const record = uploads.get(uploadTarget[1]);
        if (!record) return sendJson(res, 404, { error: "upload not found" });
        const bytes = await readBody(req);
        assert.equal(bytes.length, record.sizeBytes, `sizeBytes mismatch for ${record.filename}`);
        assert.equal(sha256(bytes), record.sha256, `sha256 mismatch for ${record.filename}`);
        record.bytes = bytes;
        res.writeHead(200);
        res.end();
        return;
      }

      const completeUpload = /^\/v1\/uploads\/([^/]+)$/.exec(pathname);
      if (req.method === "PATCH" && completeUpload) {
        assert.equal(req.headers.authorization, `Bearer ${API_KEY}`);
        const record = uploads.get(completeUpload[1]);
        if (!record || !record.bytes) return sendJson(res, 400, { error: "upload not received" });
        record.completed = true;
        return sendJson(res, 200, { id: completeUpload[1], status: "completed" });
      }

      if (req.method === "POST" && pathname === `/v1/projects/${PROJECT_ID}/releases`) {
        assert.equal(req.headers.authorization, `Bearer ${API_KEY}`);
        assert.ok(req.headers["idempotency-key"], "missing Idempotency-Key header");
        const payload = JSON.parse((await readBody(req)).toString("utf8"));
        const storedAssets = payload.assets.map((asset) => {
          const record = uploads.get(asset.uploadId);
          assert.ok(record?.completed, `upload ${asset.uploadId} not completed`);
          assert.equal(asset.sha256, record.sha256, `release sha256 mismatch for ${asset.fileName}`);
          const assetId = `ast_${nextAsset++}`;
          const stored = {
            assetId,
            fileName: asset.fileName,
            platform: asset.platform,
            arch: asset.arch,
            sha256: asset.sha256,
            sizeBytes: asset.sizeBytes,
            bytes: record.bytes,
          };
          assetsById.set(assetId, stored);
          return stored;
        });
        const release = {
          id: `rel_${releases.length + 1}`,
          status: "published",
          channel: payload.channel,
          version: payload.version,
          changelogMd: payload.changelogMd,
          assets: storedAssets,
        };
        releases.push(release);
        return sendJson(res, 201, { id: release.id, status: release.status });
      }

      const feedMatch = new RegExp(`^/u/${WORKSPACE}/${PROJECT}(?:/ch/([^/]+))?/([^/]+)$`).exec(pathname);
      if (req.method === "GET" && feedMatch) {
        const channel = feedMatch[1] || "stable";
        const file = feedMatch[2];
        const latest = [...releases].reverse().find((r) => r.channel === channel);
        if (!latest) return sendJson(res, 404, { error: "no release" });

        if (file === "generic.json") {
          return sendWithEtag(
            req,
            res,
            "application/json",
            JSON.stringify({
              version: latest.version,
              assets: latest.assets.map((a) => ({
                fileName: a.fileName,
                url: `${baseUrl}/r/${a.assetId}`,
                platform: a.platform,
                arch: a.arch,
                sha256: a.sha256,
                sizeBytes: a.sizeBytes,
              })),
            }),
          );
        }
        if (file === "install.sh") {
          const lines = latest.assets
            .filter((a) => a.platform === "darwin" || a.platform === "linux")
            .map((a) => `# ${a.platform}/${a.arch} ${a.sha256}`);
          return sendWithEtag(req, res, "text/x-shellscript", `#!/bin/sh\n# ${latest.version}\n${lines.join("\n")}\n`);
        }
        if (file === "install.ps1") {
          const lines = latest.assets
            .filter((a) => a.platform === "windows")
            .map((a) => `# ${a.platform}/${a.arch} ${a.sha256}`);
          return sendWithEtag(req, res, "text/plain", `# ${latest.version}\n${lines.join("\n")}\n`);
        }
        if (file === "changelog.json") {
          return sendWithEtag(
            req,
            res,
            "application/json",
            JSON.stringify({ releases: releases.map((r) => ({ version: r.version, changelogMd: r.changelogMd })) }),
          );
        }
        if (file === "changelog.xml") {
          return sendWithEtag(
            req,
            res,
            "application/atom+xml",
            `<feed><entry><title>${latest.version}</title></entry></feed>`,
          );
        }
        if (file === "changelog.md") {
          return sendWithEtag(req, res, "text/markdown", `# ${latest.version}\n\n${latest.changelogMd}\n`);
        }
      }

      const assetMatch = /^\/r\/([^/]+)$/.exec(pathname);
      if (req.method === "GET" && assetMatch) {
        const asset = assetsById.get(assetMatch[1]);
        if (!asset) return sendJson(res, 404, { error: "asset not found" });
        const thn = url.searchParams.get("thn");
        const downloadName = thn ? `${asset.fileName}__thn_${thn}__` : asset.fileName;
        const headers = {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="${downloadName}"`,
        };
        const range = req.headers.range;
        if (range) {
          const m = /^bytes=(\d+)-(\d+)$/.exec(range);
          assert.ok(m, `unexpected Range header: ${range}`);
          const start = Number(m[1]);
          const end = Number(m[2]);
          const slice = asset.bytes.subarray(start, end + 1);
          res.writeHead(206, {
            ...headers,
            "Content-Range": `bytes ${start}-${end}/${asset.bytes.length}`,
            "Content-Length": String(slice.length),
          });
          res.end(slice);
          return;
        }
        res.writeHead(200, { ...headers, "Content-Length": String(asset.bytes.length) });
        res.end(asset.bytes);
        return;
      }

      if (req.method === "POST" && (pathname === `/c/${PROJECT}/boot-ok` || pathname === `/c/${PROJECT}`)) {
        const deviceId = req.headers["x-device-id"];
        assert.ok(typeof deviceId === "string" && deviceId.length > 0, "missing X-Device-Id header");
        const payload = JSON.parse((await readBody(req)).toString("utf8"));
        if (pathname.endsWith("/boot-ok")) {
          bootReports.push({ deviceId, payload });
        } else {
          crashReports.push({ deviceId, payload });
        }
        return sendJson(res, 202, { accepted: true, halted: false });
      }

      if (req.method === "POST" && pathname === "/mcp") {
        if (req.headers.authorization !== `Bearer ${API_KEY}`) {
          res.writeHead(401, {
            "WWW-Authenticate": `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
          });
          res.end();
          return;
        }
        const rpc = JSON.parse((await readBody(req)).toString("utf8"));
        if (rpc.method === "initialize") {
          return sendJson(res, 200, { jsonrpc: "2.0", id: rpc.id, result: { serverInfo: { name: "thoon" } } });
        }
        if (rpc.method === "tools/list") {
          return sendJson(res, 200, { jsonrpc: "2.0", id: rpc.id, result: { tools: [{ name: "releases_list" }] } });
        }
        if (rpc.method === "tools/call" && rpc.params?.name === "releases_list") {
          return sendJson(res, 200, {
            jsonrpc: "2.0",
            id: rpc.id,
            result: {
              structuredContent: {
                releases: releases.map((r) => ({ id: r.id, version: r.version, channel: r.channel })),
              },
            },
          });
        }
      }

      sendJson(res, 404, { error: `unhandled ${req.method} ${pathname}` });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  return { server, baseUrl, uploads, releases, bootReports, crashReports };
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function runNode(script, args, env) {
  const { stdout, stderr } = await execFileAsync(process.execPath, [join(repoRoot, script), ...args], {
    cwd: repoRoot,
    env: { ...process.env, ...env },
  });
  if (stdout.trim()) process.stdout.write(stdout);
  if (stderr.trim()) process.stderr.write(stderr);
}

const tempDir = await mkdtemp(join(tmpdir(), "thoon-examples-smoke-"));
const backupDist = join(tempDir, "cli-app-dist-backup");
let hadExistingDist = false;
let mock;

try {
  // Preserve any existing cli-app/dist directory.
  if (await exists(cliDistDir)) {
    hadExistingDist = true;
    await rename(cliDistDir, backupDist);
  }

  // Create deterministic mock release artifacts matching cli-app/release.json.
  await mkdir(cliDistDir, { recursive: true });
  const mockFiles = [
    `hello-thoon-${VERSION}-darwin-arm64.tar.gz`,
    `hello-thoon-${VERSION}-linux-x64.tar.gz`,
    `hello-thoon-${VERSION}-windows-x64.zip`,
  ];
  for (const name of mockFiles) {
    await writeFile(join(cliDistDir, name), Buffer.concat([Buffer.from(`mock:${name}:`), randomBytes(512)]));
  }

  mock = await startMockServer();
  const baseEnv = {
    THOON_API_URL: mock.baseUrl,
    THOON_WORKSPACE: WORKSPACE,
    THOON_PROJECT: PROJECT,
    THOON_API_KEY: API_KEY,
    THOON_DASH_URL: "",
  };

  console.log(`Mock Thoon API listening on ${mock.baseUrl}`);
  await runNode("scripts/publish.mjs", ["cli-app", VERSION], baseEnv);
  await runNode("scripts/verify.mjs", ["cli-app", VERSION], baseEnv);

  // Verify mock server received all expected uploads, release, and Crash Guard headers.
  assert.equal(mock.uploads.size, 3, "expected 3 uploaded assets");
  assert.equal(mock.releases.length, 1, "expected 1 published release");
  assert.equal(mock.bootReports.length, 1, "expected 1 boot-ok report");
  assert.equal(mock.crashReports.length, 1, "expected 1 crash report");
  assert.ok(mock.bootReports[0].deviceId.startsWith("examples-e2e-"), "expected X-Device-Id on boot-ok");

  // Verify thoon.mjs rejects plaintext non-loopback HTTP URLs.
  await assert.rejects(
    runNode("scripts/publish.mjs", ["cli-app", VERSION], {
      ...baseEnv,
      THOON_API_URL: "http://example.com",
    }),
    /must use https:\/\//,
  );

  // Verify thoon.mjs fails fast when required env vars are unset.
  await assert.rejects(
    runNode("scripts/publish.mjs", ["cli-app", VERSION], {
      ...baseEnv,
      THOON_WORKSPACE: "",
    }),
    /THOON_WORKSPACE is not set/,
  );

  console.log("smoke-local: all checks passed");
} finally {
  if (mock) await new Promise((resolve) => mock.server.close(resolve));
  await rm(cliDistDir, { recursive: true, force: true });
  if (hadExistingDist) await rename(backupDist, cliDistDir);
  await rm(tempDir, { recursive: true, force: true });
}
