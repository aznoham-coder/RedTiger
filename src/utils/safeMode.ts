/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Safe mode is stored as a marker file in RedTiger's data directory so it can be
 * enabled from the installer/launcher even when Discord cannot boot RedTiger's
 * settings. While active, no theme, QuickCSS or plugin is loaded.
 */
export const isSafeMode = (() => {
    if (IS_WEB) return false;

    try {
        return !!RedTigerNative.safeMode.get();
    } catch {
        return false;
    }
})();

export async function setSafeMode(enabled: boolean) {
    if (IS_WEB) return false;

    try {
        return await RedTigerNative.safeMode.set(enabled);
    } catch {
        return false;
    }
}
