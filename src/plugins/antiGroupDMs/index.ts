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
import { Devs } from "@utils/constants";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { Channel } from "@redtiger/discord-types";
import { ChannelType } from "@redtiger/discord-types/enums";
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

// Group DMs that already existed when the plugin started must never be left automatically
const knownGroups = new Set<string>();
// Leave requests currently in flight
const leaving = new Set<string>();
// Group DMs we already left, to ignore duplicate events for a short while
const leftAt = new Map<string, number>();

let ready = false;

const currentUserId = () => UserStore.getCurrentUser()?.id;

function snapshotGroups() {
    try {
        for (const channel of ChannelStore.getSortedPrivateChannels()) {
            if (channel.type === ChannelType.GROUP_DM)
                knownGroups.add(channel.id);
        }
    } catch (e) {
        logger.error("Failed to snapshot existing group DMs", e);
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

async function leaveGroup(channelId: string) {
    if (leaving.has(channelId)) return;
    leaving.add(channelId);

    try {
        await RestAPI.del({
            url: Constants.Endpoints.CHANNEL(channelId),
            query: settings.store.silent ? { silent: true } : undefined
        });
        leftAt.set(channelId, Date.now());
    } catch (e) {
        logger.error(`Failed to leave group DM ${channelId}`, e);
    } finally {
        leaving.delete(channelId);
    }
}

function maybeLeave(channelId: string | undefined, payloadChannel?: Partial<Channel>) {
    if (!ready || !channelId || knownGroups.has(channelId) || wasJustLeft(channelId)) return;

    const channel = ChannelStore.getChannel(channelId) ?? (payloadChannel as Channel | undefined);
    if (!channel || channel.type !== ChannelType.GROUP_DM) return;

    // channel.recipients does not include the current user, so only check the owner
    const me = currentUserId();
    const ownerId = channel.ownerId ?? (channel as any).owner_id;

    // We are the owner, so this is a group we created ourselves
    if (settings.store.keepOwnGroups && me && ownerId === me) return;

    void leaveGroup(channelId);
}

export default definePlugin({
    name: "AntiGroupDMs",
    description: "Automatically leaves group DMs you get added to, without sending the \"left the group\" message",
    tags: ["Friends", "Utility"],
    authors: [Devs.aznoham],
    settings,

    flux: {
        CHANNEL_CREATE(payload: any) {
            const channel: Partial<Channel> | undefined = payload?.channel ?? payload;
            maybeLeave(channel?.id, channel);
        },
        CHANNEL_RECIPIENT_ADD(payload: any) {
            const userId: string | undefined = payload?.user?.id ?? payload?.userId ?? payload?.user_id;
            if (userId !== currentUserId()) return;

            const channelId: string | undefined = payload?.channelId ?? payload?.channel_id ?? payload?.channel?.id;
            maybeLeave(channelId, payload?.channel);
        }
    },

    start() {
        snapshotGroups();

        // Give Discord a moment to restore cached private channels before trusting the snapshot
        setTimeout(() => {
            snapshotGroups();
            ready = true;
        }, 3000);
    }
});
