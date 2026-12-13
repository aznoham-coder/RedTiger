/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Settings } from "@api/Settings";
import type { CspRequestResult } from "@main/csp/manager";
import type { PluginIpcMappings } from "@main/ipcPlugins";
import type { NetFetchRequest, NetFetchResponse } from "@main/net";
import type { UserThemeHeader } from "@main/themes";
import { IpcEvents } from "@shared/IpcEvents";
import type {
    ExternalPluginInstallResult,
    ExternalPluginSource,
    ExternalPluginUpdateInfo,
    ExternalPluginUpdateResult,
    InstalledExternalPluginMeta,
    LivePluginCatalog
} from "@shared/plugins";
import type { GithubThemeDetails, GithubThemeResolution, LiveShopCatalogs } from "@shared/shop";
import type { IpcRes } from "@utils/types";
import { ipcRenderer } from "electron/renderer";

export function invoke<T = any>(event: IpcEvents, ...args: any[]) {
    return ipcRenderer.invoke(event, ...args) as Promise<T>;
}

export function sendSync<T = any>(event: IpcEvents, ...args: any[]) {
    return ipcRenderer.sendSync(event, ...args) as T;
}

const PluginHelpers = {} as Record<string, Record<string, (...args: any[]) => Promise<any>>>;
const pluginIpcMap = sendSync<PluginIpcMappings>(IpcEvents.GET_PLUGIN_IPC_METHOD_MAP);

for (const [plugin, methods] of Object.entries(pluginIpcMap)) {
    const map = PluginHelpers[plugin] = {};
    for (const [methodName, method] of Object.entries(methods)) {
        map[methodName] = (...args: any[]) => invoke(method as IpcEvents, ...args);
    }
}

export default {
    themes: {
        uploadTheme: async (fileName: string, fileData: string): Promise<void> => {
            throw new Error("uploadTheme is WEB only");
        },
        deleteTheme: async (fileName: string): Promise<void> => {
            throw new Error("deleteTheme is WEB only");
        },
        getThemesList: () => invoke<Array<UserThemeHeader>>(IpcEvents.GET_THEMES_LIST),
        getThemeData: (fileName: string) => invoke<string | undefined>(IpcEvents.GET_THEME_DATA, fileName),
        getSystemValues: () => invoke<Record<string, string>>(IpcEvents.GET_THEME_SYSTEM_VALUES),

        openFolder: () => invoke<void>(IpcEvents.OPEN_THEMES_FOLDER),
    },

    updater: {
        getUpdates: () => invoke<IpcRes<Record<"hash" | "author" | "message", string>[]>>(IpcEvents.GET_UPDATES),
        update: () => invoke<IpcRes<boolean>>(IpcEvents.UPDATE),
        rebuild: () => invoke<IpcRes<boolean>>(IpcEvents.BUILD),
        getRepo: () => invoke<IpcRes<string>>(IpcEvents.GET_REPO),
    },

    shop: {
        fetchCatalogs: (force?: boolean) => invoke<LiveShopCatalogs>(IpcEvents.FETCH_SHOP_CATALOGS, force),
        fetchGithubTheme: (repository: string, branch?: string) =>
            invoke<GithubThemeDetails | null>(IpcEvents.FETCH_GITHUB_THEME, repository, branch),
        resolveGithubCss: (repository: string, branch?: string) =>
            invoke<GithubThemeResolution>(IpcEvents.RESOLVE_GITHUB_THEME_CSS, repository, branch)
    },

    pluginShop: {
        fetchCatalog: (force?: boolean) => invoke<LivePluginCatalog>(IpcEvents.FETCH_PLUGIN_CATALOG, force),
        install: (url: string, name?: string) =>
            invoke<ExternalPluginInstallResult>(IpcEvents.INSTALL_EXTERNAL_PLUGIN, url, name),
        listInstalled: () => invoke<InstalledExternalPluginMeta[]>(IpcEvents.LIST_EXTERNAL_PLUGINS),
        readInstalled: (fileName: string) => invoke<ExternalPluginSource | null>(IpcEvents.READ_EXTERNAL_PLUGIN, fileName),
        removeInstalled: (fileName: string) => invoke<boolean>(IpcEvents.REMOVE_EXTERNAL_PLUGIN, fileName),
        checkUpdates: (force?: boolean) => invoke<ExternalPluginUpdateInfo[]>(IpcEvents.CHECK_EXTERNAL_PLUGIN_UPDATES, force),
        update: (fileName: string) => invoke<ExternalPluginUpdateResult>(IpcEvents.UPDATE_EXTERNAL_PLUGIN, fileName),
        folder: () => sendSync<string>(IpcEvents.GET_PLUGIN_FOLDER),
        writeFile: (fileName: string, contents: string) =>
            invoke<string>(IpcEvents.WRITE_PLUGIN_FILE, fileName, contents)
    },

    net: {
        fetch: (request: NetFetchRequest) => invoke<NetFetchResponse>(IpcEvents.NET_FETCH, request)
    },

    safeMode: {
        get: () => sendSync<boolean>(IpcEvents.GET_SAFE_MODE),
        set: (enabled: boolean) => invoke<boolean>(IpcEvents.SET_SAFE_MODE, enabled)
    },

    settings: {
        get: () => sendSync<Settings>(IpcEvents.GET_SETTINGS),
        set: (settings: Settings, pathToNotify?: string) => invoke<void>(IpcEvents.SET_SETTINGS, settings, pathToNotify),

        openFolder: () => invoke<void>(IpcEvents.OPEN_SETTINGS_FOLDER),
    },

    quickCss: {
        get: () => invoke<string>(IpcEvents.GET_QUICK_CSS),
        set: (css: string) => invoke<void>(IpcEvents.SET_QUICK_CSS, css),

        addChangeListener(cb: (newCss: string) => void) {
            ipcRenderer.on(IpcEvents.QUICK_CSS_UPDATE, (_, css) => cb(css));
        },

        addThemeChangeListener(cb: () => void) {
            ipcRenderer.on(IpcEvents.THEME_UPDATE, () => cb());
        },

        openFile: () => invoke<void>(IpcEvents.OPEN_QUICKCSS),
        openEditor: () => invoke<void>(IpcEvents.OPEN_MONACO_EDITOR),
        getEditorTheme: () => sendSync<string>(IpcEvents.GET_MONACO_THEME),
    },

    native: {
        getVersions: () => process.versions as Partial<NodeJS.ProcessVersions>,
        supportsWindowsMaterial: () => sendSync<boolean>(IpcEvents.SUPPORTS_WINDOWS_MATERIAL),
        openExternal: (url: string) => invoke<void>(IpcEvents.OPEN_EXTERNAL, url),
        getRendererCss: () => invoke<string>(IpcEvents.GET_RENDERER_CSS),
        onRendererCssUpdate: (cb: (newCss: string) => void) => {
            if (!IS_DEV) return;

            ipcRenderer.on(IpcEvents.RENDERER_CSS_UPDATE, (_e, newCss: string) => cb(newCss));
        }
    },

    csp: {
        /**
         * Note: Only supports full explicit matches, not wildcards.
         *
         * If `*.example.com` is allowed, `isDomainAllowed("https://sub.example.com")` will return false.
         */
        isDomainAllowed: (url: string, directives: string[]) => invoke<boolean>(IpcEvents.CSP_IS_DOMAIN_ALLOWED, url, directives),
        removeOverride: (url: string) => invoke<boolean>(IpcEvents.CSP_REMOVE_OVERRIDE, url),
        requestAddOverride: (url: string, directives: string[], callerName: string) =>
            invoke<CspRequestResult>(IpcEvents.CSP_REQUEST_ADD_OVERRIDE, url, directives, callerName),
    },

    pluginHelpers: PluginHelpers
};
