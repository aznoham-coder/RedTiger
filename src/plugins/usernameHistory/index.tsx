/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import { Flex } from "@components/Flex";
import { Margins } from "@utils/margins";
import definePlugin, { OptionType } from "@utils/types";
import { findByPropsLazy } from "@webpack";
import { Menu, React, UserStore } from "@webpack/common";
import { User } from "@redtiger/discord-types";

interface NameEntry {
    name: string;
    date: number;
}

const UserStoreExtra = findByPropsLazy("getName", "getNicknameUser");

function loadHistory(): Record<string, NameEntry[]> {
    try {
        const raw = localStorage.getItem("redtiger-username-history");
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function saveHistory(h: Record<string, NameEntry[]>) {
    try {
        localStorage.setItem("redtiger-username-history", JSON.stringify(h));
    } catch { }
}

function recordName(userId: string, name: string) {
    if (!userId || !name) return;
    const history = loadHistory();
    const entries = history[userId] ?? [];
    // dedupe consecutive same names
    const last = entries[entries.length - 1];
    if (last && last.name === name) return;
    entries.push({ name, date: Date.now() });
    // keep last 30 per user
    if (entries.length > 30) entries.splice(0, entries.length - 30);
    history[userId] = entries;
    saveHistory(history);
}

const userCtx: NavContextMenuPatchCallback = (children, { user }: { user: User; }) => {
    if (!user?.id) return;
    const history = loadHistory();
    const entries = (history[user.id] ?? []).slice().reverse();

    children.push(
        <Menu.MenuSeparator />,
        <Menu.MenuItem
            id="redtiger-username-history"
            label={`Historique des pseudos (${entries.length})`}
        >
            {entries.length
                ? entries.slice(0, 25).map((e, i) => (
                    <Menu.MenuItem
                        key={i}
                        id={`redtiger-username-hist-${i}`}
                        label={`${e.name}`}
                        disabled
                    />
                ))
                : (
                    <Menu.MenuItem
                        id="redtiger-username-hist-empty"
                        label="Aucun changement enregistré"
                        disabled
                    />
                )}
        </Menu.MenuItem>
    );
};

export default definePlugin({
    name: "UsernameHistory",
    description: "Enregistre l'historique des pseudos des personnes (local) et l'affiche dans le clic droit sur leur profil/nom.",
    authors: [{ name: "RedTiger", id: 0n }],
    flux: {
        MESSAGE_CREATE({ message }: any) {
            try {
                if (message?.author?.id && message.author.username) {
                    recordName(message.author.id, message.author.username);
                }
            } catch { }
        },
        USER_UPDATE({ user }: any) {
            try {
                if (user?.id && user.username) {
                    recordName(user.id, user.username);
                }
            } catch { }
        },
        GUILD_MEMBER_UPDATE({ guildId, user }: any) {
            try {
                if (user?.id && user.username) {
                    recordName(user.id, user.username);
                }
            } catch { }
        }
    },
    contextMenus: {
        "user-context": userCtx
    }
});
