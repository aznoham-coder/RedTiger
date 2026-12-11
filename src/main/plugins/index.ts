/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IpcEvents } from "@shared/IpcEvents";
import type {
    ExternalPluginInstallResult,
    ExternalPluginSource,
    InstalledExternalPluginMeta,
    LiveBetterDiscordPlugin,
    LivePluginCatalog
} from "@shared/plugins";
import { ipcMain } from "electron";
import { mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "fs";
import { join } from "path";

import { PLUGINS_DIR } from "../utils/constants";
import { ensureSafePath } from "../utils/ensureSafePath";
import { unflatten } from "../utils/unflatten";

const USER_AGENT = "RedTiger-PluginShop/1.0";
const CATALOG_CACHE_TTL = 5 * 60_000;
const CATALOG_MIN_FORCE_INTERVAL = 15_000;
const MAX_PLUGIN_SIZE = 2 * 1024 * 1024;

const PLUGIN_HOSTS = new Set([
    "raw.githubusercontent.com",
    "github.com",
    "objects.githubusercontent.com",
    "cdn.jsdelivr.net",
    "betterdiscord.app",
    "www.betterdiscord.app"
]);

let catalogCache: { at: number; value: LivePluginCatalog; } | null = null;
let catalogInFlight: Promise<LivePluginCatalog> | null = null;

function cleanText(value: unknown, max: number) {
    if (typeof value !== "string") return "";
    const text = value.replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

export function parsePluginMeta(source: string, fallbackName: string) {
    const read = (tag: string) => {
        const match = source.match(new RegExp(`@${tag}\\s+([^\\r\\n]+)`, "i"));
        return match?.[1]?.trim() ?? "";
    };

    return {
        name: cleanText(read("name") || fallbackName, 80),
        version: cleanText(read("version"), 24),
        description: cleanText(read("description"), 240),
        author: cleanText(read("author"), 120)
    };
}

function safeFileName(name: string) {
    const cleaned = name
        .replace(/\.plugin\.js$/i, "")
        .replace(/[^A-Za-z0-9._-]+/g, "_")
        .replace(/^[._-]+|[._-]+$/g, "")
        .slice(0, 80);

    return `${cleaned || `plugin-${Date.now()}`}.plugin.js`;
}

function pluginMetaFromFile(fileName: string): InstalledExternalPluginMeta | null {
    const safePath = ensureSafePath(PLUGINS_DIR, fileName);
    if (!safePath) return null;

    try {
        const source = readFileSync(safePath, "utf-8");
        const stat = statSync(safePath);
        const meta = parsePluginMeta(source, fileName.replace(/\.plugin\.js$/i, ""));

        return {
            fileName,
            name: meta.name,
            version: meta.version,
            description: meta.description,
            author: meta.author,
            size: stat.size,
            modifiedAt: stat.mtimeMs
        };
    } catch {
        return null;
    }
}

export function listInstalledExternalPlugins(): InstalledExternalPluginMeta[] {
    try {
        mkdirSync(PLUGINS_DIR, { recursive: true });
        return readdirSync(PLUGINS_DIR)
            .filter(fileName => /\.plugin\.js$/i.test(fileName))
            .map(pluginMetaFromFile)
            .filter((meta): meta is InstalledExternalPluginMeta => !!meta)
            .sort((a, b) => a.name.localeCompare(b.name, "fr-FR"));
    } catch {
        return [];
    }
}

export function readInstalledExternalPlugin(fileName: string): ExternalPluginSource | null {
    const safePath = ensureSafePath(PLUGINS_DIR, fileName);
    if (!safePath) return null;

    try {
        return { fileName, source: readFileSync(safePath, "utf-8") };
    } catch {
        return null;
    }
}

export function removeInstalledExternalPlugin(fileName: string) {
    const safePath = ensureSafePath(PLUGINS_DIR, fileName);
    if (!safePath) return false;

    try {
        unlinkSync(safePath);
        return true;
    } catch {
        return false;
    }
}

function isAllowedPluginUrl(url: URL) {
    return url.protocol === "https:" && PLUGIN_HOSTS.has(url.hostname);
}

export async function installExternalPlugin(rawUrl: string, fallbackName?: string): Promise<ExternalPluginInstallResult> {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        return { ok: false, error: "Lien de plugin invalide." };
    }

    if (!isAllowedPluginUrl(url)) {
        return { ok: false, error: "Ce domaine n'est pas autorisé pour les plugins BetterDiscord." };
    }

    try {
        const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
        if (!response.ok) {
            return { ok: false, error: `Téléchargement impossible (HTTP ${response.status}).` };
        }

        const source = await response.text();
        if (source.length === 0) {
            return { ok: false, error: "Le fichier du plugin est vide." };
        }
        if (source.length > MAX_PLUGIN_SIZE) {
            return { ok: false, error: "Le fichier du plugin est trop volumineux." };
        }
        if (!/@name\b/i.test(source) && !/module\.exports/i.test(source) && !/BdApi/.test(source)) {
            return { ok: false, error: "Ce fichier ne ressemble pas à un plugin BetterDiscord." };
        }

        mkdirSync(PLUGINS_DIR, { recursive: true });

        const meta = parsePluginMeta(source, fallbackName || url.pathname.split("/").pop() || "plugin");
        let fileName = safeFileName(meta.name || fallbackName || "plugin");
        let target = join(PLUGINS_DIR, fileName);
        let index = 2;

        while (ensureSafePath(PLUGINS_DIR, fileName) && statSyncSafe(target)) {
            fileName = safeFileName(`${meta.name || fallbackName || "plugin"}-${index++}`);
            target = join(PLUGINS_DIR, fileName);
        }

        writeFileSync(target, source, "utf-8");

        const installed = pluginMetaFromFile(fileName);
        return installed ? { ok: true, plugin: installed } : { ok: false, error: "Le plugin a été téléchargé mais reste illisible." };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}

function statSyncSafe(path: string) {
    try {
        return statSync(path);
    } catch {
        return null;
    }
}

async function fetchBetterDiscordPlugins(): Promise<LivePluginCatalog> {
    const response = await fetch("https://betterdiscord.app/plugins/__data.json", {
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

    const plugins = candidates[0].addons
        .filter((addon: any) => addon && addon.latestRelease?.rawPath)
        .map((addon: any): LiveBetterDiscordPlugin => ({
            id: Number(addon.id) || 0,
            name: cleanText(addon.name, 80),
            description: cleanText(addon.description, 240),
            author: cleanText(addon.author?.login?.displayName ?? addon.author?.login?.discordName ?? "Inconnu", 60),
            downloads: Number(addon.downloads) || 0,
            likes: Number(addon.likes) || 0,
            tags: Array.isArray(addon.tags) ? addon.tags.filter((tag: any) => typeof tag === "string").slice(0, 8) : [],
            version: cleanText(addon.latestRelease?.version, 24),
            url: String(addon.latestRelease.rawPath).replace(/^http:/, "https:"),
            source: typeof addon.latestRelease?.filePath === "string"
                ? addon.latestRelease.filePath.replace(/^http:/, "https:")
                : `https://betterdiscord.app/plugin/${encodeURIComponent(String(addon.name))}`,
            thumbnail: addon.thumbnail?.id ? `https://betterdiscord.app/image/${addon.thumbnail.id}` : undefined,
            createdAt: Array.isArray(addon.creationDate) ? Date.parse(addon.creationDate[1]) || 0 : Number(addon.creationDate) || 0
        }))
        .filter((plugin: LiveBetterDiscordPlugin) => /^https:\/\//.test(plugin.url) && /\.js(?:\?.*)?$/i.test(plugin.url))
        .sort((a: LiveBetterDiscordPlugin, b: LiveBetterDiscordPlugin) => b.downloads - a.downloads);

    return {
        generatedAt: new Date().toISOString(),
        source: "https://betterdiscord.app/plugins",
        count: plugins.length,
        plugins
    };
}

export async function fetchPluginCatalog(force = false): Promise<LivePluginCatalog> {
    const now = Date.now();
    if (catalogCache && now - catalogCache.at < (force ? CATALOG_MIN_FORCE_INTERVAL : CATALOG_CACHE_TTL)) {
        return catalogCache.value;
    }
    if (catalogInFlight) return catalogInFlight;

    catalogInFlight = fetchBetterDiscordPlugins();

    try {
        const value = await catalogInFlight;
        catalogCache = { at: Date.now(), value };
        return value;
    } finally {
        catalogInFlight = null;
    }
}

ipcMain.handle(IpcEvents.FETCH_PLUGIN_CATALOG, (_event, force?: boolean) => fetchPluginCatalog(!!force));
ipcMain.handle(IpcEvents.INSTALL_EXTERNAL_PLUGIN, (_event, url: string, name?: string) => installExternalPlugin(url, name));
ipcMain.handle(IpcEvents.LIST_EXTERNAL_PLUGINS, () => listInstalledExternalPlugins());
ipcMain.handle(IpcEvents.READ_EXTERNAL_PLUGIN, (_event, fileName: string) => readInstalledExternalPlugin(fileName));
ipcMain.handle(IpcEvents.REMOVE_EXTERNAL_PLUGIN, (_event, fileName: string) => removeInstalledExternalPlugin(fileName));
