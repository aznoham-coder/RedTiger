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
        description: "Leave without sending the \"left the group\" message",
        default: true
    },
    keepOwnGroups: {
        type: OptionType.BOOLEAN,
        description: "Never leave group DMs that you created yourself",
        default: true
    }
});

/** Group DMs that existed before we started watching: never left. */
const knownGroups = new Set<string>();
/** Group DMs we are currently trying to leave. */
const leaving = new Set<string>();
/** Group DMs we recently left, used to swallow duplicated gateway events. */
const leftAt = new Map<string, number>();
/** Retry bookkeeping for groups we failed to leave. */
const failed = new Map<string, { attempts: number; nextAt: number; }>();

const LEFT_DEDUPE_MS = 15_000;
/** Regular safety-net scan (cheap: only a handful of private channels). */
const SCAN_INTERVAL_MS = 500;
/** Fast scans triggered right after a gateway event. */
const BURST_INTERVAL_MS = 100;
const BURST_DURATION_MS = 10_000;
const MAX_RETRY_DELAY_MS = 15 * 60_000;

/** Never leave anything until the initial snapshot of existing groups is done. */
let ready = false;
let hasSnapshot = false;
/** Whether the first CONNECTION_OPEN of this session was already processed. */
let sawInitialConnection = false;
let scanTimer: ReturnType<typeof setInterval> | undefined;
let burstTimer: ReturnType<typeof setInterval> | undefined;
let burstUntil = 0;
let startTimeout: ReturnType<typeof setTimeout> | undefined;

const currentUserId = () => UserStore.getCurrentUser()?.id;

function collectGroupChannels(): Channel[] {
    const channels: Channel[] = [];

    try {
        const getPrivateChannels: ((this: unknown) => Record<string, Channel> | undefined) | undefined =
            (ChannelStore as any).getMutablePrivateChannels;

        if (typeof getPrivateChannels === "function") {
            const privateChannels = getPrivateChannels.call(ChannelStore);
            if (privateChannels) {
                for (const channel of Object.values(privateChannels)) {
                    if (channel?.type === ChannelType.GROUP_DM)
                        channels.push(channel);
                }
                return channels;
            }
        }
    } catch (e) {
        logger.warn("getMutablePrivateChannels failed, falling back to getSortedPrivateChannels", e);
    }

    try {
        for (const channel of ChannelStore.getSortedPrivateChannels()) {
            if (channel?.type === ChannelType.GROUP_DM)
                channels.push(channel);
        }
    } catch (e) {
        logger.error("Failed to read group DMs from the channel store", e);
    }

    return channels;
}

/** Remembers the group DMs that already exist so they are never left. */
function snapshotExistingGroups() {
    let added = 0;

    for (const channel of collectGroupChannels()) {
        if (!knownGroups.has(channel.id)) {
            knownGroups.add(channel.id);
            added++;
        }
    }

    hasSnapshot = true;
    logger.info(`Snapshot: ${knownGroups.size} existing group DM(s) ignored (${added} newly recorded)`);
}

function wasJustLeft(channelId: string) {
    const timestamp = leftAt.get(channelId);
    if (timestamp == null) return false;

    if (Date.now() - timestamp > LEFT_DEDUPE_MS) {
        leftAt.delete(channelId);
        return false;
    }

    return true;
}

function getOwnerId(channel: Partial<Channel>) {
    return channel.ownerId ?? (channel as any).owner_id;
}

function canLeave(channelId: string) {
    if (!ready || !hasSnapshot) return false;
    if (knownGroups.has(channelId)) return false;
    if (leaving.has(channelId)) return false;
    if (wasJustLeft(channelId)) return false;

    const failure = failed.get(channelId);
    if (failure && Date.now() < failure.nextAt) return false;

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

        failed.delete(channelId);
        leftAt.set(channelId, Date.now());
        logger.info(`Left group DM ${channelId}`);
    } catch (e: any) {
        // 404 = already gone / already left, nothing to retry.
        if (e?.status === 404) {
            failed.delete(channelId);
            leftAt.set(channelId, Date.now());
            return;
        }

        const attempts = (failed.get(channelId)?.attempts ?? 0) + 1;
        const delay = Math.min(MAX_RETRY_DELAY_MS, 5_000 * 2 ** (attempts - 1));
        failed.set(channelId, { attempts, nextAt: Date.now() + delay });
        logger.error(`Failed to leave group DM ${channelId} (attempt ${attempts}, retrying in ${Math.round(delay / 1000)}s)`, e);
    } finally {
        leaving.delete(channelId);
    }
}

/**
 * Scans immediately, then keeps scanning every 100 ms for a few seconds.
 *
 * Group invites show up in the gateway before the channel store is always up to date,
 * so a single immediate scan is not enough. This gets the group left in well under a
 * second instead of waiting for the next 3 s safety scan.
 */
function scanSoon() {
    burstUntil = Date.now() + BURST_DURATION_MS;

    if (burstTimer != null) return;

    burstTimer = setInterval(() => {
        scanForNewGroups();

        if (Date.now() > burstUntil) {
            if (burstTimer != null) clearInterval(burstTimer);
            burstTimer = undefined;
        }
    }, BURST_INTERVAL_MS);

    scanForNewGroups();
}

/**
 * Leaves a group DM if it is new.
 *
 * Accepts a channel object (from a gateway event) or a channel id. Existing groups,
 * groups you created (when keepOwnGroups is on) and groups that are already being left
 * are ignored.
 */
function maybeLeaveGroup(input: Partial<Channel> | string | undefined) {
    if (!input) return;

    let channel: Partial<Channel> | undefined;

    if (typeof input === "string") {
        channel = ChannelStore.getChannel(input);

        // The gateway event arrived before the channel was added to the store.
        // Leave right away only when we do not need to check the owner; otherwise the
        // fast burst scan will leave it a few milliseconds later, once the channel is
        // in the store and the keepOwnGroups check can run.
        if (!channel) {
            if (!settings.store.keepOwnGroups && canLeave(input)) void leaveGroup(input);
            else scanSoon();
            return;
        }
    } else {
        channel = input;
    }

    if (!channel?.id || channel.type !== ChannelType.GROUP_DM) return;
    if (!canLeave(channel.id)) return;

    if (settings.store.keepOwnGroups) {
        const me = currentUserId();
        // If we do not know who we are yet, wait for a later scan.
        if (!me) return;

        if (getOwnerId(channel) === me) {
            // Remember it so the periodic scan stops checking it.
            knownGroups.add(channel.id);
            return;
        }
    }

    void leaveGroup(channel.id);
}

/**
 * Scans the private channel store for group DMs that appeared without a gateway event
 * we could catch (group invite, reconnection, missed CHANNEL_CREATE...).
 *
 * This is the safety net that makes leaving reliable: as soon as a group is visible in
 * the client, it is in this store, so it will be left even if no event fired.
 */
function scanForNewGroups() {
    if (!ready || !hasSnapshot) return;

    for (const channel of collectGroupChannels())
        maybeLeaveGroup(channel);
}

export default definePlugin({
    name: "AntiGroupDMs",
    description: "Automatically leaves group DMs you get added to, without sending the \"left the group\" message",
    tags: ["Friends", "Utility"],
    authors: [Devs.aznoham],
    enabledByDefault: true,
    settings,

    flux: {
        CHANNEL_CREATE(payload: any) {
            scanSoon();
            maybeLeaveGroup(payload?.channel ?? payload ?? undefined);
        },
        CHANNEL_RECIPIENT_ADD(payload: any) {
            // Fires for the other members too, so only the channel id is trusted here.
            scanSoon();
            maybeLeaveGroup(payload?.channel ?? payload?.channelId ?? payload?.channel_id);
        },
        CONNECTION_OPEN() {
            // Only the first connection of the session defines what "existing" means.
            // On later reconnects we must NOT snapshot, otherwise a group you were
            // invited to while offline would be considered pre-existing and never left.
            if (!sawInitialConnection) {
                sawInitialConnection = true;
                snapshotExistingGroups();
            }

            ready = true;
            scanSoon();
        }
    },

    start() {
        // Safety net: if CONNECTION_OPEN already fired before the plugin started, or if
        // it fired before the channel store was fully populated, take the snapshot now.
        startTimeout = setTimeout(() => {
            sawInitialConnection = true;
            snapshotExistingGroups();
            ready = true;
            logger.info(`Watching for new group DMs (${knownGroups.size} existing group(s) ignored)`);
            scanSoon();
        }, 5000);

        scanTimer = setInterval(scanForNewGroups, SCAN_INTERVAL_MS);
    },

    stop() {
        if (startTimeout != null) {
            clearTimeout(startTimeout);
            startTimeout = undefined;
        }

        if (scanTimer != null) {
            clearInterval(scanTimer);
            scanTimer = undefined;
        }

        if (burstTimer != null) {
            clearInterval(burstTimer);
            burstTimer = undefined;
        }

        ready = false;
    }
});
