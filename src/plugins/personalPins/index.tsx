/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import { Menu, React, UserStore } from "@webpack/common";
import { Message } from "@redtiger/discord-types";
import definePlugin from "@utils/types";

export interface PinnedMessage {
    id: string;
    channelId: string;
    content: string;
    authorName: string;
    date: number;
}

export function getPins(): PinnedMessage[] {
    try {
        const raw = localStorage.getItem("redtiger-personal-pins");
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function setPins(pins: PinnedMessage[]) {
    try {
        localStorage.setItem("redtiger-personal-pins", JSON.stringify(pins));
    } catch { }
}

export function isPinned(id: string) {
    return getPins().some(p => p.id === id);
}

export function togglePin(message: Message) {
    const pins = getPins();
    const idx = pins.findIndex(p => p.id === message.id);
    if (idx >= 0) {
        pins.splice(idx, 1);
    } else {
        pins.unshift({
            id: message.id,
            channelId: message.channel_id,
            content: message.content?.slice(0, 200) || "(pièce jointe / vide)",
            authorName: message.author?.username || "?",
            date: Date.now()
        });
        if (pins.length > 100) pins.length = 100;
    }
    setPins(pins);
}

const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message: Message; }) => {
    if (!message) return;
    const pinned = isPinned(message.id);

    children.push(
        <Menu.MenuSeparator />,
        <Menu.MenuItem
            id="redtiger-personal-pin"
            label={pinned ? "Retirer l'épingle perso" : "Épingler (perso RedTiger)"}
            action={() => togglePin(message)}
        />
    );
};

export default definePlugin({
    name: "PersonalPins",
    description: "Système d'épingles de messages personnel (indépendant des épingles Discord). Clic droit sur un message → Épingler (perso RedTiger).",
    authors: [{ name: "RedTiger", id: 0n }],
    contextMenus: {
        "message": messageCtx
    }
});


