/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IpcEvents } from "@shared/IpcEvents";
import { ipcMain } from "electron";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { dirname } from "path";

import { SAFE_MODE_FILE } from "./utils/constants";

export function isSafeModeEnabled() {
    try {
        return existsSync(SAFE_MODE_FILE);
    } catch {
        return false;
    }
}

export function setSafeMode(enabled: boolean) {
    try {
        if (enabled) {
            mkdirSync(dirname(SAFE_MODE_FILE), { recursive: true });
            writeFileSync(SAFE_MODE_FILE, `enabled ${new Date().toISOString()}\n`, "utf-8");
        } else {
            rmSync(SAFE_MODE_FILE, { force: true });
        }
        return true;
    } catch (error) {
        console.error("[RedTiger] Failed to update safe mode", error);
        return false;
    }
}

ipcMain.on(IpcEvents.GET_SAFE_MODE, event => {
    event.returnValue = isSafeModeEnabled();
});

ipcMain.handle(IpcEvents.SET_SAFE_MODE, (_event, enabled: boolean) => setSafeMode(!!enabled));
