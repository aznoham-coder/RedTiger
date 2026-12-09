/*
 * RedTiger, a modification for Discord's desktop app
 * Copyright (c) 2026 aznoham-coder and contributors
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

import { definePluginSettings } from "@api/Settings";
import type { Channel } from "@redtiger/discord-types";
import { ChannelType } from "@redtiger/discord-types/enums";
import { Devs } from "@utils/constants";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { ChannelStore, Constants, RestAPI, UserStore } from "@webpack/common";

const logger = new Logger("AntiGroupDMs");

const settings = definePluginSettings({
    silent: {
        type: OptionType.BOOLEAN,
        description: "Leave without sending the \"left the group\" system message",
        default: true
    },
    keepOwnGroups: {
        type: OptionType.BOOLEAN,
        description: "Never leave group DMs that you created yourself",
        default: true
    }
});

// Group DMs that already existed when the plugin started must never be left.
const knownGroups = new Set<string>();
// Leave requests currently in flight.
const leaving = new Set<string>();
// Recently left groups, used to ignore duplicated gateway events.
const leftAt = new Map<string, number>();
// Never leave anything until we managed to snapshot the existing groups.
let ready = false;
let snapshotOk = false;

const currentUserId = () => UserStore.getCurrentUser()?.id;

function snapshotGroups() {
    try {
        for (const channel of ChannelStore.getSortedPrivateChannels()) {
            if (channel.type === ChannelType.GROUP_DM)
                knownGroups.add(channel.id);
        }
        snapshotOk = true;
    } catch (e) {
        logger.error("Failed to snapshot existing group DMs, automatic leaving stays disabled for safety", e);
    }
}

function wasJustLeft(channelId: string) {
    const timestamp = leftAt.get(channelId);
    if (timestamp == null) return false;

    if (Date.now() - timestamp > 60_000) {
        leftAt.delete(channelId);
        return false;
    }

    return true;
}

function isOwnGroup(channel: Partial<Channel>) {
    const me = currentUserId();
    if (!me) return true;

    const ownerId = channel.ownerId ?? (channel as any).owner_id;
    return ownerId === me;
}

function safeToLeave(channelId: string) {
    return ready
        && snapshotOk
        && !knownGroups.has(channelId)
        && !wasJustLeft(channelId)
        && !leaving.has(channelId);
}

async function leaveGroup(channelId: string) {
    if (leaving.has(channelId)) return;
    leaving.add(channelId);

    try {
        await RestAPI.del({
            url: Constants.Endpoints.CHANNEL(channelId),
            query: settings.store.silent ? { silent: true } : undefined
        });
    } catch (e) {
        logger.error(`Failed to leave group DM ${channelId}`, e);
    } finally {
        leaving.delete(channelId);
        // Remember it even on failure so a stream of duplicate events cannot spam the API.
        leftAt.set(channelId, Date.now());
    }
}

function handleChannelCreate(payload: any) {
    const channel: Partial<Channel> | undefined = payload?.channel ?? payload;
    if (!channel?.id || channel.type !== ChannelType.GROUP_DM) return;
    if (!safeToLeave(channel.id)) return;
    if (settings.store.keepOwnGroups && isOwnGroup(channel)) return;

    void leaveGroup(channel.id);
}

function handleRecipientAdd(payload: any) {
    const userId: string | undefined = payload?.user?.id ?? payload?.userId ?? payload?.user_id;
    // Only react when *we* are the user who was added.
    if (userId !== currentUserId()) return;

    const channelId: string | undefined = payload?.channelId ?? payload?.channel_id ?? payload?.channel?.id;
    if (!channelId || !safeToLeave(channelId)) return;

    const channel: Partial<Channel> | undefined = payload?.channel ?? ChannelStore.getChannel(channelId);
    if (channel && channel.type !== ChannelType.GROUP_DM) return;

    // Someone else added us, so we cannot be the owner of this group.
    void leaveGroup(channelId);
}

export default definePlugin({
    name: "AntiGroupDMs",
    description: "Automatically leaves group DMs you get added to, without sending the \"left the group\" message",
    tags: ["Friends", "Utility"],
    authors: [Devs.aznoham],
    enabledByDefault: true,
    settings,

    flux: {
        CHANNEL_CREATE: handleChannelCreate,
        CHANNEL_RECIPIENT_ADD: handleRecipientAdd,
        CONNECTION_OPEN() {
            // Channels are fully loaded at this point: treat every group we are in as existing.
            snapshotGroups();
            ready = true;
        }
    },

    start() {
        snapshotGroups();

        // Fallback in case CONNECTION_OPEN already fired before the plugin started.
        setTimeout(() => {
            snapshotGroups();
            ready = true;
            logger.info(`Watching for new group DMs (${knownGroups.size} existing group(s) ignored)`);
        }, 5000);
    }
});
