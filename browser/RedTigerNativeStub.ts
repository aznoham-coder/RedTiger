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

/// <reference path="../src/modules.d.ts" />
/// <reference path="../src/globals.d.ts" />

// Be very careful with imports in this file to avoid circular dependency issues.
// Only import pure modules that don't import other parts of RedTiger.
import * as DataStore from "@api/DataStore";
import type { Settings } from "@api/Settings";
import { getThemeInfo } from "@main/themes";
import { debounce } from "@shared/debounce";
import { localStorage } from "@utils/localStorage";
import { getStylusWebStoreUrl } from "@utils/web";
import { EXTENSION_BASE_URL, metaReady, RENDERER_CSS_URL } from "@utils/web-metadata";
import monacoHtmlLocal from "file://monacoWin.html?minify";

// listeners for ipc.on
const cssListeners = new Set<(css: string) => void>();
const NOOP = () => { };
const NOOP_ASYNC = async () => { };

const setCssDebounced = debounce((css: string) => RedTigerNative.quickCss.set(css));

const themeStore = DataStore.createStore("RedTigerThemes", "RedTigerThemeData");

let win: Window;

// probably should make this less cursed at some point
window.RedTigerNative = {
    themes: {
        uploadTheme: (fileName: string, fileData: string) => DataStore.set(fileName, fileData, themeStore),
        deleteTheme: (fileName: string) => DataStore.del(fileName, themeStore),
        getThemesList: () => DataStore.entries(themeStore).then(entries =>
            entries.map(([name, css]) => getThemeInfo(css, name.toString()))
        ),
        getThemeData: (fileName: string) => DataStore.get(fileName, themeStore),
        getSystemValues: async () => ({}),

        openFolder: async () => Promise.reject("themes:openFolder is not supported on web"),
    },

    native: {
        getVersions: () => ({}),
        supportsWindowsMaterial: () => false,
        openExternal: async url => void open(url, "_blank"),
        getRendererCss: async () => {
            if (IS_USERSCRIPT)
                // need to wait for next tick for _vcUserScriptRendererCss to be set
                return Promise.resolve().then(() => window._vcUserScriptRendererCss);

            await metaReady;

            return fetch(RENDERER_CSS_URL)
                .then(res => res.text());
        },
        onRendererCssUpdate: NOOP,
    },

    updater: {
        getRepo: async () => ({ ok: true, value: "https://github.com/Vendicated/RedTiger" }),
        getUpdates: async () => ({ ok: true, value: [] }),
        update: async () => ({ ok: true, value: false }),
        rebuild: async () => ({ ok: true, value: true }),
    },

    shop: {
        fetchCatalogs: async () => ({ betterdiscord: null, github: null, fetchedAt: Date.now(), errors: [] }),
        fetchGithubTheme: async () => null,
        resolveGithubCss: async () => ({ branch: "main" })
    },

    pluginShop: {
        fetchCatalog: async () => ({ generatedAt: new Date().toISOString(), source: "web", count: 0, plugins: [] }),
        install: async () => ({ ok: false, error: "Les plugins BetterDiscord ne sont pas disponibles sur le Web." }),
        listInstalled: async () => [],
        readInstalled: async () => null,
        removeInstalled: async () => false,
        checkUpdates: async () => [],
        update: async () => ({ ok: false, error: "Les plugins BetterDiscord ne sont pas disponibles sur le Web." }),
        folder: () => "",
        writeFile: async () => { throw new Error("Les plugins BetterDiscord ne sont pas disponibles sur le Web."); }
    },

    net: {
        fetch: async (request: { url: string; method?: string; headers?: Record<string, string>; body?: string; }) => {
            const response = await fetch(request.url, {
                method: request.method,
                headers: request.headers,
                body: request.body
            });
            const buffer = new Uint8Array(await response.arrayBuffer());
            let binary = "";
            for (let i = 0; i < buffer.length; i++) binary += String.fromCharCode(buffer[i]);
            const headers: Record<string, string> = {};
            response.headers.forEach((value, key) => { headers[key] = value; });
            return {
                ok: response.ok,
                status: response.status,
                statusText: response.statusText,
                url: response.url,
                headers,
                bodyBase64: btoa(binary)
            };
        }
    },

    safeMode: {
        get: () => false,
        set: async () => false
    },

    quickCss: {
        get: () => DataStore.get("RedTigerQuickCss").then(s => s ?? ""),
        set: async (css: string) => {
            await DataStore.set("RedTigerQuickCss", css);
            cssListeners.forEach(l => l(css));
        },
        addChangeListener(cb) {
            cssListeners.add(cb);
        },
        addThemeChangeListener: NOOP,
        openFile: NOOP_ASYNC,
        async openEditor() {
            if (IS_USERSCRIPT) {
                const shouldOpenWebStore = confirm("QuickCSS is not supported on the Userscript. You can instead use the Stylus extension.\n\nDo you want to open the Stylus web store page?");
                if (shouldOpenWebStore) {
                    window.open(getStylusWebStoreUrl(), "_blank");
                }
                return;
            }

            const features = `popup,width=${Math.min(window.innerWidth, 1000)},height=${Math.min(window.innerHeight, 1000)}`;

            win?.close();

            win = open("about:blank", "RedTigerQuickCss", features)!;
            if (!win) {
                alert("Failed to open QuickCSS popup. Make sure to allow popups!");
                return;
            }

            win.baseUrl = EXTENSION_BASE_URL;
            win.setCss = setCssDebounced;
            win.getCurrentCss = () => RedTigerNative.quickCss.get();
            win.getTheme = this.getEditorTheme;

            win.document.write(monacoHtmlLocal);
        },
        getEditorTheme: () => {
            const { getTheme, Theme } = require("@utils/discord");

            return getTheme() === Theme.Light
                ? "vs-light"
                : "vs-dark";
        }
    },

    settings: {
        get: () => {
            try {
                return JSON.parse(localStorage.getItem("RedTigerSettings") || "{}");
            } catch (e) {
                console.error("Failed to parse settings from localStorage: ", e);
                return {};
            }
        },
        set: async (s: Settings) => localStorage.setItem("RedTigerSettings", JSON.stringify(s)),
        openFolder: async () => Promise.reject("settings:openFolder is not supported on web"),
    },

    pluginHelpers: {} as any,
    csp: {} as any,
};
