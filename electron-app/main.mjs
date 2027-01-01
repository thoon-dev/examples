// Reference main process showing electron-updater + Thoon Crash Guard telemetry.
// Copy this into a full Electron project alongside electron-builder.yml.
import { randomUUID } from "node:crypto";
import { app } from "electron";
import electronUpdater from "electron-updater";

const { autoUpdater } = electronUpdater;

const API_URL = (process.env.THOON_API_URL || "https://api.thoon.dev").replace(/\/+$/, "");
const WORKSPACE = process.env.THOON_WORKSPACE || "acme";
const PROJECT = process.env.THOON_PROJECT || "my-app";
const CHANNEL = process.env.THOON_CHANNEL || "electron";
// Persist a stable per-install ID in userData in a real app.
const deviceId = process.env.THOON_DEVICE_ID || randomUUID();

async function sendTelemetry(path, payload) {
  const url = `${API_URL}/c/${encodeURIComponent(PROJECT)}${path}?org=${encodeURIComponent(WORKSPACE)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Device-Id": deviceId },
    body: JSON.stringify({
      version: app.getVersion(),
      channel: CHANNEL,
      platform: process.platform,
      arch: process.arch,
      ...payload,
    }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`Crash Guard ${path || "/"} returned ${res.status}`);
}

autoUpdater.on("error", (err) => {
  console.error("[updater] error:", err);
});

process.on("uncaughtException", (err) => {
  console.error("[crash] uncaughtException:", err);
  void sendTelemetry("", {
    errorType: err.name || "UncaughtException",
    message: err.message || String(err),
  }).catch(() => {});
});

app.whenReady().then(() => {
  // Confirm a healthy launch so Thoon Crash Guard tracks boot success for this version.
  void sendTelemetry("/boot-ok", {}).catch((err) => {
    console.warn("[crash-guard] boot-ok failed:", err.message);
  });
  void autoUpdater.checkForUpdatesAndNotify();
});
