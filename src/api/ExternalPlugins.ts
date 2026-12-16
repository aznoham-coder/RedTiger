/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addContextMenuPatch, removeContextMenuPatch } from "@api/ContextMenu";
import { showNotice } from "@api/Notices";
import { Settings } from "@api/Settings";
import { managedStyleRootNode } from "@api/Styles";
import type { InstalledExternalPluginMeta } from "@shared/plugins";
import { classNameFactory } from "@utils/css";
import { Logger } from "@utils/Logger";
import { isSafeMode } from "@utils/safeMode";
import { cache, findStore, waitFor } from "@webpack";
import { closeModal, Modal, openModal, React, ReactDOM, showToast } from "@webpack/common";

const logger = new Logger("ExternalPlugins", "#f0b232");

const recentlyReportedPluginErrors = new Map<string, number>();

function reportPluginError(pluginName: string, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`[${pluginName}] ${message}`, error);

    const key = `${pluginName}:${message.slice(0, 80)}`;
    const now = Date.now();
    if (now - (recentlyReportedPluginErrors.get(key) ?? 0) < 10_000) return;

    recentlyReportedPluginErrors.set(key, now);
    try {
        showToast({ text: `Plugin « ${pluginName} » : ${message}`, variant: "critical" });
    } catch { /* ignore */ }
}

interface ExternalPluginInstance {
    fileName: string;
    meta: InstalledExternalPluginMeta;
    instance: any;
    api: any;
    previousBdApi: any;
}

const loaded = new Map<string, ExternalPluginInstance>();
const installedCache = new Map<string, InstalledExternalPluginMeta>();
let genericBdApi: any;

/**
 * BetterDiscord libraries are often named `0BDFDB.plugin.js` while plugins
 * depend on the header name `BDFDB`. Normalise both so dependency checks and
 * `BdApi.Plugins.get()` can find a plugin that is installed but not loaded yet.
 */
function normalizePluginName(name: unknown) {
    return String(name ?? "").trim().toLowerCase()
        .replace(/\.plugin\.js$/i, "")
        .replace(/^0+/, "");
}

function findInstalled(name: string) {
    const target = normalizePluginName(name);
    if (!target) return undefined;
    for (const entry of installedCache.values()) {
        if (normalizePluginName(entry.fileName) === target || normalizePluginName(entry.name) === target)
            return entry;
    }
    return undefined;
}

async function refreshInstalledCache() {
    if (typeof RedTigerNative === "undefined" || !RedTigerNative.pluginShop) return;
    try {
        const installed = await RedTigerNative.pluginShop.listInstalled();
        installedCache.clear();
        for (const plugin of installed) installedCache.set(plugin.fileName, plugin);
    } catch (error) {
        logger.error("Failed to refresh installed plugins cache", error);
    }
}

function clean(value: unknown, max = 120) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function readExport(module: any) {
    if (module == null) return null;
    if (module.default != null) return module.default;
    return module;
}

/* ---------------- BetterDiscord network / Node compatibility -------------- */

let pluginFolderCache: string | null = null;

function getPluginFolder() {
    if (pluginFolderCache == null) {
        try {
            pluginFolderCache = typeof RedTigerNative !== "undefined" && RedTigerNative.pluginShop
                ? RedTigerNative.pluginShop.folder()
                : "";
        } catch {
            pluginFolderCache = "";
        }
    }
    return pluginFolderCache;
}

function headersToRecord(headers: any): Record<string, string> {
    const result: Record<string, string> = {};
    if (!headers) return result;

    if (typeof Headers !== "undefined" && headers instanceof Headers) {
        headers.forEach((value, key) => { result[key] = value; });
    } else if (Array.isArray(headers)) {
        for (const entry of headers) {
            if (Array.isArray(entry) && entry.length >= 2) result[String(entry[0])] = String(entry[1]);
        }
    } else if (typeof headers === "object") {
        for (const [key, value] of Object.entries(headers)) result[key] = String(value);
    }

    return result;
}

function base64ToBytes(base64: string) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

/**
 * BetterDiscord's BdApi.Net.fetch goes through Electron's network stack, which
 * bypasses CORS. Discord's renderer fetch does not, so cross-origin downloads
 * (for example the BDFDB library) fail with a network error. Route them through
 * the main process instead and rebuild a regular Response object.
 */
async function pluginNetFetch(input: any, init?: any): Promise<Response> {
    const requestUrl = typeof input === "string" ? input : input?.url;
    const url = String(requestUrl ?? "");
    const method = String(
        init?.method ?? (input && typeof input === "object" ? input.method : "") ?? "GET"
    ).toUpperCase();
    const rawBody = init?.body;
    const body = typeof rawBody === "string" ? rawBody : undefined;

    if (/^https?:/i.test(url) && typeof RedTigerNative !== "undefined" && RedTigerNative.net) {
        try {
            const data = await RedTigerNative.net.fetch({
                url,
                method,
                headers: headersToRecord(init?.headers ?? (input && typeof input === "object" ? input.headers : undefined)),
                body
            });

            const bytes = data.bodyBase64 ? base64ToBytes(data.bodyBase64) : null;
            const bodyless = data.status === 204 || data.status === 205 || data.status === 304;
            return new Response(bodyless ? null : (bytes as any), {
                status: data.status,
                statusText: data.statusText,
                headers: data.headers
            });
        } catch (error) {
            if (IS_DEV) console.warn("[ExternalPlugins] native fetch failed, using renderer fetch", error);
        }
    }

    return (globalThis as any).fetch(input, init);
}

/**
 * BetterDiscord plugins run with Node access. Several of them (BDFDB and every
 * plugin depending on it) install a companion library with
 * `require("fs").writeFile(require("path").join(BdApi.Plugins.folder, ...))`.
 * Provide just enough of fs/path to make that work, scoped to the plugins folder.
 */
function makePluginRequire(pluginName: string) {
    const pathShim = {
        sep: "\\",
        delimiter: ";",
        join: (...parts: string[]) =>
            parts.filter(part => part != null && part !== "").join("\\").replace(/\\{2,}/g, "\\"),
        resolve: (...parts: string[]) => pathShim.join(...parts),
        normalize: (value: string) => String(value).replace(/[\\/]+/g, "\\"),
        basename: (value: string) => String(value).split(/[\\/]/).pop() ?? "",
        dirname: (value: string) => String(value).replace(/[\\/][^\\/]*$/, "") || ".",
        extname: (value: string) => {
            const base = String(value).split(/[\\/]/).pop() ?? "";
            const dot = base.lastIndexOf(".");
            return dot > 0 ? base.slice(dot) : "";
        }
    };

    async function writePluginFile(filePath: string, data: any) {
        if (typeof RedTigerNative === "undefined" || !RedTigerNative.pluginShop)
            throw new Error("RedTiger native bridge unavailable");

        const written = await RedTigerNative.pluginShop.writeFile(
            String(filePath),
            typeof data === "string" ? data : String(data)
        );

        // A plugin just installed a companion library (usually BDFDB): load it
        // so it can take over and reload the plugins waiting in its queue.
        if (written && written.toLowerCase().endsWith(".plugin.js")) {
            setTimeout(() => {
                void refreshInstalledCache().then(() => reloadExternalPlugin(written)).catch(() => { });
            }, 700);
        }

        return written;
    }

    const fsShim = {
        writeFile(filePath: string, data: any, callback?: (error: Error | null) => void) {
            writePluginFile(filePath, data).then(
                () => callback?.(null),
                error => {
                    const err = error instanceof Error ? error : new Error(String(error));
                    if (callback) callback(err);
                    else reportPluginError(pluginName, err);
                }
            );
        },
        writeFileSync(filePath: string, data: any) {
            writePluginFile(filePath, data).catch(error => reportPluginError(pluginName, error));
        },
        mkdirSync() { /* folders are managed natively */ },
        existsSync: () => false,
        promises: {
            writeFile: (filePath: string, data: any) => writePluginFile(filePath, data)
        }
    };

    const electronShim = {
        shell: {
            openExternal: (url: string) => { window.open(url, "_blank"); }
        }
    };

    return function pluginRequire(name: string): any {
        switch (String(name)) {
            case "fs":
            case "node:fs":
                return fsShim;
            case "path":
            case "node:path":
                return pathShim;
            case "electron":
            case "node:electron":
                return electronShim;
            default: {
                const nativeRequire = (globalThis as any).require;
                return typeof nativeRequire === "function" ? nativeRequire(name) : undefined;
            }
        }
    };
}

function parseHeader(source: string, fileName: string) {
    const read = (tag: string) => {
        const match = source.match(new RegExp(`@${tag}\\s+([^\\r\\n]+)`, "i"));
        return match?.[1]?.trim() ?? "";
    };

    return {
        name: clean(read("name") || fileName.replace(/\.plugin\.js$/i, ""), 80),
        version: clean(read("version"), 24),
        author: clean(read("author"), 120),
        description: clean(read("description"), 240)
    };
}

/**
 * BetterDiscord compatible tree walker. `searchFilter` may be a function or a
 * property name, exactly like the original `BdApi.Utils.findInTree`.
 */
function findInTree(tree: any, searchFilter: ((node: any) => boolean) | string, options: { walkable?: string[]; ignore?: string[]; maxDepth?: number; } = {}, depth = 0): any {
    if (tree == null || depth > (options.maxDepth ?? 100)) return undefined;

    const predicate = typeof searchFilter === "function"
        ? searchFilter
        : typeof searchFilter === "string"
            ? (node: any) => node?.[searchFilter] != null
            : () => false;

    if (predicate(tree)) return tree;

    const ignore = new Set(options.ignore ?? ["_state", "__proto__", "constructor", "prototype"]);
    const keys = options.walkable ?? Object.keys(tree);
    for (const key of keys) {
        if (ignore.has(key)) continue;

        let value: any;
        try { value = tree[key]; } catch { continue; }
        if (value == null || typeof value !== "object") continue;

        const result = findInTree(value, predicate, options, depth + 1);
        if (result !== undefined) return result;
    }

    return undefined;
}

/* -------------------------------------------------------------------------- */
/*                          BetterDiscord Webpack filters                     */
/* -------------------------------------------------------------------------- */

type WebpackFilter = (module: any) => boolean;

function stringifySource(module: any) {
    if (typeof module === "function") return Function.prototype.toString.call(module);
    if (typeof module?.render === "function") return Function.prototype.toString.call(module.render);
    return "";
}

function matchesSource(module: any, patterns: Array<string | RegExp>) {
    const source = stringifySource(module);
    if (!source) return false;

    return patterns.every(pattern => {
        if (typeof pattern === "string") return source.includes(pattern);
        pattern.lastIndex = 0;
        return pattern.test(source);
    });
}

const bdFilters: Record<string, (...args: any[]) => WebpackFilter> = {
    byProps: (...props: string[]) => (module: any) =>
        props.every(prop => module?.[prop] !== undefined),

    byKeys: (...keys: string[]) => (module: any) =>
        module != null && keys.every(key => key in Object(module)),

    byDisplayName: (name: string | RegExp) => (module: any) => {
        const candidates = [
            module?.displayName,
            module?.type?.displayName,
            module?.type?.name,
            module?.render?.displayName,
            module?.render?.name
        ];

        if (typeof name === "string") return candidates.includes(name);
        return candidates.some(candidate => typeof candidate === "string" && (name.lastIndex = 0, name.test(candidate)));
    },

    byStrings: (...strings: Array<string | RegExp>) => (module: any) =>
        matchesSource(module, strings),

    bySource: (...strings: Array<string | RegExp>) => (module: any) =>
        matchesSource(module, strings),

    byRegex: (regex: RegExp) => (module: any) => {
        if (typeof module !== "function") return false;
        regex.lastIndex = 0;
        return regex.test(Function.prototype.toString.call(module));
    },

    byPrototypeKeys: (...keys: string[]) => (module: any) =>
        module?.prototype != null && keys.every(key => key in module.prototype),

    byPrototypeFields: (...keys: string[]) => (module: any) =>
        module?.prototype != null && keys.every(key => key in module.prototype),

    byComponentType: (type: any) => (module: any) => module?.type === type,

    byStoreName: (name: string) => (module: any) =>
        module?.getName?.() === name
        || module?.constructor?.displayName === name
        || module?.constructor?.name === name
};

function toFilter(filter: any): WebpackFilter | null {
    if (typeof filter === "function") return filter;

    if (Array.isArray(filter))
        return bdFilters.byProps(...filter);

    if (filter && typeof filter === "object") {
        const entries = Object.entries(filter);
        return (module: any) => entries.every(([key, value]) => module?.[key] === value);
    }

    return null;
}

interface ModuleMatch {
    value: any;
    exports: any;
    prop: string | null;
    id: string;
}

/**
 * BetterDiscord search semantics:
 *  - the filter is run on the default export by default (`searchDefault`);
 *  - `defaultExport: false` returns all exports instead of only the default;
 *  - `searchExports: true` also runs the filter on every export of a module.
 */
function matchModule(exports: any, filter: WebpackFilter, options: any = {}): Omit<ModuleMatch, "id"> | undefined {
    if (exports == null) return undefined;

    try {
        // BetterDiscord searches the default export first, then the module
        // namespace, then every named export when `searchExports` is set.
        if (options.searchDefault !== false && exports.default != null && filter(exports.default)) {
            return {
                value: options.defaultExport === false ? exports : exports.default,
                exports,
                prop: "default"
            };
        }

        if (filter(exports)) return { value: exports, exports, prop: null };

        if (options.searchExports && typeof exports === "object") {
            for (const prop of Object.keys(exports)) {
                if (prop === "default") continue;

                let value: any;
                try { value = exports[prop]; } catch { continue; }
                if (value == null) continue;

                if (filter(value)) {
                    return {
                        value: options.defaultExport === false ? exports : value,
                        exports,
                        prop
                    };
                }
            }
        }
    } catch { /* malformed module, ignore */ }

    return undefined;
}

function collectModuleMatches(filter: WebpackFilter, options: any = {}): ModuleMatch[] {
    const results: ModuleMatch[] = [];
    const moduleCache = cache as any;
    if (!moduleCache) return results;

    for (const key in moduleCache) {
        const module = moduleCache[key];
        if (!module || module.exports == null) continue;

        const match = matchModule(module.exports, filter, options);
        if (match) results.push({ ...match, id: String(key) });
    }

    return results;
}

/* -------------------------------------------------------------------------- */
/*                                   Patcher                                  */
/* -------------------------------------------------------------------------- */

interface PatchEntry {
    caller: string;
    target: any;
    method: string;
    kind: "before" | "after" | "instead";
    original: any;
    replacement: any;
    descriptor?: PropertyDescriptor;
}

function makePatcher(defaultCaller: string) {
    const patches: PatchEntry[] = [];

    function normalize(args: any[]) {
        if (typeof args[0] === "string") {
            return {
                caller: args[0],
                target: args[1],
                method: args[2],
                callback: args[3]
            };
        }

        return {
            caller: defaultCaller,
            target: args[0],
            method: args[1],
            callback: args[2]
        };
    }

    function patch(kind: PatchEntry["kind"], args: any[]) {
        const { caller, target, method, callback } = normalize(args);
        if (target == null || typeof method !== "string" || typeof callback !== "function") return false;

        const descriptor = Object.getOwnPropertyDescriptor(target, method);

        // Patching a getter/setter property (used by a few BD plugins).
        if (descriptor && (descriptor.get || descriptor.set) && typeof descriptor.get === "function") {
            if (!descriptor.configurable) return false;

            const originalGetter = descriptor.get;
            const getter = function (this: any) {
                if (kind === "before") {
                    try { callback.call(this, this, []); } catch (error) { reportPluginError(caller, error); }
                    return originalGetter.call(this);
                }

                if (kind === "after") {
                    const value = originalGetter.call(this);
                    try {
                        const patched = callback.call(this, this, [], value);
                        return patched === undefined ? value : patched;
                    } catch (error) {
                        reportPluginError(caller, error);
                        return value;
                    }
                }

                try {
                    return callback.call(this, this, [], originalGetter.bind(this));
                } catch (error) {
                    reportPluginError(caller, error);
                    return originalGetter.call(this);
                }
            };

            try {
                Object.defineProperty(target, method, { ...descriptor, get: getter });
            } catch {
                return false;
            }

            patches.push({ caller, target, method, kind, original: originalGetter, replacement: getter, descriptor });
            return true;
        }

        const original = descriptor?.value ?? target[method];
        if (typeof original !== "function") return false;

        let replacement: (...args: any[]) => any;

        if (kind === "before") {
            replacement = function (this: any, ...args: any[]) {
                try { callback.call(this, this, args); } catch (error) { reportPluginError(caller, error); }
                return original.apply(this, args);
            };
        } else if (kind === "after") {
            replacement = function (this: any, ...args: any[]) {
                const result = original.apply(this, args);
                try {
                    const patched = callback.call(this, this, args, result);
                    return patched === undefined ? result : patched;
                } catch (error) {
                    reportPluginError(caller, error);
                    return result;
                }
            };
        } else {
            replacement = function (this: any, ...args: any[]) {
                try {
                    return callback.call(this, this, args, original.bind(this));
                } catch (error) {
                    reportPluginError(caller, error);
                    // A failing "instead" hook must not take the whole Discord UI down.
                    return original.apply(this, args);
                }
            };
        }

        try {
            target[method] = replacement;
            if (target[method] !== replacement) {
                Object.defineProperty(target, method, {
                    ...(descriptor ?? { configurable: true, enumerable: false }),
                    value: replacement
                });
            }
        } catch {
            return false;
        }

        patches.push({ caller, target, method, kind, original, replacement, descriptor });
        return true;
    }

    function restore(entry: PatchEntry) {
        try {
            if (entry.descriptor) {
                Object.defineProperty(entry.target, entry.method, entry.descriptor);
            } else if (entry.target[entry.method] === entry.replacement) {
                delete entry.target[entry.method];
            }
        } catch { /* ignore */ }
    }

    return {
        before: (...args: any[]) => patch("before", args),
        after: (...args: any[]) => patch("after", args),
        instead: (...args: any[]) => patch("instead", args),
        patch: (target: any, method: string, callback: (...args: any[]) => any) => patch("instead", [target, method, callback]),
        unpatchAll: (caller?: string) => {
            const remaining: PatchEntry[] = [];
            for (let i = patches.length - 1; i >= 0; i--) {
                const entry = patches[i];
                if (caller && entry.caller !== caller) {
                    remaining.unshift(entry);
                    continue;
                }
                restore(entry);
            }
            patches.length = 0;
            patches.push(...remaining);
        },
        getPatchesByCaller: (caller: string) => patches.filter(entry => entry.caller === caller)
    };
}

/* -------------------------------------------------------------------------- */
/*                                   BdApi                                    */
/* -------------------------------------------------------------------------- */

function ensureGenericBdApi() {
    if (!genericBdApi) {
        genericBdApi = makeBdApi("__redtiger__", {
            fileName: "__redtiger__.plugin.js",
            name: "RedTiger",
            version: "0.0.0",
            description: "",
            author: "RedTiger",
            size: 0,
            modifiedAt: Date.now(),
            sourceUrl: "",
            thumbnail: ""
        }, "RedTiger");
    }
    return genericBdApi;
}

function setGlobalBdApi(api: any) {
    const globals = globalThis as any;
    try { globals.BdApi = api; } catch { /* ignore */ }
}

function refreshGlobalBdApi() {
    setGlobalBdApi(ensureGenericBdApi());
}

function makeBdApi(fileName: string, meta: InstalledExternalPluginMeta, pluginName: string) {
    const styleIds = new Set<string>();
    const patcher = makePatcher(pluginName);
    const domId = (id: string) => `${pluginName.replace(/\W+/g, "-")}-${id}`;

    const getModule = (filter: any, options: any = {}) => {
        const fn = toFilter(filter);
        if (!fn) return undefined;
        const [match] = collectModuleMatches(fn, options);
        return match?.value;
    };

    const getModules = (filter: any, options: any = {}) => {
        const fn = toFilter(filter);
        if (!fn) return [];
        return collectModuleMatches(fn, { searchExports: true, ...options }).map(match => match.value);
    };

    const getWithKey = (filter: any, options: any = {}) => {
        const fn = toFilter(filter);
        if (!fn) return [undefined, undefined];

        const [match] = collectModuleMatches(fn, options);
        if (!match) return [undefined, undefined];

        return [match.exports, match.prop ?? match.id];
    };

    function waitForModule(filter: any, callbackOrOptions?: any, maybeOptions?: any): Promise<any> {
        const callback = typeof callbackOrOptions === "function" ? callbackOrOptions : undefined;
        const options = callbackOrOptions && typeof callbackOrOptions === "object"
            ? callbackOrOptions
            : (maybeOptions ?? {});

        const fn = toFilter(filter);
        if (!fn) return Promise.resolve(undefined);

        const existing = getModule(filter, options);
        if (existing != null) {
            callback?.(existing);
            return Promise.resolve(existing);
        }

        return new Promise(resolve => {
            let settled = false;
            const finish = (value: any) => {
                if (settled) return;
                settled = true;
                callback?.(value);
                resolve(value);
            };

            try {
                waitFor(module => {
                    const match = matchModule(module, fn, options);
                    if (!match) return false;
                    finish(match.value);
                    return true;
                }, () => { }, { isIndirect: true });
            } catch {
                finish(undefined);
            }
        });
    }

    const webpack = {
        getModule,
        getModules,
        getByKeys: (...keys: string[]) => getModule(bdFilters.byKeys(...keys), { searchExports: true }),
        getByProps: (...props: string[]) => getModule(bdFilters.byProps(...props), { searchExports: true }),
        getByStrings: (...strings: Array<string | RegExp>) => getModule(bdFilters.byStrings(...strings), { searchExports: true }),
        getBySource: (...strings: Array<string | RegExp>) => getModule(bdFilters.byStrings(...strings), { searchExports: true }),
        getByPrototypeKeys: (...keys: string[]) => getModule(bdFilters.byPrototypeKeys(...keys), { searchExports: true }),
        getByPrototypeFields: (...keys: string[]) => getModule(bdFilters.byPrototypeKeys(...keys), { searchExports: true }),
        getByDisplayName: (name: string | RegExp) => getModule(bdFilters.byDisplayName(name), { searchExports: true }),
        getModuleByDisplayName: (name: string | RegExp) => getModule(bdFilters.byDisplayName(name), { searchExports: true }),
        getModuleByPrototypes: (...keys: string[]) => getModule(bdFilters.byPrototypeKeys(...keys), { searchExports: true }),
        getAllByKeys: (...keys: string[]) => getModules(bdFilters.byKeys(...keys)),
        getAllByProps: (...props: string[]) => getModules(bdFilters.byProps(...props)),
        getAllByStrings: (...strings: Array<string | RegExp>) => getModules(bdFilters.byStrings(...strings)),
        getAllBySource: (...strings: Array<string | RegExp>) => getModules(bdFilters.byStrings(...strings)),
        getWithKey,
        getBulk: (...queries: any[]) => queries.map(query => {
            if (Array.isArray(query)) return getModule(query[0], query[1]);
            if (query && typeof query === "object" && "filter" in query) return getModule(query.filter, query.options);
            return undefined;
        }),
        getStore(name: string) {
            try { return findStore(name) ?? undefined; } catch { return undefined; }
        },
        waitForModule,
        Filters: bdFilters
    };

    const modalKeys = new Map<string, any>();
    let modalCounter = 0;

    function renderContent(content: any) {
        if (content == null) return null;
        if (typeof content === "function") return content();
        if (typeof content === "string" || typeof content === "number") return React.createElement("p", null, String(content));
        if (typeof Node !== "undefined" && content instanceof Node) {
            return React.createElement("div", { dangerouslySetInnerHTML: { __html: (content as HTMLElement).outerHTML ?? content.textContent ?? "" } });
        }
        return content;
    }

    function reactNodeText(node: any, depth = 0): string {
        if (node == null || depth > 8) return "";
        if (typeof node === "string" || typeof node === "number") return String(node);
        if (Array.isArray(node)) return node.map(child => reactNodeText(child, depth + 1)).join("");

        if (typeof node === "object") {
            if (typeof node.textContent === "string") return node.textContent;
            if (node.content != null) return reactNodeText(node.content, depth + 1);
            if (node.message != null) return reactNodeText(node.message, depth + 1);
            if (node.text != null) return reactNodeText(node.text, depth + 1);
            if (node.props?.children != null) return reactNodeText(node.props.children, depth + 1);
        }

        return "";
    }

    function openPluginModal(title: any, content: any, options: any = {}) {
        const id = `bdapi-modal-${pluginName.replace(/\W+/g, "-")}-${++modalCounter}`;
        const actions = Array.isArray(options?.actions) && options.actions.length > 0
            ? options.actions.map((action: any) => ({
                text: String(action?.label ?? action?.text ?? "OK"),
                variant: action?.variant ?? "primary",
                onClick: () => {
                    try { action?.onClick?.(); } catch (error) { reportPluginError(pluginName, error); }
                }
            }))
            : undefined;

        try {
            const handle = openModal((props: any) => React.createElement(
                Modal,
                { ...props, title: String(title ?? ""), actions },
                renderContent(content)
            ));
            modalKeys.set(id, handle ?? id);
        } catch (error) {
            reportPluginError(pluginName, error);
            const text = typeof content === "string" ? content : "";
            showNotice([title, text].filter(Boolean).join(" — ") || "Plugin", "OK", () => void 0);
        }

        return id;
    }

    function closePluginModal(id: string) {
        const handle = modalKeys.get(id) ?? id;
        modalKeys.delete(id);
        try { closeModal(handle); } catch (error) { reportPluginError(pluginName, error); }
    }

    function showToastCompat(content: any, options: any = {}) {
        const type = options?.type ?? content?.type;
        const text = reactNodeText(content);
        const variant = type === "success"
            ? "success"
            : type === "error" || type === "danger"
                ? "critical"
                : "default";

        showToast({ text: text || String(content ?? ""), variant });
    }

    const ui = {
        showToast: showToastCompat,
        showNotice(content: any, options: any = {}) {
            const button = options.buttons?.[0];
            showNotice(reactNodeText(content) || "Plugin", button?.label ?? "OK", () => {
                try { (button?.onClick ?? button?.callback)?.(); } catch (error) { logger.error("Plugin notice callback failed", error); }
            });
        },
        showConfirmationModal(title: string, content: any, options: any = {}) {
            return openPluginModal(title, content, {
                actions: [
                    {
                        label: options.cancelText ?? "Annuler",
                        variant: "secondary",
                        onClick: () => { try { options.onCancel?.(); } catch (error) { reportPluginError(pluginName, error); } }
                    },
                    {
                        label: options.confirmText ?? "Confirmer",
                        variant: options.danger ? "critical" : "primary",
                        onClick: () => { try { options.onConfirm?.(); } catch (error) { reportPluginError(pluginName, error); } }
                    }
                ]
            });
        },
        alert(titleOrContent: any, maybeContent?: any) {
            const hasTitle = maybeContent !== undefined;
            return openPluginModal(hasTitle ? titleOrContent : "", hasTitle ? maybeContent : titleOrContent, {
                actions: [{ label: "OK", variant: "primary" }]
            });
        },
        showModal: openPluginModal,
        closeModal: closePluginModal,
        showInviteModal() { /* not supported */ },
        createTooltip(node: HTMLElement, text: string, _options: any = {}) {
            const labelElement = document.createElement("div");
            labelElement.textContent = text;
            labelElement.style.cssText = [
                "position:fixed",
                "z-index:10000",
                "pointer-events:none",
                "display:none",
                "padding:4px 8px",
                "border-radius:4px",
                "background:var(--background-floating,#111214)",
                "color:var(--white-500,#fff)",
                "font-size:12px",
                "box-shadow:var(--elevation-high)"
            ].join(";");

            const move = (event: MouseEvent) => {
                labelElement.style.left = `${event.clientX + 12}px`;
                labelElement.style.top = `${event.clientY + 12}px`;
            };
            const show = () => {
                if (!labelElement.isConnected) document.body.append(labelElement);
                labelElement.style.display = "block";
            };
            const hide = () => { labelElement.style.display = "none"; };
            const destroy = () => {
                node.removeEventListener("mouseenter", show);
                node.removeEventListener("mouseleave", hide);
                node.removeEventListener("mousemove", move);
                labelElement.remove();
            };

            node.addEventListener("mouseenter", show);
            node.addEventListener("mouseleave", hide);
            node.addEventListener("mousemove", move);

            return { labelElement, show, hide, destroy };
        }
    };

    const dom = {
        addStyle(idOrCss: any, maybeCss?: string) {
            let id: string;
            let css: string;

            if (typeof idOrCss === "object" && idOrCss != null) {
                id = String(idOrCss.id ?? pluginName);
                css = String(idOrCss.css ?? "");
            } else if (typeof maybeCss === "string") {
                id = String(idOrCss);
                css = maybeCss;
            } else {
                id = pluginName;
                css = String(idOrCss ?? "");
            }

            const key = domId(id);
            dom.removeStyle(id);

            const style = document.createElement("style");
            style.id = key;
            style.dataset.redtigerName = `external:${pluginName}`;
            style.textContent = css;
            managedStyleRootNode.append(style);
            styleIds.add(id);
        },
        removeStyle(idOrArgs: any) {
            const id = typeof idOrArgs === "object" && idOrArgs != null ? String(idOrArgs.id ?? pluginName) : String(idOrArgs);
            const style = document.getElementById(domId(id));
            if (style) style.remove();
            styleIds.delete(id);
        },
        createElement: (tag: any, props: any, ...children: any[]) => React.createElement(tag, props, ...children),
        parseHTML(html: string) {
            const template = document.createElement("template");
            template.innerHTML = String(html).trim();
            return template.content.firstElementChild;
        },
        onRemoved(node: Node, callback: () => void) {
            const observer = new MutationObserver(() => {
                if (!node.isConnected) {
                    observer.disconnect();
                    callback();
                }
            });
            observer.observe(document.body, { childList: true, subtree: true });
            return observer;
        }
    };

    /* ------------------------------ Data (sync) ------------------------------ */

    const dataKey = (scope: string, key: string) => `redtiger.bdapi.data.${encodeURIComponent(scope)}.${encodeURIComponent(key)}`;

    function readDataRaw(scope: string, key: string): string | null {
        try { return window.localStorage.getItem(dataKey(scope, key)); } catch { return null; }
    }

    function writeDataRaw(scope: string, key: string, value: string) {
        try { window.localStorage.setItem(dataKey(scope, key), value); } catch { /* ignore quota errors */ }
    }

    function deleteDataRaw(scope: string, key: string) {
        try { window.localStorage.removeItem(dataKey(scope, key)); } catch { /* ignore */ }
    }

    function parseData(raw: string | null) {
        if (raw == null) return undefined;
        try { return JSON.parse(raw); } catch { return raw; }
    }

    // BetterDiscord exposes a *synchronous* Data API. The old async DataStore
    // implementation broke every plugin doing `const value = Data.load(...)`.
    const data = {
        save(...args: any[]) {
            const [first, second, third] = args;
            if (args.length >= 3) {
                writeDataRaw(String(first), String(second), JSON.stringify(third));
            } else {
                writeDataRaw(pluginName, String(first), JSON.stringify(second));
            }
        },
        load(...args: any[]) {
            const [first, second] = args;

            if (args.length >= 2 && typeof second === "string") {
                // Unbound signature: load(pluginName, key)
                const scoped = readDataRaw(String(first), second);
                if (scoped != null) return parseData(scoped);

                if (first === pluginName || first === meta.name) return undefined;

                // Bound signature with a string fallback: load(key, fallback)
                const own = readDataRaw(pluginName, String(first));
                if (own != null) return parseData(own);
                return second;
            }

            const raw = readDataRaw(pluginName, String(first));
            return raw == null ? second : parseData(raw);
        },
        delete(...args: any[]) {
            const [first, second] = args;
            if (typeof second === "string") deleteDataRaw(String(first), second);
            else deleteDataRaw(pluginName, String(first));
        }
    };

    const net = {
        fetch: (input: any, init?: any) => pluginNetFetch(input, init)
    };

    function bdDebounce(fn: (...args: any[]) => any, delay = 300) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const wrapped: any = (...args: any[]) => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => fn(...args), delay);
        };
        wrapped.cancel = () => {
            if (timer) clearTimeout(timer);
            timer = undefined;
        };
        return wrapped;
    }

    function bdThrottle(fn: (...args: any[]) => any, delay = 300) {
        let last = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const wrapped: any = (...args: any[]) => {
            const now = Date.now();
            const remaining = delay - (now - last);
            if (remaining <= 0) {
                if (timer) { clearTimeout(timer); timer = undefined; }
                last = now;
                return fn(...args);
            }
            if (!timer) {
                timer = setTimeout(() => {
                    timer = undefined;
                    last = Date.now();
                    fn(...args);
                }, remaining);
            }
        };
        wrapped.cancel = () => {
            if (timer) clearTimeout(timer);
            timer = undefined;
        };
        return wrapped;
    }

    const utils = {
        findInTree,
        findInReactTree: findInTree,
        getNestedProp: (obj: any, path: string | string[]) => {
            const parts = Array.isArray(path) ? path : String(path).split(".");
            return parts.reduce((value, key) => value?.[key], obj);
        },
        getNestedValue: (obj: any, path: string | string[]) => {
            const parts = Array.isArray(path) ? path : String(path).split(".");
            return parts.reduce((value, key) => value?.[key], obj);
        },
        extend(target: any, ...sources: any[]) {
            return Object.assign(target, ...sources);
        },
        debounce: bdDebounce,
        throttle: bdThrottle,
        sleep: (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
        classNameFactory,
        copyToClipboard(text: string) {
            void navigator.clipboard?.writeText(text);
        },
        escapeHTML(text: string) {
            const div = document.createElement("div");
            div.textContent = text;
            return div.innerHTML;
        },
        semverCompare(a: string, b: string) {
            const normalize = (value: string) => String(value).trim().replace(/^v/i, "").split(/[+-]/)[0].split(".").map(part => Number.parseInt(part, 10) || 0);
            const left = normalize(a);
            const right = normalize(b);
            const length = Math.max(left.length, right.length);
            for (let i = 0; i < length; i++) {
                const diff = (left[i] ?? 0) - (right[i] ?? 0);
                if (diff !== 0) return diff > 0 ? 1 : -1;
            }
            return 0;
        }
    };

    /* ------------------------------- Components ------------------------------ */

    function BdFlex(props: any) {
        const { children, direction, justify, align, wrap, gap, className, style, ...rest } = props;
        return React.createElement("div", {
            ...rest,
            className,
            style: {
                display: "flex",
                flexDirection: direction === "vertical" ? "column" : direction === "horizontal" ? "row" : direction,
                justifyContent: justify,
                alignItems: align,
                flexWrap: wrap,
                gap,
                ...style
            }
        }, children);
    }

    (BdFlex as any).Child = (props: any) => React.createElement(BdFlex, { grow: 1, ...props });

    function BdText(props: any) {
        const { children, size, color, weight, className, style, ...rest } = props;
        return React.createElement("span", {
            ...rest,
            className,
            style: {
                fontSize: size,
                color,
                fontWeight: weight,
                ...style
            }
        }, children);
    }

    function BdButton(props: any) {
        const { children, onClick, disabled, color, look, size, fullWidth, className, style, ...rest } = props;
        const background = color === "red"
            ? "var(--red-430, #ed4245)"
            : color === "green"
                ? "var(--green-360, #23a55a)"
                : color === "transparent" || look === "link"
                    ? "transparent"
                    : "var(--brand-experiment, #5865f2)";

        return React.createElement("button", {
            ...rest,
            type: "button",
            onClick,
            disabled,
            className,
            style: {
                padding: size === "small" ? "4px 10px" : size === "large" ? "10px 20px" : "8px 16px",
                width: fullWidth ? "100%" : undefined,
                border: look === "outlined" ? "1px solid currentColor" : "none",
                borderRadius: 3,
                background,
                color: color === "transparent" || look === "link" ? "var(--text-link, #00a8fc)" : "var(--white-500, #fff)",
                cursor: disabled ? "not-allowed" : "pointer",
                opacity: disabled ? 0.5 : 1,
                ...style
            }
        }, children);
    }

    const Components = {
        Button: BdButton,
        Flex: BdFlex,
        Text: BdText,
        Tooltip: (props: any) => {
            const { children, text, ...rest } = props;
            return React.createElement("div", { ...rest, title: typeof text === "string" ? text : undefined }, children);
        },
        FormSwitch: (props: any) => {
            const { value, onChange, disabled, className, style } = props;
            return React.createElement("input", {
                type: "checkbox",
                checked: !!value,
                disabled,
                className,
                style: { cursor: disabled ? "not-allowed" : "pointer", ...style },
                onChange: (event: any) => onChange?.(event.currentTarget.checked)
            });
        }
    };

    /* ------------------------------- ReactUtils ------------------------------ */

    function getInternalInstance(node: any) {
        if (!node) return null;
        const key = Object.keys(node).find(key => key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$"));
        return key ? node[key] : null;
    }

    function getOwnerInstance(node: any, options: any = {}) {
        let fiber = getInternalInstance(node);
        while (fiber) {
            const type = fiber.type;
            const name = type?.displayName ?? type?.name ?? type?.render?.displayName ?? type?.render?.name;

            if (options.include && name && !options.include.includes(name)) {
                fiber = fiber.return;
                continue;
            }
            if (options.exclude && name && options.exclude.includes(name)) {
                fiber = fiber.return;
                continue;
            }

            const candidate = fiber.stateNode;
            if (candidate && typeof candidate === "object" && candidate.props !== undefined && typeof candidate.setState === "function") {
                if (!options.filter || options.filter(candidate)) return candidate;
            }

            fiber = fiber.return;
        }
        return undefined;
    }

    const ReactUtils = {
        findInTree,
        findInReactTree: findInTree,
        getInternalInstance,
        getOwnerInstance
    };

    /* --------------------------------- Plugins ------------------------------- */

    function findExternal(name: string) {
        for (const entry of loaded.values()) {
            if (entry.fileName === name || entry.meta.name === name || entry.meta.name.toLowerCase() === name.toLowerCase())
                return entry;
        }
        return undefined;
    }

    const Plugins = {
        folder: getPluginFolder(),
        isEnabled(name: string) {
            if (Settings.plugins?.[name]) return !!Settings.plugins[name].enabled;

            const entry = findExternal(name) ?? findInstalled(name);
            if (entry) return isExternalPluginEnabled(entry.fileName);

            // Settings are keyed by file name, so also match e.g. "BDFDB"
            // against the stored "0BDFDB.plugin.js" entry.
            const target = normalizePluginName(name);
            for (const [fileName, enabled] of Object.entries(Settings.externalPlugins ?? {})) {
                if (normalizePluginName(fileName) === target) return enabled !== false;
            }

            return Settings.externalPlugins?.[name] === true;
        },
        getAll() {
            const base = (window as any).RedTiger?.Plugins?.plugins ?? {};
            const external: Record<string, any> = {};
            for (const entry of loaded.values()) external[entry.meta.name] = entry.instance;
            return { ...base, ...external };
        },
        get(name: string) {
            const internal = (window as any).RedTiger?.Plugins?.plugins?.[name];
            if (internal) return internal;

            const entry = findExternal(name);
            if (entry) return entry.instance;

            // If it is installed but not started yet, don't return a half-empty
            // object: BDFDB expects a real instance or null.
            return null;
        },
        reload(name: string) {
            const entry = findExternal(name);
            return entry ? reloadExternalPlugin(entry.fileName) : Promise.resolve(false);
        }
    };

    const Themes = {
        isEnabled: (name: string) => (Settings.enabledThemes ?? []).includes(name),
        getAll: () => [...(Settings.enabledThemes ?? []), ...(Settings.themeLinks ?? [])]
    };

    class PluginLogger {
        constructor(private scope: string) { }
        log(...args: any[]) { console.log(`[${this.scope}]`, ...args); }
        info(...args: any[]) { console.info(`[${this.scope}]`, ...args); }
        warn(...args: any[]) { console.warn(`[${this.scope}]`, ...args); }
        error(...args: any[]) { console.error(`[${this.scope}]`, ...args); }
        debug(...args: any[]) { console.debug(`[${this.scope}]`, ...args); }
    }

    /* -------------------------------- Context menu ---------------------------- */

    const contextMenuPatches: Array<{ navId: string | string[]; patch: (children: any[], ...args: any[]) => void; }> = [];
    const contextMenu = {
        patch(navId: string | string[], callback: (children: any[], ...args: any[]) => void) {
            try {
                const wrapped = (children: any[], ...args: any[]) => {
                    try { callback(children, ...args); } catch (error) { reportPluginError(pluginName, error); }
                };
                addContextMenuPatch(navId, wrapped as any);
                contextMenuPatches.push({ navId, patch: wrapped });
                return true;
            } catch (error) {
                reportPluginError(pluginName, error);
                return false;
            }
        },
        unpatch(navId: string | string[], callback?: (children: any[], ...args: any[]) => void) {
            for (let i = contextMenuPatches.length - 1; i >= 0; i--) {
                const entry = contextMenuPatches[i];
                if (String(entry.navId) !== String(navId)) continue;
                if (callback && entry.patch !== callback) continue;
                try { removeContextMenuPatch(entry.navId, entry.patch as any); } catch { /* ignore */ }
                contextMenuPatches.splice(i, 1);
            }
        },
        unpatchAll() {
            for (const entry of contextMenuPatches.splice(0)) {
                try { removeContextMenuPatch(entry.navId, entry.patch as any); } catch { /* ignore */ }
            }
        },
        buildItem(item: any) { return item; }
    };

    const styleCleanup = () => {
        for (const id of [...styleIds]) dom.removeStyle(id);
    };

    return {
        version: "1.10.0",
        meta: { ...meta, name: pluginName, id: fileName },
        React,
        ReactDOM: ReactDOM,
        Patcher: {
            ...patcher,
            unpatchAll: (caller?: string) => {
                patcher.unpatchAll(caller);
                styleCleanup();
            }
        },
        Webpack: webpack,
        DOM: dom,
        Data: data,
        Net: net,
        UI: ui,
        Utils: utils,
        Plugins,
        Themes,
        Logger: PluginLogger,
        Components,
        ReactUtils,
        ContextMenu: contextMenu,
        _fileName: fileName
    };
}

/* -------------------------------------------------------------------------- */
/*                              Plugin lifecycle                              */
/* -------------------------------------------------------------------------- */

function evaluatePlugin(meta: InstalledExternalPluginMeta, source: string) {
    const module = { exports: {} as any };
    const pluginName = meta.name || meta.fileName;
    const api = makeBdApi(meta.fileName, meta, pluginName);
    const globals = globalThis as any;
    const previousBdApi = globals.BdApi;

    // Plugins that read BdApi at module scope must see it during evaluation,
    // not only once `start()` is called.
    globals.BdApi = api;

    try {
        const pluginRequire = makePluginRequire(pluginName);
        // eslint-disable-next-line no-new-func
        const factory = new Function("module", "exports", "BdApi", "global", "require", `${source}\n//# sourceURL=redtiger-plugin://${encodeURIComponent(meta.fileName)}`);
        factory(module, module.exports, api, globalThis, pluginRequire);

        const exported = readExport(module.exports);
        if (exported == null) throw new Error("Le plugin n'exporte rien.");

        const metaArg = { ...meta, id: meta.fileName, fileName: meta.fileName };
        const instance = typeof exported === "function"
            ? exported.prototype ? new exported(metaArg) : exported(metaArg)
            : exported;

        return { instance: instance ?? exported, api, previousBdApi };
    } catch (error) {
        globals.BdApi = previousBdApi;
        throw error;
    }
}

export function isExternalPluginEnabled(fileName: string) {
    const map = Settings.externalPlugins ?? {};
    return map[fileName] !== false;
}

export async function startExternalPlugin(fileName: string) {
    if (isSafeMode) return false;
    if (loaded.has(fileName)) return true;

    if (typeof RedTigerNative === "undefined" || !RedTigerNative.pluginShop) return false;

    const source = await RedTigerNative.pluginShop.readInstalled(fileName);
    if (!source) return false;

    const meta = parseHeader(source.source, fileName);
    const installed: InstalledExternalPluginMeta = {
        fileName,
        name: meta.name,
        version: meta.version,
        description: meta.description,
        author: meta.author,
        size: source.source.length,
        modifiedAt: Date.now()
    };

    let previousBdApi: any;

    try {
        // BetterDiscord plugins usually reference BdApi as a free variable, which the
        // wrapper above already handles. `evaluatePlugin` also exposes it globally
        // while the plugin source is evaluated.
        const evaluated = evaluatePlugin(installed, source.source);
        const { instance, api } = evaluated;
        previousBdApi = evaluated.previousBdApi;

        // Expose BdApi globally for plugins that read globalThis.BdApi at runtime.
        // Use the plugin's scoped API while start() runs, then keep a neutral API
        // so one plugin never overwrites another plugin's BdApi scope.
        const neutralApi = ensureGenericBdApi();
        setGlobalBdApi(api);

        if (typeof instance?.start === "function") {
            await instance.start();
        }

        loaded.set(fileName, { fileName, meta: installed, instance, api, previousBdApi });
        setGlobalBdApi(neutralApi);

        logger.info(`Started external plugin ${installed.name}`);
        return true;
    } catch (error) {
        try { setGlobalBdApi(ensureGenericBdApi()); } catch { /* ignore */ }
        try { reportPluginError(installed.name, error); } catch { /* ignore */ }

        logger.error(`Failed to start external plugin ${fileName}`, error);
        showToast({ text: `Impossible de charger ${installed.name} : ${error instanceof Error ? error.message : String(error)}`, variant: "critical" });
        return false;
    }
}

export async function stopExternalPlugin(fileName: string) {
    const entry = loaded.get(fileName);
    if (!entry) return false;

    try {
        await entry.instance?.stop?.();
    } catch (error) {
        logger.error(`Failed to stop external plugin ${fileName}`, error);
    }

    try {
        entry.api.Patcher.unpatchAll();
        entry.api.ContextMenu?.unpatchAll?.();
    } catch (error) {
        logger.error(`Failed to unpatch external plugin ${fileName}`, error);
    }

    refreshGlobalBdApi();

    loaded.delete(fileName);
    logger.info(`Stopped external plugin ${entry.meta.name}`);
    return true;
}

export async function reloadExternalPlugin(fileName: string) {
    await stopExternalPlugin(fileName);
    return startExternalPlugin(fileName);
}

export async function toggleExternalPlugin(fileName: string, enabled: boolean) {
    Settings.externalPlugins[fileName] = enabled;

    if (enabled) {
        return startExternalPlugin(fileName);
    }

    return stopExternalPlugin(fileName);
}

export async function initExternalPlugins() {
    if (isSafeMode) return;

    if (typeof RedTigerNative === "undefined" || !RedTigerNative.pluginShop) return;

    try {
        const installed = await RedTigerNative.pluginShop.listInstalled();
        installedCache.clear();
        for (const plugin of installed) installedCache.set(plugin.fileName, plugin);

        // BetterDiscord libraries use a leading 0 (0BDFDB.plugin.js) precisely
        // so they load before the plugins that depend on them.
        const ordered = [...installed].sort((a, b) =>
            a.fileName.localeCompare(b.fileName, undefined, { numeric: true, sensitivity: "base" }));

        for (const plugin of ordered) {
            if (!isExternalPluginEnabled(plugin.fileName)) continue;
            await startExternalPlugin(plugin.fileName);
        }
    } catch (error) {
        logger.error("Failed to initialise external plugins", error);
    }
}

export function isExternalPluginRunning(fileName: string) {
    return loaded.has(fileName);
}
