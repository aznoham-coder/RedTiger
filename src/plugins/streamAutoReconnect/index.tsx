/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { FluxDispatcher } from "@webpack/common";

const settings = definePluginSettings({
    reconnectDelay: {
        type: OptionType.NUMBER,
        description: "Délai (ms) avant de reprendre le stream si coupé",
        default: 1500
    },
    maxRetries: {
        type: OptionType.NUMBER,
        description: "Nombre max de tentatives de reprise",
        default: 5
    }
});

let retries = 0;
let lastStreamKey: string | null = null;
let wasWatching = false;
let retryTimer: any = null;

function rewatch(streamKey: string, delay: number) {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
        try {
            FluxDispatcher.dispatch({
                type: "STREAM_WATCH",
                streamKey,
                allowMultiple: false
            });
            retries++;
        } catch { }
    }, Math.max(200, delay));
}

export default definePlugin({
    name: "StreamAutoReconnect",
    description: "Reprend automatiquement le stream que tu regardais s'il se coupe/crash (avec plusieurs tentatives).",
    authors: [{ name: "RedTiger", id: 0n }],
    settings,
    flux: {
        STREAM_CREATE(e: any) {
            try {
                if (e?.streamKey) {
                    lastStreamKey = e.streamKey;
                    wasWatching = true;
                    retries = 0;
                }
            } catch { }
        },
        STREAM_CLOSE(e: any) {
            try {
                if (!wasWatching || !lastStreamKey) return;
                if (e?.streamKey && e.streamKey !== lastStreamKey) return;
                const delay = Math.max(200, settings.store.reconnectDelay ?? 1500);
                const max = Math.max(1, settings.store.maxRetries ?? 5);
                if (retries >= max) {
                    wasWatching = false;
                    retries = 0;
                    return;
                }
                rewatch(lastStreamKey, delay);
            } catch { }
        },
        STREAM_DELETE(e: any) {
            try {
                if (e?.streamKey === lastStreamKey) {
                    // stream really ended by streamer: stop watching
                    wasWatching = false;
                    if (retryTimer) clearTimeout(retryTimer);
                }
            } catch { }
        }
    }
});
