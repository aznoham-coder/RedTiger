/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface LiveBetterDiscordTheme {
    id: number;
    name: string;
    description: string;
    author: string;
    downloads: number;
    likes: number;
    tags: string[];
    version: string;
    url: string;
    source?: string;
    thumbnail?: string;
    createdAt: number;
}

export interface LiveBetterDiscordCatalog {
    generatedAt: string;
    source: string;
    count: number;
    themes: LiveBetterDiscordTheme[];
}

export interface LiveGithubTheme {
    id: string;
    name: string;
    description: string;
    author: string;
    repository: string;
    pageUrl: string;
    installUrl?: string;
    cssPath: string;
    branch: string;
    stars: number;
    forks: number;
    watchers: number;
    issues: number;
    language?: string;
    license?: string;
    tags: string[];
    thumbnail?: string;
    images?: string[];
    createdAt: number;
    updatedAt: number;
    archived: boolean;
}

export interface LiveShopCatalogs {
    betterdiscord: LiveBetterDiscordCatalog | null;
    github: LiveGithubTheme[] | null;
    fetchedAt: number;
    errors: string[];
}

export interface GithubThemeResolution {
    installUrl?: string;
    cssPath?: string;
    branch: string;
    /** Human readable reason when no CSS could be resolved. */
    error?: string;
}

export interface GithubThemeDetails {
    theme: LiveGithubTheme;
    resolution: GithubThemeResolution;
}
