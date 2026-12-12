/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

interface GithubRepoRef {
    owner: string;
    repo: string;
}

/**
 * Extracts the GitHub repository of a plugin download/source URL.
 * Handles github.com, raw.githubusercontent.com and codeload.github.com links.
 */
export function githubRepoFromUrl(url?: string): GithubRepoRef | null {
    if (!url) return null;

    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        const segments = parsed.pathname.split("/").filter(Boolean);

        if (host === "raw.githubusercontent.com" || host === "codeload.github.com" || host === "objects.githubusercontent.com") {
            const [owner, repo] = segments;
            if (!owner || !repo) return null;
            return { owner, repo: repo.replace(/\.git$/i, "") };
        }

        if (host === "github.com" || host === "www.github.com") {
            const [owner, repo] = segments;
            if (!owner) return null;
            return { owner, repo: (repo || "").replace(/\.git$/i, "") };
        }
    } catch { /* not a valid URL */ }

    return null;
}

/**
 * Social preview image GitHub generates for a repository. Used as the card
 * thumbnail when the plugin is not part of the BetterDiscord catalogue.
 */
export function githubThumbnailUrl(url?: string): string | undefined {
    const repo = githubRepoFromUrl(url);
    return repo?.repo
        ? `https://opengraph.githubassets.com/1/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`
        : undefined;
}

/** Owner avatar, used as a fallback when the social preview cannot be loaded. */
export function githubAvatarUrl(url?: string): string | undefined {
    const repo = githubRepoFromUrl(url);
    return repo ? `https://github.com/${encodeURIComponent(repo.owner)}.png?size=256` : undefined;
}

export interface LiveBetterDiscordPlugin {
    id: number;
    name: string;
    description: string;
    author: string;
    downloads: number;
    likes: number;
    tags: string[];
    version: string;
    /** Direct URL to the .plugin.js file. */
    url: string;
    /** Human readable source page on betterdiscord.app. */
    source?: string;
    thumbnail?: string;
    createdAt: number;
}

export interface LivePluginCatalog {
    generatedAt: string;
    source: string;
    count: number;
    plugins: LiveBetterDiscordPlugin[];
}

export interface InstalledExternalPluginMeta {
    fileName: string;
    name: string;
    version: string;
    description: string;
    author: string;
    size: number;
    modifiedAt: number;
    /** URL the plugin was downloaded from, when known. Used to check for updates. */
    sourceUrl?: string;
    /** Preview image derived from the plugin source (GitHub social preview, catalogue…). */
    thumbnail?: string;
}

export interface ExternalPluginSource {
    fileName: string;
    source: string;
}

export interface ExternalPluginUpdateInfo {
    fileName: string;
    name: string;
    currentVersion: string;
    latestVersion: string;
    updateAvailable: boolean;
    /** Whether the plugin's source could be located and queried. */
    checked: boolean;
    /** Download URL, when known. */
    url?: string;
    error?: string;
}

export interface ExternalPluginUpdateResult {
    ok: boolean;
    error?: string;
    plugin?: InstalledExternalPluginMeta;
}

export interface ExternalPluginInstallResult {
    ok: boolean;
    error?: string;
    plugin?: InstalledExternalPluginMeta;
}

/**
 * Compares two plugin versions ("1.2.3", "v1.2.3", "1.2.3-beta"…).
 * Returns a positive number when `a` is newer than `b`, negative when older.
 */
export function comparePluginVersions(a: string, b: string): number {
    const normalize = (value: string) => value
        .trim()
        .replace(/^v/i, "")
        .split(/[+-]/)[0]
        .split(".")
        .map(part => Number.parseInt(part, 10) || 0);

    const left = normalize(a);
    const right = normalize(b);
    const length = Math.max(left.length, right.length);

    for (let i = 0; i < length; i++) {
        const diff = (left[i] ?? 0) - (right[i] ?? 0);
        if (diff !== 0) return diff > 0 ? 1 : -1;
    }

    return 0;
}
