/*
 * RedTiger, a modification for Discord's desktop app
 * Copyright (c) 2022 Vendicated and contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import { fetchBuffer, fetchJson } from "@main/utils/http";
import { IpcEvents } from "@shared/IpcEvents";
import { REDTIGER_USER_AGENT } from "@shared/redtigerUserAgent";
import { ipcMain } from "electron";
import { readFile, writeFile } from "fs/promises";
import { join } from "path";

import gitHash from "~git-hash";
import gitRemote from "~git-remote";

import { serializeErrors, REDTIGER_FILES } from "./common";

const API_BASE = `https://api.github.com/repos/${gitRemote}`;
let PendingUpdates = [] as [string, string][];
let PendingHash: string | null = null;
let AppliedHash: string | null = null;

async function githubGet<T = any>(endpoint: string) {
    return fetchJson<T>(API_BASE + endpoint, {
        headers: {
            Accept: "application/vnd.github+json",
            // "All API requests MUST include a valid User-Agent header.
            // Requests with no User-Agent header will be rejected."
            "User-Agent": REDTIGER_USER_AGENT
        }
    });
}

async function calculateGitChanges() {
    const isOutdated = await fetchUpdates();
    if (!isOutdated) return [];

    return [{
        hash: PendingHash ?? "",
        author: "RedTiger",
        message: "A new version is available on GitHub"
    }];
}

function getReleaseHash(data: any): string {
    const lastWord = String(data?.name ?? "").trim().split(/\s+/).pop() ?? "";
    if (/^[0-9a-f]{7,40}$/i.test(lastWord)) return lastWord;

    // Fallback for releases whose title does not end with the commit hash.
    const tag = String(data?.tag_name ?? "");
    const fromTag = tag.startsWith("auto-") ? tag.slice(5) : tag;
    return /^[0-9a-f]{7,40}$/i.test(fromTag) ? fromTag : lastWord;
}

async function getInstalledRendererHash() {
    // RedTiger installs runtime files in the "dist" folder under user data.
    // Read the renderer that matches the current platform first: a Discord
    // desktop install can also keep a stale redtigerDesktopRenderer.js (and
    // vice versa) inside the same dist folder.
    const expected = IS_DISCORD_DESKTOP ? "renderer.js" : "redtigerDesktopRenderer.js";
    const candidates = [expected, "renderer.js", "redtigerDesktopRenderer.js"]
        .filter((name, index, all) => all.indexOf(name) === index);

    for (const name of candidates) {
        try {
            const content = await readFile(join(__dirname, name), "utf8");
            const match = content.match(/^\/\/ RedTiger ([0-9a-f]{7,40})/m);
            if (match) return match[1];
        } catch {
            // ignore missing/unreadable file
        }
    }

    // Last resort: hash written by the last successful in-app update.
    try {
        const marker = JSON.parse(await readFile(join(__dirname, "applied-update.json"), "utf8"));
        if (typeof marker?.hash === "string") return marker.hash;
    } catch {
        // ignore missing/unreadable marker
    }

    return gitHash;
}

async function fetchUpdates() {
    PendingUpdates = [];
    PendingHash = null;

    let data: any;
    try {
        data = await githubGet("/releases/latest");
    } catch (err) {
        if (String(err).includes(" 404 ")) return false;
        throw err;
    }

    const hash = getReleaseHash(data);
    const installedHash = await getInstalledRendererHash();
    if (hash === installedHash || hash === AppliedHash)
        return false;

    const seen = new Set<string>();
    data.assets.forEach(({ name, browser_download_url }) => {
        if (seen.has(name)) return;
        if (REDTIGER_FILES.some(s => name.startsWith(s))) {
            seen.add(name);
            PendingUpdates.push([name, browser_download_url]);
        }
    });

    if (PendingUpdates.length === 0)
        return false;

    PendingHash = hash;
    return true;
}

async function applyUpdates() {
    if (PendingUpdates.length === 0)
        await fetchUpdates();

    if (PendingUpdates.length === 0)
        return true;

    const fileContents = await Promise.all(PendingUpdates.map(async ([name, url]) => {
        const contents = await fetchBuffer(url);
        return [join(__dirname, name), contents] as const;
    }));

    await Promise.all(fileContents.map(async ([filename, contents]) =>
        writeFile(filename, contents))
    );

    AppliedHash = PendingHash ?? AppliedHash;
    PendingUpdates = [];
    PendingHash = null;

    if (AppliedHash) {
        try {
            await writeFile(
                join(__dirname, "applied-update.json"),
                JSON.stringify({ hash: AppliedHash, appliedAt: new Date().toISOString() }),
                "utf8"
            );
        } catch {
            // The marker is only a hint; the renderer hash is checked first.
        }
    }

    return true;
}

ipcMain.handle(IpcEvents.GET_REPO, serializeErrors(() => `https://github.com/${gitRemote}`));
ipcMain.handle(IpcEvents.GET_UPDATES, serializeErrors(calculateGitChanges));
ipcMain.handle(IpcEvents.UPDATE, serializeErrors(fetchUpdates));
ipcMain.handle(IpcEvents.BUILD, serializeErrors(applyUpdates));