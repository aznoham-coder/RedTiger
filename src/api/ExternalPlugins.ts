/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get as dataGet, del as dataDel, set as dataSet } from "@api/DataStore";
import { addContextMenuPatch, removeContextMenuPatch } from "@api/ContextMenu";
import { showNotice } from "@api/Notices";
import { Settings } from "@api/Settings";
import { managedStyleRootNode } from "@api/Styles";
import type { InstalledExternalPluginMeta } from "@shared/plugins";
import { classNameFactory } from "@utils/css";
import { Logger } from "@utils/Logger";
import { isSafeMode } from "@utils/safeMode";
import { findAll, find, findByCode, findByProps, findStore, filters, waitFor } from "@webpack";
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

function clean(value: unknown, max = 120) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function readExport(module: any) {
    if (module == null) return null;
    if (module.default != null) return module.default;
    return module;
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

function findInTree(tree: any, filter: (node: any) => boolean, options: { walkable?: string[]; ignore?: string[]; maxDepth?: number; } = {}, depth = 0): any {
    if (tree == null || depth > (options.maxDepth ?? 100)) return undefined;
    if (filter(tree)) return tree;

    const ignore = new Set(options.ignore ?? ["_state", "__proto__", "constructor", "prototype"]);
    const keys = options.walkable ?? Object.keys(tree);
    for (const key of keys) {
        if (ignore.has(key)) continue;
        const value = tree[key];
        if (value == null || typeof value !== "object") continue;
        const result = findInTree(value, filter, options, depth + 1);
        if (result !== undefined) return result;
    }
    return undefined;
}

function makePatcher(pluginName: string) {
    const restores: Array<() => void> = [];

    function patch(target: any, method: string, kind: "before" | "after" | "instead", callback: (...args: any[]) => any) {
        if (!target || typeof target[method] !== "function") return false;

        const original = target[method];
        const descriptor = Object.getOwnPropertyDescriptor(target, method);
        if (descriptor && !descriptor.configurable) return false;

        let replacement: (...args: any[]) => any;
        if (kind === "before") {
            replacement = function (this: any, ...args: any[]) {
                try {
                    callback.call(this, this, args);
                } catch (error) {
                    reportPluginError(pluginName, error);
                }
                return original.apply(this, args);
            };
        } else if (kind === "after") {
            replacement = function (this: any, ...args: any[]) {
                const result = original.apply(this, args);
                try {
                    callback.call(this, this, args, result);
                } catch (error) {
                    reportPluginError(pluginName, error);
                }
                return result;
            };
        } else {
            replacement = function (this: any, ...args: any[]) {
                try {
                    return callback.call(this, this, args);
                } catch (error) {
                    reportPluginError(pluginName, error);
                    // A failing "instead" hook must not take the whole Discord UI down:
                    // fall back to the original implementation.
                    return original.apply(this, args);
                }
            };
        }

        target[method] = replacement;
        restores.push(() => {
            if (target[method] === replacement) target[method] = original;
        });
        return true;
    }

    return {
        before: (target: any, method: string, callback: (...args: any[]) => any) => patch(target, method, "before", callback),
        after: (target: any, method: string, callback: (...args: any[]) => any) => patch(target, method, "after", callback),
        instead: (target: any, method: string, callback: (...args: any[]) => any) => patch(target, method, "instead", callback),
        patch,
        unpatchAll: (_name?: string) => {
            for (const restore of restores.splice(0)) {
                try { restore(); } catch { /* ignore */ }
            }
        },
        getPatchesByCaller: () => []
    };
}

function makeBdApi(fileName: string, meta: InstalledExternalPluginMeta, pluginName: string) {
    const styleIds = new Set<string>();
    const patcher = makePatcher(pluginName);
    const domId = (id: string) => `${pluginName.replace(/\W+/g, "-")}-${id}`;

    const webpack = {
        getModule(filterFn: any, options?: { searchExports?: boolean; }) {
            try {
                if (Array.isArray(filterFn)) return findByProps(...filterFn);
                if (filterFn && typeof filterFn === "object") return findByProps(...Object.keys(filterFn));
                if (typeof filterFn === "function") return find(filterFn, { isIndirect: !!options?.searchExports });
            } catch { /* not found */ }
            return undefined;
        },
        getByProps: (...props: string[]) => {
            try { return findByProps(...props); } catch { return undefined; }
        },
        getByKeys: (...props: string[]) => {
            try { return findByProps(...props); } catch { return undefined; }
        },
        getByStrings: (...strings: string[]) => {
            try { return findByCode(...strings); } catch { return undefined; }
        },
        getStore(name: string) {
            try { return findStore(name); } catch { return undefined; }
        },
        getModules(filterFn: any) {
            try { return findAll(typeof filterFn === "function" ? filterFn : filters.byProps(...Object.keys(filterFn ?? {}))); } catch { return []; }
        },
        waitForModule(filterFn: any, callback?: (module: any) => void) {
            waitFor(filterFn, module => callback?.(module));
        },
        Filters: filters,
        getModuleByDisplayName(name: string) {
            try { return find(m => m?.displayName === name || m?.type?.displayName === name); } catch { return undefined; }
        }
    };

    const react = React;
    const ReactDOMApi = ReactDOM;

    const modalKeys = new Map<string, any>();
    let modalCounter = 0;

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
                typeof content === "string" ? React.createElement("p", null, content) : content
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
        unpatchAll() {
            for (const entry of contextMenuPatches.splice(0)) {
                try { removeContextMenuPatch(entry.navId, entry.patch as any); } catch { /* ignore */ }
            }
        }
    };

    const ui = {
        showToast(content: any, options: any = {}) {
            const text = typeof content === "string" ? content : content?.content ?? content?.message ?? "";
            showToast({ text, variant: options.type === "error" ? "critical" : options.type === "success" ? "success" : "default" });
        },
        showNotice(content: any, options: any = {}) {
            const text = typeof content === "string" ? content : content?.content ?? content?.message ?? "";
            const button = options.buttons?.[0];
            showNotice(text, button?.label ?? "OK", () => {
                try { button?.callback?.(); } catch (error) { logger.error("Plugin notice callback failed", error); }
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
        showModal: openPluginModal,
        closeModal: closePluginModal,
        showInviteModal() { /* not supported */ },
        alert(text: any) { window.alert(String(text)); }
    };

    const dom = {
        addStyle(id: string, css: string) {
            const key = domId(id);
            this.removeStyle(id);
            const style = document.createElement("style");
            style.id = key;
            style.dataset.redtigerName = `external:${pluginName}`;
            style.textContent = css;
            managedStyleRootNode.append(style);
            styleIds.add(id);
        },
        removeStyle(id: string) {
            const style = document.getElementById(domId(id));
            if (style) style.remove();
            styleIds.delete(id);
        },
        createElement: (tag: any, props: any, ...children: any[]) => React.createElement(tag, props, ...children),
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

    const data = {
        load: (key: string, fallback?: any) => dataGet(`externalPlugin:${pluginName}:${key}`).then(value => value ?? fallback),
        save: (key: string, value: any) => dataSet(`externalPlugin:${pluginName}:${key}`, value),
        delete: (key: string) => dataDel(`externalPlugin:${pluginName}:${key}`)
    };

    const net = {
        fetch: (...args: any[]) => (globalThis as any).fetch(...args)
    };

    const utils = {
        findInTree,
        getNestedProp: (obj: any, path: string) => path.split(".").reduce((value, key) => value?.[key], obj),
        debounce(fn: (...args: any[]) => any, delay = 300) {
            let timer: ReturnType<typeof setTimeout>;
            return (...args: any[]) => {
                clearTimeout(timer);
                timer = setTimeout(() => fn(...args), delay);
            };
        },
        throttle(fn: (...args: any[]) => any, delay = 300) {
            let last = 0;
            return (...args: any[]) => {
                const now = Date.now();
                if (now - last < delay) return;
                last = now;
                return fn(...args);
            };
        },
        classNameFactory,
        copyToClipboard(text: string) {
            void navigator.clipboard?.writeText(text);
        },
        escapeHTML(text: string) {
            const div = document.createElement("div");
            div.textContent = text;
            return div.innerHTML;
        }
    };

    const Plugins = {
        isEnabled: (name: string) => !!Settings.plugins[name]?.enabled,
        getAll: () => (window as any).RedTiger?.Plugins?.plugins ?? {},
        get: (name: string) => (window as any).RedTiger?.Plugins?.plugins?.[name]
    };

    const Themes = {
        isEnabled: () => false,
        getAll: () => Settings.themeLinks ?? []
    };

    class PluginLogger {
        constructor(private scope: string) { }
        log(...args: any[]) { console.log(`[${this.scope}]`, ...args); }
        info(...args: any[]) { console.info(`[${this.scope}]`, ...args); }
        warn(...args: any[]) { console.warn(`[${this.scope}]`, ...args); }
        error(...args: any[]) { console.error(`[${this.scope}]`, ...args); }
        debug(...args: any[]) { console.debug(`[${this.scope}]`, ...args); }
    }

    const styleCleanup = () => {
        for (const id of [...styleIds]) dom.removeStyle(id);
    };

    return {
        version: "1.0.0",
        meta: { ...meta, name: pluginName },
        React: react,
        ReactDOM: ReactDOMApi,
        Patcher: {
            ...patcher,
            unpatchAll: () => {
                patcher.unpatchAll();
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
        Components: {},
        ContextMenu: contextMenu,
        _fileName: fileName
    };
}

function evaluatePlugin(meta: InstalledExternalPluginMeta, source: string) {
    const module = { exports: {} as any };
    const pluginName = meta.name || meta.fileName;
    const api = makeBdApi(meta.fileName, meta, pluginName);

    // eslint-disable-next-line no-new-func
    const factory = new Function("module", "exports", "BdApi", "global", `${source}\n//# sourceURL=redtiger-plugin://${encodeURIComponent(meta.fileName)}`);
    factory(module, module.exports, api, globalThis);

    const exported = readExport(module.exports);
    if (exported == null) throw new Error("Le plugin n'exporte rien.");

    const instance = typeof exported === "function" ? new exported() : exported;
    return { instance, api };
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

    const globals = globalThis as any;
    let previousBdApi: any;

    try {
        const { instance, api } = evaluatePlugin(installed, source.source);

        // BetterDiscord plugins usually reference BdApi as a free variable, which the
        // wrapper above already handles. Some also read it from window/globalThis, so
        // expose it there for the whole lifetime of the plugin.
        previousBdApi = globals.BdApi;
        globals.BdApi = api;

        loaded.set(fileName, { fileName, meta: installed, instance, api, previousBdApi });

        if (typeof instance?.start === "function") {
            await instance.start();
        }

        logger.info(`Started external plugin ${installed.name}`);
        return true;
    } catch (error) {
        if (globals.BdApi === undefined || globals.BdApi === previousBdApi) {
            globals.BdApi = previousBdApi;
        }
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

    const globals = globalThis as any;
    if (globals.BdApi === entry.api) globals.BdApi = entry.previousBdApi;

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
        for (const plugin of installed) {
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
