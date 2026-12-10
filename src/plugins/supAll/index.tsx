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

import { ApplicationCommandInputType } from "@api/Commands";
import * as DataStore from "@api/DataStore";
import { TextButton } from "@components/Button";
import { Paragraph } from "@components/Paragraph";
import type { Channel, Message, ModalAction, RenderModalProps } from "@redtiger/discord-types";
import { ChannelType } from "@redtiger/discord-types/enums";
import { Devs } from "@utils/constants";
import { copyWithToast } from "@utils/discord";
import { Logger } from "@utils/Logger";
import definePlugin from "@utils/types";
import { saveFile } from "@utils/web";
import { ChannelStore, Checkbox, GuildStore, IconUtils, Modal, openModal, React, RelationshipStore, RestAPI, showToast, TextInput, UserStore } from "@webpack/common";
import type { CSSProperties, Dispatch, ReactNode, SetStateAction } from "react";

const logger = new Logger("SupAll");

const PAGE_SIZE = 100;
const SEARCH_PAGE_SIZE = 25;
const MAX_PAGES_PER_TARGET = 2000;
const MAX_LOG_ENTRIES = 25_000;
const DELETE_PACING_MS = 40;

type TargetKind = "guild" | "dm" | "group";
type PurgeStatus = "ok" | "index" | "forbidden" | "gone" | "cancelled";
type CategoryKey = "guilds" | "friends" | "groups" | "blocked";
type RelationshipBadge = "Bloqué" | "Ignoré" | "Bloqué · Ignoré";

interface Target {
    kind: TargetKind;
    id: string;
    /** Display name (server name, global name or group name). */
    name: string;
    /** Secondary line: @username for users, member list for groups. */
    subtitle?: string;
    badge?: RelationshipBadge;
    iconUrl?: string;
    initials: string;
    /** Lowercased text used by the filter box. */
    search: string;
}

interface MessageMeta {
    id: string;
    channelId: string;
    timestamp?: string;
    content: string;
    attachments: string[];
}

interface Hooks {
    isCancelled(): boolean;
    onDeleted(target: Target, meta: MessageMeta): void;
    onMissing(target: Target, meta: MessageMeta): void;
    onForbidden(target: Target, meta: MessageMeta): void;
    onError(target: Target, meta: MessageMeta | undefined, error: unknown): void;
    /** Guild search reports how many messages match, used for the ETA. */
    onTargetTotal?(target: Target, total: number): void;
}

interface TargetReport {
    targetId: string;
    kind: TargetKind;
    name: string;
    status: "ok" | "index" | "forbidden" | "gone" | "error" | "cancelled";
    note?: string;
    deleted: number;
    attachments: number;
    missing: number;
    forbidden: number;
    errors: number;
}

interface DeletedEntry {
    kind: TargetKind;
    targetName: string;
    channelName?: string;
    messageId: string;
    timestamp?: string;
    content: string;
    attachments: string[];
}

interface JobStats {
    deleted: number;
    attachments: number;
    missing: number;
    forbidden: number;
    errors: number;
    index: number;
}

interface JobSelections {
    total: number;
    guilds: number;
    friends: number;
    groups: number;
    blocked: number;
}

interface PurgeJob {
    startedAt: number;
    finishedAt?: number;
    running: boolean;
    cancelRequested: boolean;
    targets: Target[];
    authorId: string;
    me: { id: string; username?: string; globalName?: string; };
    selections: JobSelections;
    stats: JobStats;
    progress: { targetIndex: number; targetCount: number; targetName: string; };
    report: string;
    deletedLog: DeletedEntry[];
    failures: string[];
    targetReports: Map<string, TargetReport>;
    /** Number of messages to delete per target, discovered during the analysis phase. */
    targetTotals: Map<string, number>;
    /** "analyzing" = counting messages, "deleting" = purging them. */
    phase: "analyzing" | "deleting";
    analysis: { targetIndex: number; targetCount: number; targetName: string; messages: number; };
    /** When the deletion phase actually started (used for the measured speed). */
    deletionStartedAt: number;
    skippedLog: number;
    lastNotify: number;
    listeners: Set<() => void>;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const ellipsis: CSSProperties = {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    maxWidth: "100%"
};

/** Job kept alive outside React so the modal can be closed and reopened. */
let activeJob: PurgeJob | null = null;
let lastFinishedJob: PurgeJob | null = null;

/** Session cache: number of your messages per target id (server / DM / group). */
const countCache = new Map<string, number>();
/** Targets already being counted, so two tabs never request the same count twice. */
const countInFlight = new Set<string>();
/** How many targets are counted at the same time in the selection panel. */
const COUNT_CONCURRENCY = 2;

/** Minimal hooks needed by the counting helpers. */
function countHooks(isCancelled: () => boolean): Hooks {
    const noop = () => { };
    return {
        isCancelled,
        onDeleted: noop,
        onMissing: noop,
        onForbidden: noop,
        onError: noop
    };
}

/**
 * Counts how many messages you sent in a server / DM / group.
 * The result is cached for the session so switching tabs stays instant.
 */
async function countTargetMessages(target: Target, authorId: string, isCancelled: () => boolean): Promise<number | null> {
    const cached = countCache.get(target.id);
    if (cached != null) return cached;

    const hooks = countHooks(isCancelled);
    const total = target.kind === "guild"
        ? await countGuildMessages(target, authorId, hooks)
        : await countDmMessages(target, authorId, hooks);

    if (total != null) countCache.set(target.id, total);

    return total;
}

/**
 * Conversations the user never wants SupAll to touch. They stay selected-out even
 * when "Tout sélectionner" is used, and are skipped defensively when a job starts.
 */
const PROTECTED_KEY = "RedTiger_supAllProtectedTargets";
let protectedTargetIds = new Set<string>();
let protectedLoaded = false;

async function loadProtectedTargets() {
    if (protectedLoaded) return protectedTargetIds;

    try {
        const stored = await DataStore.get<string[]>(PROTECTED_KEY);
        if (Array.isArray(stored)) protectedTargetIds = new Set(stored.filter(id => typeof id === "string"));
    } catch (e) {
        logger.warn("SupAll: could not load protected conversations", e);
    }

    protectedLoaded = true;
    return protectedTargetIds;
}

async function saveProtectedTargets(ids: Set<string>) {
    protectedTargetIds = ids;

    try {
        await DataStore.set(PROTECTED_KEY, [...ids]);
    } catch (e) {
        logger.warn("SupAll: could not save protected conversations", e);
    }
}

function notifyJob(job: PurgeJob, force = false) {
    const now = Date.now();
    if (!force && now - job.lastNotify < 250) return;

    job.lastNotify = now;

    for (const listener of job.listeners) listener();
}

/** Conservative per-message delay used before we measured the real deletion speed. */
const DEFAULT_DELETE_MS = 250;

function knownTotals(job: PurgeJob) {
    let messages = 0;
    let unknownTargets = 0;
    let analyzedTargets = 0;

    for (const target of job.targets) {
        const total = job.targetTotals.get(target.id);

        if (total == null) {
            unknownTargets++;
        } else {
            messages += total;
            analyzedTargets++;
        }
    }

    return { messages, unknownTargets, analyzedTargets };
}

/**
 * Returns the estimated time left until everything is deleted.
 *
 * During the analysis phase we only have a provisional value based on the messages
 * already counted. During deletion, the real measured speed is used together with the
 * exact number of messages found during the analysis.
 */
function estimateRemaining(job: PurgeJob): number | null {
    const { messages, unknownTargets, analyzedTargets } = knownTotals(job);

    if (analyzedTargets === 0) return null;

    const average = messages / analyzedTargets;
    const estimatedTotalMessages = messages + unknownTargets * average;

    if (job.phase === "analyzing") {
        return estimatedTotalMessages * DEFAULT_DELETE_MS;
    }

    let remainingMessages = 0;

    for (const target of job.targets) {
        const total = job.targetTotals.get(target.id);
        const entry = job.targetReports.get(target.id);

        // This target was skipped or aborted: nothing left to process for it.
        if (entry && (entry.status === "forbidden" || entry.status === "gone" || entry.status === "error" || entry.status === "index"))
            continue;

        if (total == null) {
            remainingMessages += average;
            continue;
        }

        const processed = entry
            ? entry.deleted + entry.missing + entry.forbidden + entry.errors
            : 0;

        remainingMessages += Math.max(0, total - processed);
    }

    const elapsedDeletion = Math.max(1, (job.finishedAt ?? Date.now()) - job.deletionStartedAt);
    const processedTotal = job.stats.deleted + job.stats.missing + job.stats.forbidden + job.stats.errors;
    const speed = processedTotal >= 3
        ? processedTotal / elapsedDeletion
        : 1 / DEFAULT_DELETE_MS;

    return remainingMessages / speed;
}

function safe<T>(action: () => T, fallback: T): T {
    try {
        return action();
    } catch (e) {
        logger.warn("SupAll: store access failed", e);
        return fallback;
    }
}

function getUserName(userId?: string) {
    if (!userId) return "Inconnu";
    const user = safe(() => UserStore.getUser(userId), undefined);
    return user?.globalName || user?.username || "Inconnu";
}

function getInitials(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return "?";
    return trimmed.slice(0, 2).toUpperCase();
}

function getRelationshipBadge(userId: string): RelationshipBadge | undefined {
    try {
        const blocked = RelationshipStore.isBlocked?.(userId);
        const ignored = RelationshipStore.isIgnored?.(userId);

        if (blocked && ignored) return "Bloqué · Ignoré";
        if (blocked) return "Bloqué";
        if (ignored) return "Ignoré";
    } catch {
        // The relationship store may not be ready yet.
    }

    return undefined;
}

function getBlockedOrIgnoredIds(): string[] {
    const ids = new Set<string>();

    try {
        for (const id of RelationshipStore.getBlockedIDs?.() ?? []) ids.add(id);
    } catch { /* ignore */ }

    try {
        for (const id of RelationshipStore.getIgnoredIDs?.() ?? []) ids.add(id);
    } catch { /* ignore */ }

    return [...ids];
}

function getGuildTargets(): Target[] {
    return safe(() => Object.values(GuildStore.getGuilds())
        .filter(guild => guild?.id && guild.name)
        .map(guild => {
            let iconUrl: string | undefined;
            try {
                if (guild.icon) iconUrl = IconUtils.getGuildIconURL({ id: guild.id, icon: guild.icon, size: 64 });
            } catch { /* ignore */ }

            return {
                kind: "guild" as const,
                id: guild.id,
                name: guild.name,
                iconUrl,
                initials: getInitials(guild.name),
                search: `${guild.name} ${guild.id}`.toLowerCase()
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "fr")), []);
}

function getPrivateChannels(): Channel[] {
    try {
        const getMutable = ChannelStore.getMutablePrivateChannels;
        if (typeof getMutable === "function") {
            const record = getMutable.call(ChannelStore);
            if (record) return Object.values(record);
        }
    } catch (e) {
        logger.warn("getMutablePrivateChannels failed, falling back to getSortedPrivateChannels", e);
    }

    return safe(() => ChannelStore.getSortedPrivateChannels(), []);
}

function buildUserTarget(channelId: string, userId: string, badge?: RelationshipBadge): Target {
    const user = safe(() => UserStore.getUser(userId), undefined);
    const username = user?.username;
    const name = user?.globalName || username || "Inconnu";

    let iconUrl: string | undefined;
    try {
        iconUrl = user
            ? (user.getAvatarURL?.(null, 64) || IconUtils.getUserAvatarURL(user, false, 64))
            : IconUtils.getDefaultAvatarURL(userId);
    } catch {
        iconUrl = undefined;
    }

    return {
        kind: "dm",
        id: channelId,
        name,
        subtitle: username ? `@${username}` : undefined,
        badge,
        iconUrl,
        initials: getInitials(name),
        search: `${name} ${username ?? ""} ${badge ?? ""} ${channelId}`.toLowerCase()
    };
}

function getGroupMembers(channel: Channel) {
    const me = safe(() => UserStore.getCurrentUser()?.id, undefined);
    return (channel.recipients ?? [])
        .filter(userId => userId !== me)
        .map(getUserName)
        .filter(Boolean);
}

function buildGroupTarget(channel: Channel): Target {
    const members = getGroupMembers(channel);
    const name = channel.name || members.join(", ") || "Groupe";
    const subtitle = channel.name ? members.join(", ") : undefined;

    let iconUrl: string | undefined;
    try {
        if (channel.icon) iconUrl = IconUtils.getChannelIconURL({ id: channel.id, icon: channel.icon, size: 64 });
    } catch {
        iconUrl = undefined;
    }

    return {
        kind: "group",
        id: channel.id,
        name,
        subtitle: subtitle || undefined,
        iconUrl,
        initials: getInitials(name),
        search: `${name} ${subtitle ?? ""} ${channel.id}`.toLowerCase()
    };
}

function buildTargetLists() {
    const guilds = getGuildTargets();
    const channels = getPrivateChannels();
    const friends: Target[] = [];
    const groups: Target[] = [];
    const blocked: Target[] = [];
    const seenDmUsers = new Set<string>();

    for (const channel of channels) {
        if (!channel?.id) continue;

        if (channel.type === ChannelType.GROUP_DM) {
            groups.push(buildGroupTarget(channel));
            continue;
        }

        if (channel.type !== ChannelType.DM) continue;

        const userId = channel.recipients?.[0];
        if (!userId) continue;

        seenDmUsers.add(userId);
        const badge = getRelationshipBadge(userId);
        const target = buildUserTarget(channel.id, userId, badge);

        if (badge) blocked.push(target);
        else friends.push(target);
    }

    // Blocked/ignored users can be hidden from the normal DM list. Add them back
    // when the client still knows their DM channel id, so their conversation can be purged.
    for (const userId of getBlockedOrIgnoredIds()) {
        if (seenDmUsers.has(userId)) continue;

        const channelId = safe(() => ChannelStore.getDMFromUserId(userId), undefined);
        if (!channelId) continue;

        seenDmUsers.add(userId);
        blocked.push(buildUserTarget(channelId, userId, getRelationshipBadge(userId) ?? "Bloqué"));
    }

    const byName = (a: Target, b: Target) => a.name.localeCompare(b.name, "fr");
    friends.sort(byName);
    blocked.sort(byName);
    groups.sort(byName);

    return { guilds, friends, blocked, groups };
}

function compareSnowflakes(a: string, b: string) {
    try {
        const left = BigInt(a);
        const right = BigInt(b);
        return left < right ? -1 : left > right ? 1 : 0;
    } catch {
        return a.localeCompare(b);
    }
}

function flattenSearchResults(body: any): Message[] {
    if (!Array.isArray(body?.messages)) return [];
    return body.messages
        .flatMap((hit: any) => Array.isArray(hit) ? hit : [hit])
        .filter(Boolean);
}

function describeMessage(message: any, fallbackChannelId: string): MessageMeta {
    const attachments = Array.isArray(message?.attachments) ? message.attachments : [];

    return {
        id: String(message?.id ?? ""),
        channelId: String(message?.channel_id ?? fallbackChannelId),
        timestamp: message?.timestamp ? String(message.timestamp) : undefined,
        content: typeof message?.content === "string" ? message.content : "",
        attachments: attachments
            .map((attachment: any) => attachment?.filename || attachment?.url)
            .filter((name: unknown): name is string => typeof name === "string" && name.length > 0)
    };
}

function errorMessage(error: any) {
    const body = error?.body;
    if (typeof body?.message === "string") return body.message;
    if (typeof error?.message === "string") return error.message;
    return String(error);
}

function retryAfterMs(error: any) {
    const raw = error?.body?.retry_after
        ?? error?.headers?.["retry-after"]
        ?? error?.headers?.["Retry-After"];

    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(65_000, seconds * 1000 + 400);
    return 1500;
}

class CancelledError extends Error {
    constructor() {
        super("Cancelled");
    }
}

class PurgeError extends Error {
    constructor(public code: "index" | "forbidden" | "gone", message: string) {
        super(message);
    }
}

async function restGet(url: string, query: Record<string, any>, hooks: Hooks) {
    let attempt = 0;

    while (true) {
        if (hooks.isCancelled()) throw new CancelledError();

        try {
            const res = await RestAPI.get({ url, query, retries: 0 });
            const status = Number(res?.status);

            if (res && typeof res === "object" && (res.ok === false || status >= 400)) {
                throw Object.assign(new Error(`Request failed (${res.status})`), {
                    status: res.status,
                    body: res.body
                });
            }

            return res;
        } catch (e: any) {
            if (e instanceof CancelledError) throw e;

            const status = Number(e?.status);
            attempt++;

            if (status === 429) {
                await sleep(retryAfterMs(e));
                continue;
            }

            if (status == null || status >= 500) {
                if (attempt > 5) throw e;
                await sleep(Math.min(8_000, 700 * 2 ** (attempt - 1)));
                continue;
            }

            throw e;
        }
    }
}

async function searchGuildPage(guildId: string, authorId: string, maxId: string | undefined, hooks: Hooks) {
    let indexAttempt = 0;
    let networkAttempt = 0;

    while (true) {
        if (hooks.isCancelled()) throw new CancelledError();

        try {
            const res = await RestAPI.get({
                url: `/guilds/${guildId}/messages/search`,
                query: {
                    author_id: authorId,
                    include_nsfw: true,
                    limit: SEARCH_PAGE_SIZE,
                    sort_by: "timestamp",
                    sort_order: "desc",
                    ...(maxId ? { max_id: maxId } : {})
                },
                retries: 0
            });

            const body = res?.body;
            const responseStatus = Number(res?.status);

            if (res && typeof res === "object" && (res.ok === false || responseStatus >= 400)) {
                throw Object.assign(new Error(`Search failed (${res.status})`), {
                    status: res.status,
                    body: res.body
                });
            }

            // 110000 = the guild is still being indexed, retry later
            if (body?.code === 110000 || (!Array.isArray(body?.messages) && body?.retry_after != null)) {
                indexAttempt++;
                if (indexAttempt > 6) throw new PurgeError("index", "Index de recherche indisponible");

                const retryAfter = Math.min(10, Math.max(1, Number(body.retry_after) || 2));
                await sleep(retryAfter * 1000);
                continue;
            }

            return body;
        } catch (e: any) {
            if (e instanceof CancelledError || e instanceof PurgeError) throw e;

            const status = Number(e?.status);

            if (status === 429) {
                await sleep(retryAfterMs(e));
                continue;
            }

            if (status === 403) throw new PurgeError("forbidden", "Recherche refusée (403)");
            if (status === 404) throw new PurgeError("gone", "Serveur introuvable (404)");

            if (status == null || status >= 500) {
                networkAttempt++;
                if (networkAttempt > 5) throw e;
                await sleep(Math.min(8_000, 700 * 2 ** (networkAttempt - 1)));
                continue;
            }

            throw e;
        }
    }
}

async function deleteMessage(target: Target, channelId: string, message: any, hooks: Hooks) {
    const meta = describeMessage(message, channelId);

    for (let attempt = 1; attempt <= 8; attempt++) {
        if (hooks.isCancelled()) return "cancelled" as const;

        try {
            const res = await RestAPI.del({
                url: `/channels/${channelId}/messages/${meta.id}`,
                retries: 0
            });
            const status = Number(res?.status);

            if (res && typeof res === "object" && (res.ok === false || status >= 400)) {
                throw Object.assign(new Error(`Delete failed (${res.status})`), {
                    status: res.status,
                    body: res.body
                });
            }

            hooks.onDeleted(target, meta);
            return "deleted" as const;
        } catch (e: any) {
            const status = Number(e?.status);

            // Already deleted (or message no longer exists)
            if (status === 404) {
                hooks.onMissing(target, meta);
                return "missing" as const;
            }

            // Missing permission, timed out account, channel locked, ...
            if (status === 403) {
                hooks.onForbidden(target, meta);
                return "forbidden" as const;
            }

            if (status === 429) {
                await sleep(retryAfterMs(e));
                continue;
            }

            if (status == null || status >= 500) {
                if (attempt >= 4) {
                    hooks.onError(target, meta, e);
                    return "failed" as const;
                }

                await sleep(Math.min(8_000, 700 * 2 ** (attempt - 1)));
                continue;
            }

            hooks.onError(target, meta, e);
            return "failed" as const;
        }
    }

    hooks.onError(target, meta, new Error("Nombre maximal de tentatives atteint"));
    return "failed" as const;
}

async function purgeGuild(target: Target, authorId: string, hooks: Hooks): Promise<PurgeStatus> {
    let maxId: string | undefined;
    const seen = new Set<string>();

    for (let page = 0; page < MAX_PAGES_PER_TARGET; page++) {
        if (hooks.isCancelled()) return "cancelled";

        let body: any;
        try {
            body = await searchGuildPage(target.id, authorId, maxId, hooks);
        } catch (e) {
            if (e instanceof CancelledError) return "cancelled";
            if (e instanceof PurgeError) return e.code;
            throw e;
        }

        const total = Number(body?.total_results);
        if (Number.isFinite(total) && total >= 0) hooks.onTargetTotal?.(target, total);

        const messages = flattenSearchResults(body)
            .filter(message => message?.id && message?.author?.id === authorId && !seen.has(message.id))
            .sort((a, b) => compareSnowflakes(b.id, a.id));

        if (messages.length === 0) return "ok";

        for (const message of messages) {
            if (hooks.isCancelled()) return "cancelled";
            seen.add(message.id);

            const outcome = await deleteMessage(target, message.channel_id ?? target.id, message, hooks);
            if (outcome === "cancelled") return "cancelled";
            if (DELETE_PACING_MS) await sleep(DELETE_PACING_MS);
        }

        const nextMaxId = messages[messages.length - 1]?.id;
        if (!nextMaxId || nextMaxId === maxId) return "ok";
        if (maxId && compareSnowflakes(nextMaxId, maxId) >= 0) return "ok";

        maxId = nextMaxId;
    }

    return "ok";
}

async function purgeDm(target: Target, authorId: string, hooks: Hooks): Promise<PurgeStatus> {
    let before: string | undefined;

    for (let page = 0; page < MAX_PAGES_PER_TARGET; page++) {
        if (hooks.isCancelled()) return "cancelled";

        let res: any;
        try {
            res = await restGet(`/channels/${target.id}/messages`, {
                limit: PAGE_SIZE,
                ...(before ? { before } : {})
            }, hooks);
        } catch (e) {
            if (e instanceof CancelledError) return "cancelled";
            if (Number((e as any)?.status) === 403) return "forbidden";
            if (Number((e as any)?.status) === 404) return "gone";
            throw e;
        }

        const messages: Message[] = Array.isArray(res?.body) ? res.body : [];
        if (messages.length === 0) return "ok";

        for (const message of messages) {
            if (hooks.isCancelled()) return "cancelled";

            if (message.author?.id === authorId) {
                const outcome = await deleteMessage(target, target.id, message, hooks);
                if (outcome === "cancelled") return "cancelled";
                if (DELETE_PACING_MS) await sleep(DELETE_PACING_MS);
            }
        }

        if (messages.length < PAGE_SIZE) return "ok";

        const nextBefore = messages[messages.length - 1]?.id;
        if (!nextBefore || nextBefore === before) return "ok";

        before = nextBefore;
    }

    return "ok";
}

async function countGuildMessages(target: Target, authorId: string, hooks: Hooks): Promise<number | null> {
    try {
        const body = await searchGuildPage(target.id, authorId, undefined, hooks);
        const total = Number(body?.total_results);
        return Number.isFinite(total) && total >= 0 ? total : null;
    } catch (e) {
        if (e instanceof CancelledError) throw e;

        // Missing access or server gone: the deletion phase will report it properly.
        logger.warn(`SupAll: could not analyse guild ${target.name}`, e);
        return null;
    }
}

async function countDmMessages(
    target: Target,
    authorId: string,
    hooks: Hooks,
    onPageFound?: (count: number) => void
): Promise<number | null> {
    let before: string | undefined;
    let count = 0;

    for (let page = 0; page < MAX_PAGES_PER_TARGET; page++) {
        if (hooks.isCancelled()) throw new CancelledError();

        let res: any;
        try {
            res = await restGet(`/channels/${target.id}/messages`, {
                limit: PAGE_SIZE,
                ...(before ? { before } : {})
            }, hooks);
        } catch (e) {
            if (e instanceof CancelledError) throw e;

            const status = Number((e as any)?.status);
            if (status === 403 || status === 404) return null;

            logger.warn(`SupAll: could not analyse conversation ${target.name}`, e);
            return null;
        }

        const messages: Message[] = Array.isArray(res?.body) ? res.body : [];
        if (messages.length === 0) break;

        const found = messages.filter(message => message.author?.id === authorId).length;
        if (found > 0) {
            count += found;
            onPageFound?.(found);
        }

        if (messages.length < PAGE_SIZE) break;

        const nextBefore = messages[messages.length - 1]?.id;
        if (!nextBefore || nextBefore === before) break;

        before = nextBefore;
    }

    return count;
}

function formatDuration(ms: number) {
    const totalSeconds = Math.max(0, Math.round(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) return `${hours} h ${minutes} min`;
    return minutes > 0 ? `${minutes} min ${seconds} s` : `${seconds} s`;
}

function formatTimestamp(value?: string) {
    if (!value) return "date inconnue";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString("fr-FR");
}

function snippet(text: string) {
    const normalized = text.replace(/\s+/g, " ").trim();
    return normalized.length > 140 ? `${normalized.slice(0, 140)}…` : normalized;
}

function channelName(channelId: string) {
    return safe(() => ChannelStore.getChannel(channelId)?.name || undefined, undefined);
}

function kindLabel(kind: TargetKind) {
    return kind === "guild" ? "Serveur" : kind === "group" ? "Groupe" : "MP";
}

function targetLabel(target: Target) {
    return `${kindLabel(target.kind)} « ${target.name} » (${target.id})`;
}

function ensureTargetReport(job: PurgeJob, target: Target) {
    let entry = job.targetReports.get(target.id);

    if (!entry) {
        entry = {
            targetId: target.id,
            kind: target.kind,
            name: target.name,
            status: "ok",
            deleted: 0,
            attachments: 0,
            missing: 0,
            forbidden: 0,
            errors: 0
        };
        job.targetReports.set(target.id, entry);
    }

    return entry;
}

function buildReport(job: PurgeJob) {
    const lines: string[] = [];
    const elapsedMs = (job.finishedAt ?? Date.now()) - job.startedAt;
    const { selections, stats } = job;

    lines.push("Rapport SupAll");
    lines.push(`Date : ${new Date(job.startedAt).toLocaleString("fr-FR")}`);
    lines.push(`Durée : ${formatDuration(elapsedMs)}`);
    lines.push(`Compte : ${job.me.globalName || job.me.username || "?"} (${job.me.username ?? "?"}) — ${job.me.id}`);
    lines.push(`Cibles sélectionnées : ${selections.total} (${selections.guilds} serveur(s), ${selections.friends} MP, ${selections.groups} groupe(s), ${selections.blocked} bloqué(s)/ignoré(s))`);

    if (job.targets.length > 0) {
        lines.push("Liste des cibles :");
        for (const target of job.targets) lines.push(`- ${targetLabel(target)}`);
    }

    const { messages: analysedMessages, unknownTargets } = knownTotals(job);
    lines.push(`Messages détectés lors de l'analyse : ${analysedMessages}${unknownTargets > 0 ? ` (+ ${unknownTargets} cible(s) non analysée(s))` : ""}`);

    lines.push("");
    lines.push("Résumé");
    lines.push(`- Messages supprimés : ${stats.deleted}`);
    lines.push(`- Images / fichiers supprimés avec les messages : ${stats.attachments}`);
    lines.push(`- Messages déjà absents (404) : ${stats.missing}`);
    lines.push(`- Messages non autorisés (403) : ${stats.forbidden}`);
    lines.push(`- Erreurs : ${stats.errors}`);
    lines.push(`- Cibles avec index de recherche indisponible : ${stats.index}`);
    lines.push(`- Arrêté par l'utilisateur : ${job.cancelRequested ? "oui" : "non"}`);

    if (job.phase === "analyzing" && job.cancelRequested)
        lines.push("- Analyse interrompue : aucun message supprimé");

    const rows = [...job.targetReports.values()]
        .filter(entry => entry.deleted || entry.missing || entry.forbidden || entry.errors || entry.note)
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, "fr"));

    if (rows.length > 0) {
        lines.push("");
        lines.push("Détail par cible");

        for (const entry of rows) {
            const parts = [`${entry.deleted} supprimé(s)`];
            if (entry.attachments) parts.push(`${entry.attachments} fichier(s)`);
            if (entry.missing) parts.push(`${entry.missing} déjà absent(s)`);
            if (entry.forbidden) parts.push(`${entry.forbidden} non autorisé(s)`);
            if (entry.errors) parts.push(`${entry.errors} erreur(s)`);
            if (entry.note) parts.push(entry.note);

            lines.push(`[${kindLabel(entry.kind)}] ${entry.name} (${entry.targetId}) : ${parts.join(", ")}`);
        }
    }

    if (job.deletedLog.length > 0) {
        lines.push("");
        lines.push(`Messages supprimés (${job.deletedLog.length}${job.skippedLog > 0 ? ` sur ${stats.deleted}, rapport limité aux ${MAX_LOG_ENTRIES} premiers` : ""})`);

        for (const entry of job.deletedLog) {
            const where = entry.channelName ? `${entry.targetName} > #${entry.channelName}` : entry.targetName;
            const files = entry.attachments.length > 0
                ? ` [${entry.attachments.length} fichier(s) : ${entry.attachments.join(", ")}]`
                : "";
            const content = entry.content ? `« ${entry.content} »` : "(sans texte)";

            lines.push(`${formatTimestamp(entry.timestamp)} | ${kindLabel(entry.kind)} ${where} | ${entry.messageId} | ${content}${files}`);
        }
    }

    if (job.failures.length > 0) {
        lines.push("");
        lines.push("Problèmes rencontrés");
        lines.push(...job.failures);
    }

    return lines.join("\n");
}

function startJob(targets: Target[], me: PurgeJob["me"], selections: JobSelections) {
    // Defensive guard: a protected conversation must never be purged, even if it
    // was somehow still part of the selection.
    const safeTargets = targets.filter(target => !protectedTargetIds.has(target.id));

    if (safeTargets.length !== targets.length) {
        logger.warn(`SupAll: skipped ${targets.length - safeTargets.length} protected conversation(s)`);
        selections = { ...selections, total: safeTargets.length };
    }

    const job: PurgeJob = {
        startedAt: Date.now(),
        running: true,
        cancelRequested: false,
        targets: safeTargets,
        authorId: me.id,
        me,
        selections,
        stats: { deleted: 0, attachments: 0, missing: 0, forbidden: 0, errors: 0, index: 0 },
        progress: { targetIndex: 0, targetCount: safeTargets.length, targetName: "" },
        report: "",
        deletedLog: [],
        failures: [],
        targetReports: new Map(),
        targetTotals: new Map(),
        phase: "analyzing",
        analysis: { targetIndex: 0, targetCount: safeTargets.length, targetName: "", messages: 0 },
        deletionStartedAt: 0,
        skippedLog: 0,
        lastNotify: 0,
        listeners: new Set()
    };

    activeJob = job;
    lastFinishedJob = null;

    return job;
}

function finishJob(job: PurgeJob) {
    job.progress.targetIndex = job.targets.length;
    job.progress.targetName = "";
    job.finishedAt = Date.now();
    job.running = false;
    job.report = buildReport(job);

    // The counts shown in the selection panel are now outdated: recount next time.
    for (const target of job.targets) countCache.delete(target.id);

    if (activeJob === job) activeJob = null;
    lastFinishedJob = job;
    notifyJob(job, true);

    showToast({
        text: job.phase === "analyzing"
            ? "SupAll : analyse arrêtée, aucun message supprimé."
            : `SupAll : ${job.stats.deleted} message(s) supprimé(s)`
                + (job.stats.attachments ? `, ${job.stats.attachments} fichier(s)` : "")
                + (job.stats.errors ? `, ${job.stats.errors} erreur(s)` : "")
                + " — tape /supall pour le rapport.",
        variant: job.stats.errors > 0 ? "critical" : job.phase === "analyzing" ? "default" : "success",
        position: "bottom"
    });
}

async function runJob(job: PurgeJob) {
    const pushFailure = (line: string) => {
        if (job.failures.length < MAX_LOG_ENTRIES) job.failures.push(line);
    };

    const hooks: Hooks = {
        isCancelled: () => job.cancelRequested,
        onDeleted(target, meta) {
            job.stats.deleted++;
            job.stats.attachments += meta.attachments.length;

            const entry = ensureTargetReport(job, target);
            entry.deleted++;
            entry.attachments += meta.attachments.length;

            if (job.deletedLog.length < MAX_LOG_ENTRIES) {
                job.deletedLog.push({
                    kind: target.kind,
                    targetName: target.name,
                    channelName: target.kind === "guild" ? channelName(meta.channelId) : undefined,
                    messageId: meta.id,
                    timestamp: meta.timestamp,
                    content: snippet(meta.content),
                    attachments: meta.attachments
                });
            } else {
                job.skippedLog++;
            }

            notifyJob(job);
        },
        onMissing(target) {
            job.stats.missing++;
            ensureTargetReport(job, target).missing++;
            notifyJob(job);
        },
        onForbidden(target, meta) {
            job.stats.forbidden++;

            const entry = ensureTargetReport(job, target);
            entry.forbidden++;
            pushFailure(`[non autorisé] ${targetLabel(target)} · message ${meta.id}${meta.content ? ` — ${snippet(meta.content)}` : ""}`);
            notifyJob(job);
        },
        onError(target, meta, error) {
            job.stats.errors++;

            const entry = ensureTargetReport(job, target);
            entry.errors++;
            pushFailure(`[erreur] ${targetLabel(target)} · message ${meta?.id ?? "?"} — ${errorMessage(error)}`);
            notifyJob(job);
        },
        onTargetTotal(target, total) {
            // The analysis phase is authoritative: never overwrite its count with a
            // decreasing total_results while messages are being deleted.
            if (!job.targetTotals.has(target.id)) {
                job.targetTotals.set(target.id, total);
                notifyJob(job, true);
            }
        }
    };

    // ── Analysis ─────────────────────────────────────────────────────────────
    // Count how many messages have to be deleted before touching anything, so the
    // panel can show a real estimate of the total remaining time.
    job.phase = "analyzing";
    job.analysis.targetIndex = 0;
    job.analysis.targetName = "";
    job.analysis.messages = 0;

    for (let index = 0; index < job.targets.length; index++) {
        if (job.cancelRequested) break;

        const target = job.targets[index];
        job.analysis.targetName = target.name;
        notifyJob(job, true);

        try {
            const total = target.kind === "guild"
                ? await countGuildMessages(target, job.authorId, hooks)
                : await countDmMessages(target, job.authorId, hooks, found => {
                    job.analysis.messages += found;
                    notifyJob(job, true);
                });

            if (total != null) {
                job.targetTotals.set(target.id, total);
                if (target.kind === "guild") job.analysis.messages += total;
            }
        } catch (e) {
            if (e instanceof CancelledError) break;
            logger.warn(`SupAll: analysis failed for ${target.name}`, e);
        }

        job.analysis.targetIndex = index + 1;
        notifyJob(job, true);
    }

    if (job.cancelRequested) {
        finishJob(job);
        return;
    }

    // ── Deletion ─────────────────────────────────────────────────────────────
    job.phase = "deleting";
    job.deletionStartedAt = Date.now();
    job.progress.targetIndex = 0;
    job.progress.targetName = "";
    notifyJob(job, true);

    for (let index = 0; index < job.targets.length; index++) {
        if (job.cancelRequested) break;

        const target = job.targets[index];
        job.progress.targetIndex = index;
        job.progress.targetName = target.name;
        notifyJob(job, true);

        const entry = ensureTargetReport(job, target);

        try {
            const status = target.kind === "guild"
                ? await purgeGuild(target, job.authorId, hooks)
                : await purgeDm(target, job.authorId, hooks);

            if (status === "cancelled") {
                entry.status = "cancelled";
                break;
            }

            if (status === "index") {
                job.stats.index++;
                entry.status = "index";
                entry.note = "Index de recherche pas encore prêt";
            } else if (status === "forbidden") {
                entry.status = "forbidden";
                entry.note = "Accès refusé";
            } else if (status === "gone") {
                entry.status = "gone";
                entry.note = "Conversation introuvable";
            } else {
                entry.status = "ok";
            }
        } catch (e) {
            if (job.cancelRequested) {
                entry.status = "cancelled";
                break;
            }

            job.stats.errors++;
            entry.status = "error";
            entry.note = errorMessage(e);
            pushFailure(`[erreur cible] ${targetLabel(target)} — ${errorMessage(e)}`);
        }

        notifyJob(job, true);
    }

    finishJob(job);
}

function TargetIcon({ target }: { target: Target; }) {
    const borderRadius = target.kind === "guild" ? 8 : "50%";

    if (target.iconUrl) {
        return (
            <img
                src={target.iconUrl}
                alt=""
                style={{
                    width: 32,
                    height: 32,
                    flex: "0 0 auto",
                    borderRadius,
                    objectFit: "cover",
                    background: "var(--background-modifier-accent)"
                }}
            />
        );
    }

    return (
        <div style={{
            width: 32,
            height: 32,
            flex: "0 0 auto",
            borderRadius,
            background: "var(--background-modifier-accent)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 11,
            fontWeight: 700,
            color: "var(--text-normal)"
        }}>
            {target.initials}
        </div>
    );
}

function TargetRow({ target, checked, onToggle, count, counting, locked, onToggleLock }: {
    target: Target;
    checked: boolean;
    onToggle(checked: boolean): void;
    count?: number | "error";
    counting: boolean;
    locked: boolean;
    onToggleLock(): void;
}) {
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
                <Checkbox
                    value={checked}
                    onChange={(_, value) => onToggle(value)}
                    size={20}
                    disabled={locked}
                >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, padding: "1px 0", opacity: locked ? 0.7 : 1 }}>
                        <TargetIcon target={target} />
                        <div style={{ minWidth: 0, lineHeight: 1.25, flex: 1 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                                <span style={{ ...ellipsis, fontWeight: 500 }}>{target.name}</span>
                                {target.badge && (
                                    <span style={{
                                        flex: "0 0 auto",
                                        padding: "0 5px",
                                        borderRadius: 6,
                                        fontSize: 10,
                                        fontWeight: 700,
                                        lineHeight: "16px",
                                        color: target.badge === "Ignoré" ? "var(--text-muted)" : "var(--status-danger)",
                                        background: target.badge === "Ignoré"
                                            ? "var(--background-modifier-accent)"
                                            : "color-mix(in srgb, var(--status-danger) 18%, transparent)"
                                    }}>
                                        {target.badge}
                                    </span>
                                )}
                                {locked && (
                                    <span style={{
                                        flex: "0 0 auto",
                                        padding: "0 5px",
                                        borderRadius: 6,
                                        fontSize: 10,
                                        fontWeight: 700,
                                        lineHeight: "16px",
                                        color: "var(--status-warning)",
                                        background: "color-mix(in srgb, var(--status-warning) 18%, transparent)"
                                    }}>
                                        Protégé
                                    </span>
                                )}
                                <span style={{ flex: 1 }} />
                                {counting ? (
                                    <span style={{
                                        flex: "0 0 auto",
                                        fontSize: 11,
                                        color: "var(--text-muted)",
                                        fontStyle: "italic"
                                    }}>
                                        comptage…
                                    </span>
                                ) : typeof count === "number" ? (
                                    <span
                                        title={`${count.toLocaleString("fr-FR")} de tes messages dans cette cible`}
                                        style={{
                                            flex: "0 0 auto",
                                            padding: "0 6px",
                                            borderRadius: 6,
                                            fontSize: 11,
                                            fontWeight: 600,
                                            lineHeight: "16px",
                                            color: count > 0 ? "var(--text-normal)" : "var(--text-muted)",
                                            background: count > 0
                                                ? "color-mix(in srgb, var(--brand-500) 18%, transparent)"
                                                : "var(--background-modifier-accent)"
                                        }}
                                    >
                                        {count.toLocaleString("fr-FR")} msg
                                    </span>
                                ) : count === "error" ? (
                                    <span
                                        title="Nombre de messages indisponible"
                                        style={{ flex: "0 0 auto", fontSize: 11, color: "var(--text-muted)" }}
                                    >
                                        ?
                                    </span>
                                ) : null}
                            </div>
                            {target.subtitle && (
                                <div style={{ ...ellipsis, fontSize: 12, fontWeight: 400, color: "var(--text-muted)" }}>
                                    {target.subtitle}
                                </div>
                            )}
                        </div>
                    </div>
                </Checkbox>
            </div>
            <TextButton
                variant="link"
                onClick={onToggleLock}
                title={locked
                    ? "Retirer la protection : cette conversation pourra à nouveau être sélectionnée"
                    : "Protéger : ne jamais supprimer les messages de cette conversation"}
                style={{
                    flex: "0 0 auto",
                    fontSize: 11,
                    padding: "2px 4px",
                    color: locked ? "var(--status-warning)" : "var(--text-muted)"
                }}
            >
                {locked ? "Déprotéger" : "Protéger"}
            </TextButton>
        </div>
    );
}

function SupAllModal(props: RenderModalProps) {
    const [selectedGuilds, setSelectedGuilds] = React.useState(() => new Set<string>());
    const [selectedFriends, setSelectedFriends] = React.useState(() => new Set<string>());
    const [selectedGroups, setSelectedGroups] = React.useState(() => new Set<string>());
    const [selectedBlocked, setSelectedBlocked] = React.useState(() => new Set<string>());
    const [filter, setFilter] = React.useState("");
    const [activeCategory, setActiveCategory] = React.useState<CategoryKey>("guilds");
    const [job, setJob] = React.useState<PurgeJob | null>(() => activeJob ?? lastFinishedJob);
    const [phase, setPhase] = React.useState<"select" | "confirm" | "running" | "done">(() => {
        if (activeJob) return "running";
        if (lastFinishedJob) return "done";
        return "select";
    });
    const [, forceRender] = React.useReducer((value: number) => value + 1, 0);

    /** Your message count per target, shown next to each name. */
    const [counts, setCounts] = React.useState<Map<string, number | "error">>(() => {
        const initial = new Map<string, number | "error">();
        for (const [id, value] of countCache) initial.set(id, value);
        return initial;
    });
    const [countingIds, setCountingIds] = React.useState<Set<string>>(() => new Set());
    /** Conversations the user protected: never selected, never purged. */
    const [lockedIds, setLockedIds] = React.useState<Set<string>>(() => new Set(protectedTargetIds));

    React.useEffect(() => {
        let alive = true;

        void loadProtectedTargets().then(ids => {
            if (alive) setLockedIds(new Set(ids));
        });

        return () => { alive = false; };
    }, []);

    const { guilds, friends, blocked, groups } = React.useMemo(() => buildTargetLists(), []);

    React.useEffect(() => {
        if (!job) return;

        const listener = () => forceRender();
        job.listeners.add(listener);

        return () => {
            job.listeners.delete(listener);
        };
    }, [job]);

    React.useEffect(() => {
        if (!job?.running) return;

        const timer = setInterval(() => forceRender(), 1000);
        return () => clearInterval(timer);
    }, [job]);

    React.useEffect(() => {
        if (phase === "running" && job && !job.running) setPhase("done");
    }, [job, phase]);

    const targets = [
        ...guilds.filter(target => selectedGuilds.has(target.id)),
        ...friends.filter(target => selectedFriends.has(target.id)),
        ...groups.filter(target => selectedGroups.has(target.id)),
        ...blocked.filter(target => selectedBlocked.has(target.id))
    ].filter(target => !lockedIds.has(target.id));

    const totalSelected = targets.length;

    function selectAll() {
        setSelectedGuilds(new Set(guilds.filter(target => !lockedIds.has(target.id)).map(target => target.id)));
        setSelectedFriends(new Set(friends.filter(target => !lockedIds.has(target.id)).map(target => target.id)));
        setSelectedGroups(new Set(groups.filter(target => !lockedIds.has(target.id)).map(target => target.id)));
        setSelectedBlocked(new Set(blocked.filter(target => !lockedIds.has(target.id)).map(target => target.id)));
    }

    function clearAll() {
        setSelectedGuilds(new Set());
        setSelectedFriends(new Set());
        setSelectedGroups(new Set());
        setSelectedBlocked(new Set());
    }

    function toggleLock(id: string) {
        const next = new Set(lockedIds);

        if (next.has(id)) {
            next.delete(id);
        } else {
            next.add(id);

            // Protecting a conversation immediately removes it from the selection.
            const remove = (previous: Set<string>) => {
                if (!previous.has(id)) return previous;
                const updated = new Set(previous);
                updated.delete(id);
                return updated;
            };

            setSelectedGuilds(remove);
            setSelectedFriends(remove);
            setSelectedGroups(remove);
            setSelectedBlocked(remove);
        }

        setLockedIds(next);
        protectedTargetIds = next;
        void saveProtectedTargets(next);
    }

    const categories = [
        { key: "guilds" as CategoryKey, label: "Serveurs", items: guilds, selected: selectedGuilds, setSelected: setSelectedGuilds },
        { key: "friends" as CategoryKey, label: "Amis (MP)", items: friends, selected: selectedFriends, setSelected: setSelectedFriends },
        { key: "groups" as CategoryKey, label: "Groupes", items: groups, selected: selectedGroups, setSelected: setSelectedGroups },
        ...(blocked.length > 0
            ? [{ key: "blocked" as CategoryKey, label: "Bloqués / ignorés", items: blocked, selected: selectedBlocked, setSelected: setSelectedBlocked }]
            : [])
    ];

    const active = categories.find(category => category.key === activeCategory) ?? categories[0];

    // Count, in the background, how many messages you sent in each target of the
    // selected tab. This is what lets you tell apart conversations at a glance.
    React.useEffect(() => {
        if (phase !== "select") return;

        const currentUser = UserStore.getCurrentUser();
        if (!currentUser) return;

        const authorId = currentUser.id;
        let cancelled = false;
        const started: string[] = [];
        const queue = active.items.filter(target => !countCache.has(target.id) && !countInFlight.has(target.id));

        if (queue.length === 0) return;

        let cursor = 0;

        const run = async () => {
            while (!cancelled) {
                const target = queue[cursor++];
                if (!target) return;

                countInFlight.add(target.id);
                started.push(target.id);
                setCountingIds(previous => {
                    if (previous.has(target.id)) return previous;
                    const next = new Set(previous);
                    next.add(target.id);
                    return next;
                });

                let value: number | "error" = "error";
                try {
                    const total = await countTargetMessages(target, authorId, () => cancelled);
                    if (total != null) value = total;
                } catch (e) {
                    if (!(e instanceof CancelledError)) {
                        logger.warn(`SupAll: could not count messages for ${target.name}`, e);
                    }
                } finally {
                    countInFlight.delete(target.id);
                }

                if (cancelled) return;

                setCounts(previous => {
                    const next = new Map(previous);
                    next.set(target.id, value);
                    return next;
                });
                setCountingIds(previous => {
                    const next = new Set(previous);
                    next.delete(target.id);
                    return next;
                });
            }
        };

        for (let i = 0; i < Math.min(COUNT_CONCURRENCY, queue.length); i++) void run();

        return () => {
            cancelled = true;

            if (started.length > 0) {
                setCountingIds(previous => {
                    const next = new Set(previous);
                    for (const id of started) next.delete(id);
                    return next;
                });
            }
        };
    }, [phase, activeCategory]);

    function renderActiveList() {
        const query = filter.trim().toLowerCase();
        const visible = query
            ? active.items.filter(target => target.search.includes(query))
            : active.items;
        const selectedCount = active.items.filter(target => active.selected.has(target.id)).length;
        const pendingCount = active.items.filter(target => countingIds.has(target.id)).length;
        let knownMessages = 0;
        let knownTargets = 0;

        for (const target of active.items) {
            const value = counts.get(target.id);
            if (typeof value === "number") {
                knownMessages += value;
                knownTargets++;
            }
        }

        return (
            <>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                    <span style={{ flex: 1, fontWeight: 600, whiteSpace: "nowrap" }}>
                        {active.label}{" "}
                        <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                            ({selectedCount}/{active.items.length})
                            {knownTargets > 0 ? ` · ${knownMessages.toLocaleString("fr-FR")} msg` : ""}
                        </span>
                    </span>
                    <TextButton
                        variant="secondary"
                        onClick={() => active.setSelected(previous => {
                            const next = new Set(previous);
                            visible.forEach(target => {
                                if (!lockedIds.has(target.id)) next.add(target.id);
                            });
                            return next;
                        })}
                    >
                        Tout
                    </TextButton>
                    <TextButton
                        variant="secondary"
                        onClick={() => active.setSelected(previous => {
                            const next = new Set(previous);
                            visible.forEach(target => next.delete(target.id));
                            return next;
                        })}
                    >
                        Rien
                    </TextButton>
                </div>
                {pendingCount > 0 && (
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 6 }}>
                        Comptage de tes messages en cours… ({pendingCount} restant(s))
                    </div>
                )}
                {pendingCount === 0 && knownTargets === active.items.length && knownMessages === 0 && active.items.length > 0 && (
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 6 }}>
                        Aucun de tes messages dans cette catégorie.
                    </div>
                )}
                <div style={{
                    maxHeight: 300,
                    overflowY: "auto",
                    border: "1px solid var(--background-modifier-accent)",
                    borderRadius: 8,
                    padding: "6px 8px"
                }}>
                    {visible.length === 0
                        ? <Paragraph>Aucun résultat</Paragraph>
                        : visible.map(target => (
                            <TargetRow
                                key={target.id}
                                target={target}
                                checked={active.selected.has(target.id)}
                                count={counts.get(target.id)}
                                counting={countingIds.has(target.id)}
                                locked={lockedIds.has(target.id)}
                                onToggleLock={() => toggleLock(target.id)}
                                onToggle={checked => active.setSelected(previous => {
                                    const next = new Set(previous);
                                    if (checked) next.add(target.id);
                                    else next.delete(target.id);
                                    return next;
                                })}
                            />
                        ))}
                </div>
            </>
        );
    }

    function saveReport() {
        if (!job?.report) return;

        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        saveFile(new File([job.report], `supall-rapport-${stamp}.txt`, { type: "text/plain;charset=utf-8" }));
        showToast({ text: "Rapport SupAll enregistré.", variant: "success" });
    }

    function copyReport() {
        if (!job?.report) return;
        void copyWithToast(job.report, "Rapport SupAll copié dans le presse-papiers !");
    }

    function closeModal() {
        if (job?.running) {
            showToast({
                text: job.phase === "analyzing"
                    ? "Analyse en arrière-plan. Tape /supall pour revoir la progression."
                    : "Suppression en arrière-plan. Tape /supall pour revoir la progression ou le rapport.",
                position: "bottom"
            });
        } else if (job && lastFinishedJob === job) {
            lastFinishedJob = null;
        }

        props.onClose();
    }

    function startPurge() {
        const currentUser = UserStore.getCurrentUser();
        if (!currentUser) {
            showToast({ text: "SupAll : impossible de trouver ton compte.", variant: "critical" });
            return;
        }

        const selections: JobSelections = {
            total: totalSelected,
            guilds: guilds.filter(target => selectedGuilds.has(target.id)).length,
            friends: friends.filter(target => selectedFriends.has(target.id)).length,
            groups: groups.filter(target => selectedGroups.has(target.id)).length,
            blocked: blocked.filter(target => selectedBlocked.has(target.id)).length
        };

        const created = startJob(targets, {
            id: currentUser.id,
            username: currentUser.username,
            globalName: currentUser.globalName
        }, selections);

        setJob(created);
        setPhase("running");
        void runJob(created);
    }

    let content: ReactNode;
    let title = "SupAll — supprimer mes messages";

    if (phase === "running" && job) {
        const isAnalyzing = job.phase === "analyzing";
        title = isAnalyzing ? "SupAll — analyse des messages" : "SupAll — suppression en cours";

        const targetIndex = isAnalyzing ? job.analysis.targetIndex : job.progress.targetIndex;
        const targetCount = isAnalyzing ? job.analysis.targetCount : job.progress.targetCount;
        const currentName = isAnalyzing ? job.analysis.targetName : job.progress.targetName;
        const percent = targetCount ? Math.round((targetIndex / targetCount) * 100) : 0;
        const remaining = estimateRemaining(job);
        const deletionSeconds = Math.max(1, ((job.finishedAt ?? Date.now()) - job.deletionStartedAt) / 1000);
        const processedTotal = job.stats.deleted + job.stats.missing + job.stats.forbidden + job.stats.errors;
        const speed = !isAnalyzing && job.deletionStartedAt > 0 ? processedTotal / deletionSeconds : 0;

        content = (
            <>
                <Paragraph>
                    {isAnalyzing
                        ? "Analyse de tes messages pour calculer le temps que la suppression va prendre. Rien n'est encore supprimé."
                        : "Suppression en cours. Tu peux laisser tourner en arrière-plan."}
                </Paragraph>
                <div style={{ height: 8 }} />
                <Paragraph>
                    <strong>{currentName || "Préparation..."}</strong>
                </Paragraph>
                {isAnalyzing ? (
                    <Paragraph>
                        {job.analysis.targetIndex} / {job.analysis.targetCount} conversation(s) analysée(s)
                        {" · "}
                        {job.analysis.messages} message(s) à supprimer détecté(s)
                    </Paragraph>
                ) : (
                    <Paragraph>
                        {job.progress.targetIndex} / {job.progress.targetCount} cible(s) — {job.stats.deleted} message(s) supprimé(s)
                        {job.stats.attachments > 0 ? `, ${job.stats.attachments} fichier(s)` : ""}
                        {job.stats.forbidden > 0 ? ` — ${job.stats.forbidden} non autorisé(s)` : ""}
                        {job.stats.errors > 0 ? ` — ${job.stats.errors} erreur(s)` : ""}
                    </Paragraph>
                )}
                <Paragraph>
                    <strong>
                        {isAnalyzing ? "Temps de suppression estimé : " : "Temps restant estimé : "}
                        {remaining == null ? "calcul en cours…" : `~${formatDuration(remaining)}`}
                    </strong>
                </Paragraph>
                {!isAnalyzing && speed > 0 && (
                    <Paragraph>
                        Vitesse : {speed.toFixed(speed >= 10 ? 0 : 1)} message(s)/s
                        {job.stats.deleted > 0 && job.stats.deleted < 3 ? " (estimation qui s'affine…)" : ""}
                    </Paragraph>
                )}
                <div style={{ height: 8 }} />
                <div style={{
                    height: 8,
                    background: "var(--background-modifier-accent)",
                    borderRadius: 4,
                    overflow: "hidden"
                }}>
                    <div style={{
                        height: "100%",
                        width: `${percent}%`,
                        background: "var(--brand-500)",
                        transition: "width 150ms linear"
                    }} />
                </div>
            </>
        );
    } else if (phase === "done" && job) {
        title = "SupAll — terminé";

        content = (
            <>
                <Paragraph>
                    {job.phase === "analyzing" && job.cancelRequested
                        ? "Analyse arrêtée : aucun message supprimé."
                        : job.cancelRequested
                            ? "Suppression arrêtée."
                            : "Suppression terminée."}
                </Paragraph>
                <Paragraph>
                    <strong>{job.stats.deleted}</strong> message(s) supprimé(s)
                    {job.stats.attachments > 0 ? `, avec ${job.stats.attachments} image(s)/fichier(s)` : ""}.
                </Paragraph>
                <Paragraph>
                    {job.stats.missing} message(s) déjà absent(s)
                    {job.stats.forbidden > 0 ? ` · ${job.stats.forbidden} non autorisé(s)` : ""}
                    {job.stats.errors > 0 ? ` · ${job.stats.errors} erreur(s)` : ""}
                    {job.stats.index > 0 ? ` · ${job.stats.index} cible(s) avec index de recherche indisponible` : ""}
                    {` · ${formatDuration((job.finishedAt ?? Date.now()) - job.startedAt)}`}.
                </Paragraph>
                <Paragraph>
                    Le <strong>rapport détaillé</strong> contient chaque message supprimé, son salon,
                    son contenu et les images/fichiers concernés. Enregistre-le ou copie-le ci-dessous.
                </Paragraph>
                {job.stats.errors > 0 && (
                    <Paragraph>
                        Certaines cibles n'ont pas pu être traitées (index de recherche indisponible,
                        permissions manquantes ou limite Discord). Tu peux relancer /supall plus tard
                        pour réessayer.
                    </Paragraph>
                )}
            </>
        );
    } else if (phase === "confirm") {
        title = "SupAll — confirmation";
        const preview = targets.slice(0, 15);
        content = (
            <>
                <Paragraph>
                    Tu vas supprimer <strong>tous tes messages</strong> dans :
                </Paragraph>
                <ul>
                    <li>{selectedGuilds.size} serveur(s)</li>
                    <li>{selectedFriends.size} MP</li>
                    <li>{selectedGroups.size} groupe(s)</li>
                    {blocked.length > 0 && <li>{selectedBlocked.size} conversation(s) avec des personnes bloquées/ignorées</li>}
                </ul>
                <div style={{
                    maxHeight: 170,
                    overflowY: "auto",
                    border: "1px solid var(--background-modifier-accent)",
                    borderRadius: 8,
                    padding: "6px 8px",
                    marginBottom: 10,
                    fontSize: 13
                }}>
                    {preview.map(target => {
                        const value = counts.get(target.id);
                        return (
                            <div key={target.id} style={{ padding: "2px 0" }}>
                                {target.name}
                                {target.subtitle ? <span style={{ color: "var(--text-muted)" }}> · {target.subtitle}</span> : null}
                                <span style={{ color: "var(--text-muted)" }}>
                                    {" — "}
                                    {typeof value === "number" ? `${value.toLocaleString("fr-FR")} msg` : "?"}
                                </span>
                            </div>
                        );
                    })}
                    {targets.length > preview.length && (
                        <div style={{ color: "var(--text-muted)", paddingTop: 4 }}>
                            … et {targets.length - preview.length} autre(s) conversation(s).
                        </div>
                    )}
                </div>
                {lockedIds.size > 0 && (
                    <Paragraph>
                        <strong>{lockedIds.size}</strong> conversation(s) <strong>protégée(s)</strong> ne sera/seront
                        pas touchée(s), même si tu as coché « Tout sélectionner ». Tu peux les déprotéger
                        depuis la liste avec le bouton « Déprotéger ».
                    </Paragraph>
                )}
                <Paragraph>
                    Cette action est <strong>irréversible</strong>.
                    Les images et fichiers attachés à tes messages seront supprimés en même temps.
                    Les salons, MP et groupes eux-mêmes ne sont pas supprimés.
                </Paragraph>
                <Paragraph>
                    Discord limite la vitesse de suppression. Si tu as beaucoup de messages,
                    cela peut prendre du temps. Tu pourras arrêter ou mettre en arrière-plan
                    à tout moment.
                </Paragraph>
            </>
        );
    } else {
        content = (
            <>
                <Paragraph>
                    Seuls <strong>tes propres messages</strong> seront supprimés.
                    Les images et fichiers joints à tes messages partent avec eux.
                    Aucun serveur, salon, MP ou groupe ne sera supprimé.
                </Paragraph>
                <div style={{ height: 10 }} />
                <TextInput
                    value={filter}
                    onChange={setFilter}
                    placeholder="Filtrer les serveurs, amis, groupes, bloqués..."
                />
                <div style={{ height: 8 }} />
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                    <TextButton variant="secondary" onClick={selectAll}>
                        Tout sélectionner
                    </TextButton>
                    <TextButton variant="secondary" onClick={clearAll}>
                        Tout désélectionner
                    </TextButton>
                    <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" }}>
                        {selectedGuilds.size} serveur(s) · {selectedFriends.size} MP · {selectedGroups.size} groupe(s)
                        {blocked.length > 0 ? ` · ${selectedBlocked.size} bloqué(s)/ignoré(s)` : ""}
                    </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                    {categories.map(category => (
                        <TextButton
                            key={category.key}
                            variant={category.key === active.key ? "primary" : "secondary"}
                            onClick={() => setActiveCategory(category.key)}
                        >
                            {category.label} ({category.items.length})
                        </TextButton>
                    ))}
                </div>
                {renderActiveList()}
                <div style={{ height: 10 }} />
                <Paragraph>
                    {totalSelected} cible(s) sélectionnée(s). Les conversations avec des personnes
                    bloquées ou ignorées apparaissent dans l'onglet dédié.
                    {lockedIds.size > 0
                        ? ` ${lockedIds.size} conversation(s) protégée(s) sont exclues de la sélection et de « Tout sélectionner ».`
                        : " Utilise « Protéger » pour empêcher toute suppression dans une conversation."}
                </Paragraph>
            </>
        );
    }

    const actions: ModalAction[] = [];

    if (phase === "select") {
        actions.push({ text: "Annuler", variant: "secondary", onClick: closeModal });
        actions.push({
            text: "Continuer",
            variant: "primary",
            disabled: totalSelected === 0,
            onClick: () => setPhase("confirm")
        });
    } else if (phase === "confirm") {
        actions.push({ text: "Retour", variant: "secondary", onClick: () => setPhase("select") });
        actions.push({
            text: "Supprimer définitivement",
            variant: "critical-primary",
            onClick: startPurge
        });
    } else if (phase === "running") {
        actions.push({
            text: "Arrêter",
            variant: "critical-primary",
            onClick: () => {
                if (!job) return;
                job.cancelRequested = true;
                notifyJob(job, true);
                showToast({ text: "SupAll : arrêt demandé, fin du message en cours...", position: "bottom" });
            }
        });
        actions.push({
            text: "Mettre en arrière-plan",
            variant: "secondary",
            onClick: closeModal
        });
    } else {
        actions.push({
            text: "Enregistrer le rapport",
            variant: "primary",
            disabled: !job?.report,
            onClick: saveReport
        });
        actions.push({
            text: "Copier le rapport",
            variant: "secondary",
            disabled: !job?.report,
            onClick: copyReport
        });
        actions.push({ text: "Fermer", variant: "secondary", onClick: closeModal });
    }

    return (
        <Modal
            {...props}
            size="xl"
            title={title}
            subtitle={phase === "select" ? "Les conversations et les serveurs restent intacts." : undefined}
            actions={actions}
            onClose={closeModal}
        >
            {content}
        </Modal>
    );
}

export default definePlugin({
    name: "SupAll",
    description: "Ajoute la commande /supall pour supprimer tes propres messages (et leurs images/fichiers) dans les serveurs, MP et groupes choisis, y compris les conversations avec des personnes bloquées ou ignorées, avec estimation du temps et rapport détaillé",
    authors: [Devs.aznoham],
    tags: ["Commands", "Privacy", "Utility"],
    enabledByDefault: true,

    commands: [
        {
            name: "supall",
            description: "Supprime tes propres messages dans les serveurs, MP, groupes et conversations bloquées/ignorées",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [],
            execute() {
                openModal(modalProps => <SupAllModal {...modalProps} />);
            }
        }
    ]
});
