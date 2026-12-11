/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IpcEvents } from "@shared/IpcEvents";
import type {
    GithubThemeDetails,
    GithubThemeResolution,
    LiveBetterDiscordCatalog,
    LiveGithubTheme,
    LiveShopCatalogs
} from "@shared/shop";
import { ipcMain } from "electron";

const GITHUB_API = "https://api.github.com";
const USER_AGENT = "RedTiger-Shop/1.0";
const BRANCH_FALLBACK = "main";

// Catalogue fetches are shared between windows and cheap refreshes so a burst
// of clicks cannot exhaust GitHub's unauthenticated quota (10 searches/minute).
const CATALOG_CACHE_TTL = 60_000;
const CATALOG_MIN_FORCE_INTERVAL = 15_000;
let catalogCache: { at: number; value: LiveShopCatalogs; } | null = null;
let catalogInFlight: Promise<LiveShopCatalogs> | null = null;

// The committed catalogues are a snapshot. A live refresh queries GitHub and
// betterdiscord.app directly so newly published themes show up without waiting
// for a new RedTiger release.

const GITHUB_SEARCH_QUERIES = [
    "topic:discord-theme",
    "topic:discord-themes",
    "topic:betterdiscord-theme",
    "topic:vencord-theme",
    "discord theme in:name,description"
];

const THEME_TOPICS = new Set([
    "discord-theme",
    "discord-themes",
    "betterdiscord-theme",
    "betterdiscord-themes",
    "vencord-theme",
    "vencord-themes",
    "replugged-theme",
    "replugged-themes",
    "powercord-theme",
    "powercord-themes"
]);

const BLOCKED_TOPICS = new Set([
    "discord-client",
    "discord-clients",
    "discord-mod",
    "discord-mods",
    "discord-bot",
    "discord-bots",
    "discord-plugins",
    "discord-plugin",
    "client",
    "clients",
    "mod",
    "mods",
    "bot",
    "bots",
    "plugins",
    "plugin",
    "linux",
    "dotfiles",
    "wallpaper",
    "wallpapers",
    "operating-system",
    "os",
    "proxmox",
    "soundcloud",
    "music",
    "vscode-extension",
    "browser-extension",
    "obsidian",
    "hacktoberfest"
]);

const BLOCKED_PATTERNS = [
    /\b(?:discord|discordapp)\s+(?:client|bot|mod|mods|plugin|plugins|api|clone|website|launcher)\b/i,
    /\b(?:client|alternative client|custom client|client mod|discord mod)\b/i,
    /\b(?:proxmox|wallpaper|dotfiles|operating system|linux distro|soundcloud|music player|spotify|vscode|browser extension|obsidian)\b/i,
    /\b(?:awesome list|curated list|resources|collection of plugins)\b/i,
    /\b(?:addons?|plugins?)\s+(?:and|&)\s+themes?\b/i,
    /\b(?:themes?)\s+(?:and|&)\s+(?:plugins?|addons?)\b/i,
    /\b(?:chat app|desktop app|electron app|chat client)\b/i,
    /\b(?:generator|generates|dynamically generates|extract)\b/i,
    /\b(?:status icons|server list|indicators?)\b/i
];

const BLOCKED_NAMES = /(?:^|[-_.])(?:addons?|plugins?|snippets?|resources|templates?|generator|pywal|themer|fonts?|userarea|titlebar|bubble-bar|operagx|themelings|discordcss|classnames|learn|activity)(?:[-_.]|$)|icons?$|themes?[-_]?(?:and|&)[-_]?plugins?|themesandplugins/i;

const BLOCKED_DESCRIPTIONS = /\b(?:collection|addons?|plugins?|snippets?|guide|template|generator|generates|extract|themer|class(?:es|names?)?|sillytavern|android|xposed|proxmox|obsidian|vscode|browser extension|operating system|wallpaper|dotfiles|soundcloud|music player|pywal|ex-theme|moved to)\b/i;

const COLLECTION_NAMES = new Set([
    "themes",
    "discord-theme",
    "discord-themes",
    "betterdiscord-theme",
    "betterdiscord-themes",
    "vencord-themes",
    "themes-folder"
]);

const GENERIC_TOPICS = new Set([
    "discord", "theme", "themes", "css", "betterdiscord", "vencord", "replugged",
    "powercord", "stylus", "scss", "sass", "hacktoberfest", "customization"
]);

const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function cleanText(value: unknown, max: number) {
    if (typeof value !== "string") return "";
    const text = value.replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

function githubHeaders() {
    return {
        Accept: "application/vnd.github+json",
        "User-Agent": USER_AGENT
    };
}

function isThemeRepo(repo: any) {
    const topics = (repo.topics ?? []).map((topic: string) => topic.toLowerCase());
    const name = repo.name ?? "";
    const description = repo.description ?? "";
    const haystack = `${name} ${description} ${topics.join(" ")}`;
    const hasThemeTopic = topics.some((topic: string) => THEME_TOPICS.has(topic));
    const mentionsTheme = /theme/i.test(haystack) && /discord/i.test(haystack);

    if (!hasThemeTopic && !mentionsTheme) return false;
    if (!description.trim() && !hasThemeTopic && !/theme/i.test(name)) return false;
    if (topics.some((topic: string) => BLOCKED_TOPICS.has(topic))) return false;
    if (repo.archived) return false;
    if (COLLECTION_NAMES.has(name.toLowerCase())) return false;
    if (BLOCKED_NAMES.test(name)) return false;
    if (BLOCKED_DESCRIPTIONS.test(description)) return false;
    if (BLOCKED_PATTERNS.some(re => re.test(haystack))) return false;
    if (/<[a-z][\s\S]*>/i.test(description)) return false;

    return true;
}

function scoreCss(file: string, repoName: string) {
    const lower = file.toLowerCase();
    const depth = lower.split("/").length - 1;
    let score = 0;

    if (lower.endsWith(".theme.css")) score += 50;
    if (lower.startsWith("build/")) score += 35;
    if (lower.startsWith("dist/")) score += 30;
    if (lower.startsWith("clients/")) score += 20;
    if (lower.includes(repoName.toLowerCase())) score += 10;
    score -= depth * 10;
    if (/flavou?r|variant|preset|theme\//.test(lower)) score -= 20;
    if (/\.user\.css$/.test(lower)) score -= 25;
    if (/\.min\.css$/.test(lower)) score -= 10;
    if (/\.module\.css$/.test(lower)) score -= 60;

    return score;
}

function pickCss(files: string[], repoName: string) {
    const candidates = files.filter(file => {
        if (!/\.css$/i.test(file)) return false;
        if (/node_modules|(?:^|\/)docs?\//i.test(file)) return false;
        if (/(?:^|\/)(?:src|modules?|components?|addons?|community|deprecated|examples?|tests?|demos?|dev)\//i.test(file)) return false;
        if (/(?:^|\/)(?:config|variables?|colou?rs?|fonts?|font-face|bootstrap|kernel|hooks|keyframes|common|general|utils?|helpers?|mixins?|reset|normalize|animations?|transitions?)[^/]*\.css$/i.test(file)) return false;
        return true;
    });

    if (candidates.length === 0) return null;

    const best = (list: string[]) => list.sort((a, b) => scoreCss(b, repoName) - scoreCss(a, repoName) || a.length - b.length)[0];

    const themeFiles = candidates.filter(file => /\.theme\.css$/i.test(file));
    if (themeFiles.length > 0) return best(themeFiles);

    const named = candidates.filter(file => {
        const lower = file.toLowerCase();
        const depth = lower.split("/").length - 1;
        const filename = lower.split("/").pop()!;
        return /(?:^|\/)(?:build|dist|clients?)\//.test(lower)
            || (depth <= 1 && /(?:^|\/)(?:main|index|style|theme|discord|mod)[^/]*\.css$/.test(lower))
            || filename.includes(repoName.toLowerCase());
    });
    if (named.length > 0) return best(named);

    const rootFiles = candidates.filter(file => !file.includes("/"));
    if (rootFiles.length === 1) return rootFiles[0];

    return null;
}

function mapGithubRepo(repo: any): LiveGithubTheme {
    const [owner] = String(repo.full_name).split("/");
    const topics = (repo.topics ?? [])
        .map((tag: string) => String(tag).toLowerCase())
        .filter((tag: string) => !GENERIC_TOPICS.has(tag))
        .slice(0, 8);
    const thumbnail = `https://opengraph.githubassets.com/1/${repo.full_name}`;

    return {
        id: repo.full_name,
        name: cleanText(repo.name, 80),
        description: cleanText(repo.description ?? "", 220),
        author: owner,
        repository: repo.full_name,
        pageUrl: repo.html_url,
        installUrl: undefined,
        cssPath: "",
        branch: repo.default_branch || BRANCH_FALLBACK,
        stars: repo.stargazers_count ?? 0,
        forks: repo.forks_count ?? 0,
        watchers: repo.subscribers_count ?? repo.watchers_count ?? 0,
        issues: repo.open_issues_count ?? 0,
        language: repo.language ?? undefined,
        license: repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION" ? repo.license.spdx_id : undefined,
        tags: topics,
        thumbnail,
        images: [thumbnail],
        createdAt: Date.parse(repo.created_at) || 0,
        updatedAt: Date.parse(repo.pushed_at ?? repo.updated_at) || 0,
        archived: !!repo.archived
    };
}

async function fetchGithubSearch(query: string) {
    const url = `${GITHUB_API}/search/repositories?q=${encodeURIComponent(query)}&sort=updated&order=desc&per_page=100`;
    const response = await fetch(url, { headers: githubHeaders() });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    return Array.isArray(data?.items) ? data.items : [];
}

async function fetchGithubThemes(): Promise<LiveGithubTheme[]> {
    const byRepository = new Map<string, any>();
    let lastError = "";

    for (const query of GITHUB_SEARCH_QUERIES) {
        try {
            const items = await fetchGithubSearch(query);
            for (const repo of items) {
                if (repo?.full_name && !byRepository.has(repo.full_name)) {
                    byRepository.set(repo.full_name, repo);
                }
            }
        } catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
            // Do not stop at the first failure: GitHub's unauthenticated search
            // quota is per egress IP, so the next query can still succeed and
            // partial results are better than falling back to a stale snapshot.
        }
    }

    if (byRepository.size === 0) {
        throw new Error(lastError || "Aucun dépôt GitHub récupéré.");
    }

    return [...byRepository.values()]
        .filter(isThemeRepo)
        .sort((a, b) => Date.parse(b.pushed_at ?? b.updated_at ?? 0) - Date.parse(a.pushed_at ?? a.updated_at ?? 0))
        .slice(0, 200)
        .map(mapGithubRepo);
}

function unflatten(values: any[]) {
    const hydrated = new Array(values.length);
    const HOLE = -2, NAN = -3, POS_INF = -4, NEG_INF = -5, NEG_ZERO = -6;

    function hydrate(index: number): any {
        if (index < 0) {
            switch (index) {
                case -1: return undefined;
                case HOLE: return undefined;
                case NAN: return NaN;
                case POS_INF: return Infinity;
                case NEG_INF: return -Infinity;
                case NEG_ZERO: return -0;
                default: return undefined;
            }
        }
        if (hydrated[index] !== undefined) return hydrated[index];

        const value = values[index];
        if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") return value;

        if (Array.isArray(value)) {
            const array: any[] = [];
            hydrated[index] = array;
            for (const item of value) array.push(typeof item === "number" ? hydrate(item) : item);
            return array;
        }

        const object: Record<string, any> = {};
        hydrated[index] = object;
        for (const key of Object.keys(value)) {
            const item = value[key];
            object[key] = typeof item === "number" ? hydrate(item) : item;
        }
        return object;
    }

    return hydrate(0);
}

async function fetchBetterDiscordCatalog(): Promise<LiveBetterDiscordCatalog> {
    const response = await fetch("https://betterdiscord.app/themes/__data.json", {
        headers: { "User-Agent": USER_AGENT }
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const payload = await response.json();
    const candidates = (payload?.nodes ?? [])
        .filter((node: any) => node?.type === "data" && Array.isArray(node.data) && node.data.length > 10)
        .map((node: any) => unflatten(node.data))
        .filter((root: any) => Array.isArray(root?.addons));

    if (candidates.length === 0) {
        throw new Error("Catalogue BetterDiscord illisible.");
    }

    const themes = candidates[0].addons
        .filter((addon: any) => addon && addon.latestRelease?.rawPath)
        .map((addon: any) => ({
            id: Number(addon.id) || 0,
            name: cleanText(addon.name, 80),
            description: cleanText(addon.description, 200),
            author: cleanText(addon.author?.login?.displayName ?? addon.author?.login?.discordName ?? "Inconnu", 60),
            downloads: Number(addon.downloads) || 0,
            likes: Number(addon.likes) || 0,
            tags: Array.isArray(addon.tags) ? addon.tags.filter((tag: any) => typeof tag === "string").slice(0, 8) : [],
            version: cleanText(addon.latestRelease?.version, 24),
            url: String(addon.latestRelease.rawPath).replace(/^http:/, "https:"),
            source: typeof addon.latestRelease?.filePath === "string" ? addon.latestRelease.filePath.replace(/^http:/, "https:") : undefined,
            thumbnail: addon.thumbnail?.id ? `https://betterdiscord.app/image/${addon.thumbnail.id}` : undefined,
            createdAt: Array.isArray(addon.creationDate) ? Date.parse(addon.creationDate[1]) || 0 : Number(addon.creationDate) || 0
        }))
        .filter((theme: any) => /^https:\/\//.test(theme.url) && /\.css(?:\?.*)?$/.test(theme.url))
        .sort((a: any, b: any) => b.downloads - a.downloads);

    return {
        generatedAt: new Date().toISOString(),
        source: "https://betterdiscord.app/themes",
        count: themes.length,
        themes
    };
}

async function fetchGithubRepository(repository: string) {
    const response = await fetch(`${GITHUB_API}/repos/${repository}`, { headers: githubHeaders() });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    return response.json();
}

export async function resolveCss(repository: string, branch: string): Promise<GithubThemeResolution> {
    const repositoryName = repository.split("/")[1] ?? repository;
    let files: string[] = [];

    try {
        const treeResponse = await fetch(
            `${GITHUB_API}/repos/${repository}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
            { headers: githubHeaders() }
        );

        if (treeResponse.ok) {
            const tree = await treeResponse.json();
            files = (tree?.tree ?? [])
                .filter((entry: any) => entry?.type === "blob")
                .map((entry: any) => entry.path)
                .filter((path: unknown): path is string => typeof path === "string");
        } else if (treeResponse.status === 403 || treeResponse.status === 429) {
            return {
                branch,
                error: "Limite de requêtes GitHub atteinte. Réessaie dans une heure."
            };
        }
    } catch {
        // The release fallback below may still provide a CSS file.
    }

    const cssPath = pickCss(files, repositoryName);
    if (cssPath) {
        return {
            branch,
            cssPath,
            installUrl: `https://cdn.jsdelivr.net/gh/${repository}@${encodeURIComponent(branch)}/${cssPath}`
        };
    }

    try {
        const releaseResponse = await fetch(`${GITHUB_API}/repos/${repository}/releases/latest`, { headers: githubHeaders() });
        if (releaseResponse.ok) {
            const release = await releaseResponse.json();
            const asset = (release?.assets ?? []).find((entry: any) => /\.css$/i.test(entry?.name ?? ""));
            if (asset?.browser_download_url) {
                return { branch, installUrl: asset.browser_download_url };
            }
        }
    } catch {
        // No release: the theme stays visible but not installable.
    }

    return { branch };
}

async function fetchGithubTheme(repository: string, branch?: string): Promise<GithubThemeDetails | null> {
    const normalized = repository.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    if (!REPOSITORY_PATTERN.test(normalized)) return null;

    let repo: any;
    try {
        repo = await fetchGithubRepository(normalized);
    } catch {
        return null;
    }

    const defaultBranch = branch || repo.default_branch || BRANCH_FALLBACK;
    const theme = mapGithubRepo(repo);
    const resolution = await resolveCss(normalized, defaultBranch);

    return {
        theme: {
            ...theme,
            installUrl: resolution.installUrl,
            cssPath: resolution.cssPath ?? ""
        },
        resolution
    };
}

export async function fetchShopCatalogs(force = false): Promise<LiveShopCatalogs> {
    const now = Date.now();
    if (catalogCache && now - catalogCache.at < (force ? CATALOG_MIN_FORCE_INTERVAL : CATALOG_CACHE_TTL)) {
        return catalogCache.value;
    }

    if (catalogInFlight) return catalogInFlight;

    catalogInFlight = collectShopCatalogs();

    try {
        const value = await catalogInFlight;
        catalogCache = { at: Date.now(), value };
        return value;
    } finally {
        catalogInFlight = null;
    }
}

async function collectShopCatalogs(): Promise<LiveShopCatalogs> {
    const errors: string[] = [];

    const [betterdiscordResult, githubResult] = await Promise.allSettled([
        fetchBetterDiscordCatalog(),
        fetchGithubThemes()
    ]);

    let betterdiscord: LiveBetterDiscordCatalog | null = null;
    let github: LiveGithubTheme[] | null = null;

    if (betterdiscordResult.status === "fulfilled") {
        betterdiscord = betterdiscordResult.value;
    } else {
        errors.push(`BetterDiscord : ${betterdiscordResult.reason?.message ?? betterdiscordResult.reason}`);
    }

    if (githubResult.status === "fulfilled") {
        github = githubResult.value;
    } else {
        errors.push(`GitHub : ${githubResult.reason?.message ?? githubResult.reason}`);
    }

    return {
        betterdiscord,
        github,
        fetchedAt: Date.now(),
        errors
    };
}

export function registerShopIpc() {
    ipcMain.handle(IpcEvents.FETCH_SHOP_CATALOGS, (_event, force?: boolean) => fetchShopCatalogs(!!force));
    ipcMain.handle(IpcEvents.FETCH_GITHUB_THEME, (_event, repository: string, branch?: string) => fetchGithubTheme(repository, branch));
    ipcMain.handle(IpcEvents.RESOLVE_GITHUB_THEME_CSS, (_event, repository: string, branch?: string) => {
        const normalized = String(repository ?? "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
        if (!REPOSITORY_PATTERN.test(normalized)) {
            return { branch: branch || BRANCH_FALLBACK, error: "Dépôt GitHub invalide." } satisfies GithubThemeResolution;
        }

        return resolveCss(normalized, branch || BRANCH_FALLBACK);
    });
}

registerShopIpc();
