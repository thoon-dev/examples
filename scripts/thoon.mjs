// A small client for Thoon's API with no dependencies. The CLI and the release action do the same.
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Set THOON_API_URL, THOON_WORKSPACE, and THOON_PROJECT.`);
  return value;
}

/** Rejects plaintext http:// except on loopback addresses (for local smoke tests). */
export function assertSafeUrl(raw, label = "URL") {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${label} is not a valid URL: ${raw}`);
  }
  const isLoopback =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "[::1]" ||
    parsed.hostname === "::1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) {
    throw new Error(`${label} must use https:// (got ${parsed.protocol}//${parsed.host})`);
  }
  return parsed.toString().replace(/\/+$/, "");
}

export const API_URL = assertSafeUrl(requireEnv("THOON_API_URL"), "THOON_API_URL");
export const WORKSPACE = requireEnv("THOON_WORKSPACE");
export const PROJECT = requireEnv("THOON_PROJECT");

const ATTEMPTS = 4;

/** Retries network errors, 429 and 5xx. Every request here is safe to repeat. */
export async function request(url, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const last = attempt === ATTEMPTS;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000), ...init });
      if (last || (res.status !== 429 && res.status < 500)) return res;
      await res.body?.cancel();
    } catch (err) {
      if (last) throw err;
    }
    await sleep(attempt * 2_000);
  }
}

async function readJson(res, label) {
  const text = await res.text();
  if (!res.ok) throw new Error(`${label} failed (${res.status}): ${text.slice(0, 500)}`);
  return JSON.parse(text);
}

/** Keeps a token out of the job's log. */
function mask(secret) {
  if (process.env.GITHUB_ACTIONS && secret) console.log(`::add-mask::${secret}`);
  return secret;
}

/** Trades the job's GitHub identity token for a Thoon token that lasts ten minutes. */
async function exchangeOidcToken() {
  const tenantId = requireEnv("THOON_WORKSPACE_ID");
  const policyId = requireEnv("THOON_OIDC_POLICY_ID");
  const url = new URL(assertSafeUrl(requireEnv("ACTIONS_ID_TOKEN_REQUEST_URL"), "ACTIONS_ID_TOKEN_REQUEST_URL"));
  // Thoon accepts only tokens made for this workspace
  url.searchParams.set("audience", `thoon://t/${tenantId}`);
  const identity = await readJson(
    await request(url, { headers: { Authorization: `Bearer ${mask(requireEnv("ACTIONS_ID_TOKEN_REQUEST_TOKEN"))}` } }),
    "GitHub identity token",
  );
  const session = await readJson(
    await request(`${API_URL}/v1/auth/oidc/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId, policyId, idToken: mask(identity.value) }),
    }),
    "Thoon sign-in",
  );
  console.log(`Signed in as ${session.subject}`);
  return mask(session.accessToken);
}

/** Signs in and returns a function that calls the API. THOON_API_KEY is for runs on your own machine. */
export async function signIn() {
  const token = process.env.THOON_API_KEY ? mask(process.env.THOON_API_KEY) : await exchangeOidcToken();
  const api = async (method, path, body, headers = {}) =>
    readJson(
      await request(`${API_URL}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      `${method} ${path}`,
    );
  return { api, token };
}

export async function findProjectId(api) {
  const { projects } = await api("GET", "/v1/projects");
  const project = projects.find(({ slug }) => slug === PROJECT);
  if (!project) throw new Error(`Project ${PROJECT} not found in this workspace`);
  return project.id;
}

export const digest = (algorithm, bytes, encoding = "hex") => createHash(algorithm).update(bytes).digest(encoding);

/** Reads an example's release.json, with the version filled in and the files loaded. */
export async function readRelease(example, version) {
  const root = new URL(`../${example}/`, import.meta.url);
  const { channel, signatureField, assets } = JSON.parse(await readFile(new URL("release.json", root), "utf8"));
  return {
    channel,
    assets: await Promise.all(
      assets.map(async ({ file, ...target }) => {
        const fileName = file.replaceAll("{version}", version);
        const filePath = fileURLToPath(new URL(`dist/${fileName}`, root));
        const signature = signatureField
          ? { [signatureField]: (await readFile(`${filePath}.sig`, "utf8")).trim() }
          : {};
        return { fileName, bytes: await readFile(filePath), ...target, ...signature };
      }),
    ),
  };
}

/** Reserves an upload, sends the file to the address it gets, and marks it complete. */
export async function upload(api, projectId, { fileName, bytes }) {
  const { id, upload: target } = await api("POST", `/v1/projects/${projectId}/uploads`, {
    filename: fileName,
    contentType: "application/octet-stream",
    sizeBytes: bytes.length,
    sha256: digest("sha256", bytes),
  });
  const uploadUrl = assertSafeUrl(target.url, `Upload target URL for ${fileName}`);
  const sent = await request(uploadUrl, { method: target.method, headers: target.headers, body: bytes });
  if (!sent.ok) throw new Error(`Upload of ${fileName} failed (${sent.status}): ${await sent.text()}`);
  await api("PATCH", `/v1/uploads/${id}`);
  console.log(`Uploaded ${fileName} (${bytes.length} bytes)`);
  return id;
}

export function publish(api, projectId, release) {
  return api("POST", `/v1/projects/${projectId}/releases`, release, { "Idempotency-Key": randomUUID() });
}
