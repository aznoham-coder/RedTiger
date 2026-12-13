/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IpcEvents } from "@shared/IpcEvents";
import { ipcMain } from "electron";
import { mkdirSync, writeFileSync } from "fs";
import { basename } from "path";

import { PLUGINS_DIR } from "./utils/constants";
import { ensureSafePath } from "./utils/ensureSafePath";

export interface NetFetchRequest {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
}

export interface NetFetchResponse {
    ok: boolean;
    status: number;
    statusText: string;
    url: string;
    headers: Record<string, string>;
    bodyBase64: string;
}

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const MAX_RESPONSE_SIZE = 16 * 1024 * 1024;
const MAX_PLUGIN_FILE_SIZE = 8 * 1024 * 1024;
const PLUGIN_FILE_NAME = /^[\w .@()+-]+\.plugin\.js$/i;

ipcMain.handle(IpcEvents.NET_FETCH, async (_event, request: NetFetchRequest): Promise<NetFetchResponse> => {
    const rawUrl = String(request?.url ?? "");
    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        throw new Error(`Invalid URL: ${rawUrl}`);
    }

    if (!ALLOWED_PROTOCOLS.has(parsed.protocol))
        throw new Error(`Disallowed protocol: ${parsed.protocol}`);

    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(request?.headers ?? {}))
        headers[key] = String(value);

    const method = String(request?.method || "GET").toUpperCase();
    const timeout = Math.min(Math.max(Number(request?.timeoutMs) || 30_000, 1_000), 120_000);

    const response = await fetch(parsed.toString(), {
        method,
        headers,
        body: method === "GET" || method === "HEAD" ? undefined : request?.body,
        redirect: "follow",
        signal: AbortSignal.timeout(timeout)
    });

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_RESPONSE_SIZE)
        throw new Error(`Response too large: ${buffer.byteLength} bytes`);

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => { responseHeaders[key] = value; });

    return {
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        url: response.url || parsed.toString(),
        headers: responseHeaders,
        bodyBase64: buffer.toString("base64")
    };
});

// BdApi.Plugins.folder, used by library plugins such as BDFDB.
ipcMain.on(IpcEvents.GET_PLUGIN_FOLDER, event => {
    event.returnValue = PLUGINS_DIR;
});

// Minimal `require("fs").writeFile` support for plugins that install a
// companion library themselves. Writes stay inside the plugins folder.
ipcMain.handle(IpcEvents.WRITE_PLUGIN_FILE, (_event, requestedPath: string, contents: unknown) => {
    if (typeof contents !== "string")
        throw new Error("Plugin file contents must be a string");

    if (Buffer.byteLength(contents, "utf-8") > MAX_PLUGIN_FILE_SIZE)
        throw new Error("Plugin file is too large");

    const fileName = basename(String(requestedPath || ""));
    if (!PLUGIN_FILE_NAME.test(fileName))
        throw new Error(`Unsupported plugin file name: ${fileName}`);

    mkdirSync(PLUGINS_DIR, { recursive: true });
    const target = ensureSafePath(PLUGINS_DIR, fileName);
    if (!target)
        throw new Error(`Unsafe plugin path: ${fileName}`);

    writeFileSync(target, contents, "utf-8");
    return fileName;
});
