// How a real app asks for updates. The address comes from electron-builder.yml.
import { app } from "electron";
import electronUpdater from "electron-updater";

app.whenReady().then(() => electronUpdater.autoUpdater.checkForUpdatesAndNotify());
