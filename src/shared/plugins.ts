/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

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
}

export interface ExternalPluginSource {
    fileName: string;
    source: string;
}

export interface ExternalPluginInstallResult {
    ok: boolean;
    error?: string;
    plugin?: InstalledExternalPluginMeta;
}
