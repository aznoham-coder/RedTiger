/*
 * Vencord, a Discord client mod
 * Créé et développé par i1l1i
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
    addContextMenuPatch,
    findGroupChildrenByChildId,
    NavContextMenuPatchCallback,
    removeContextMenuPatch,
} from "@api/ContextMenu";
import { DataStore } from "@api/index";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { findByProps } from "@webpack";
import { FluxDispatcher, Menu, PresenceStore, showToast as discordToast, UserStore } from "@webpack/common";
import { React } from "@webpack/common";

// ─── Storage ──────────────────────────────────────────────────────────────────
const STORE_KEY = "FollowUser_followed";
let followedUsers: Set<string> = new Set();

async function loadFollowed() {
    const stored = await DataStore.get<string[]>(STORE_KEY);
    if (stored) followedUsers = new Set(stored);
}
async function saveFollowed() {
    await DataStore.set(STORE_KEY, [...followedUsers]);
}

// ─── Traductions ──────────────────────────────────────────────────────────────
const TRANSLATIONS = {
    fr: {
        menuFollow:        "Suivre l'utilisateur",
        menuUnfollow:      "Ne plus suivre",
        menuUnfollowAll:   "🗑️ Détacher tout le monde",
        toastFollowed:     (name: string, emoji: string) => `${emoji} Vous suivez maintenant ${name} !`,
        toastUnfollowed:   (name: string, emoji: string) => `${emoji} Vous ne suivez plus ${name}`,
        toastUnfollowAll:  (count: number) => `🗑️ ${count} utilisateur(s) détaché(s) !`,
        toastNobody:       "❌ Aucun utilisateur suivi",
        toastOnline:       (name: string) => `👤 ${name} est maintenant en ligne !`,
        toastJoinedVoice:  (name: string) => `🔊 ${name} a rejoint un salon vocal !`,
        toastLeftVoice:    (name: string) => `🔇 ${name} a quitté le salon vocal.`,
        toastConnecting:   (name: string) => `🚀 Connexion au salon de ${name}...`,
        toastPlaying:      (name: string, game: string) => `🎮 ${name} joue à ${game} !`,
    },
    en: {
        menuFollow:        "Follow user",
        menuUnfollow:      "Unfollow user",
        menuUnfollowAll:   "🗑️ Unfollow everyone",
        toastFollowed:     (name: string, emoji: string) => `${emoji} You are now following ${name}!`,
        toastUnfollowed:   (name: string, emoji: string) => `${emoji} You unfollowed ${name}`,
        toastUnfollowAll:  (count: number) => `🗑️ Unfollowed ${count} user(s)!`,
        toastNobody:       "❌ No followed users",
        toastOnline:       (name: string) => `👤 ${name} is now online!`,
        toastJoinedVoice:  (name: string) => `🔊 ${name} joined a voice channel!`,
        toastLeftVoice:    (name: string) => `🔇 ${name} left the voice channel.`,
        toastConnecting:   (name: string) => `🚀 Connecting to ${name}'s channel...`,
        toastPlaying:      (name: string, game: string) => `🎮 ${name} is now playing ${game}!`,
    },
} as const;

type Lang = keyof typeof TRANSLATIONS;
const t = (lang: string) => TRANSLATIONS[(lang as Lang) in TRANSLATIONS ? (lang as Lang) : "fr"];

// ─── Settings ─────────────────────────────────────────────────────────────────
const settings = definePluginSettings({
    language: {
        type: OptionType.SELECT,
        description: "🌍 Langue des toasts et du menu / Language for toasts and menu (développé par i1l1i)",
        options: [
            { label: "🇫🇷 Français", value: "fr", default: true },
            { label: "🇬🇧 English",  value: "en" },
        ],
    },
    autoJoinVoice: {
        type: OptionType.BOOLEAN,
        description: "🔊 Rejoindre automatiquement le vocal / Automatically join voice channel",
        default: true,
    },
    notifyOnline: {
        type: OptionType.BOOLEAN,
        description: "🟢 Notifier quand en ligne / Notify when online",
        default: true,
    },
    notifyVoice: {
        type: OptionType.BOOLEAN,
        description: "🎙️ Notifier quand rejoint un vocal / Notify when joins voice",
        default: true,
    },
    notifyVoiceLeave: {
        type: OptionType.BOOLEAN,
        description: "🔇 Notifier quand quitte un vocal / Notify when leaves voice",
        default: true,
    },
    notifyGame: {
        type: OptionType.BOOLEAN,
        description: "🎮 Notifier quand lance un jeu / Notify when starts a game",
        default: false,
    },
    notifyAutoJoin: {
        type: OptionType.BOOLEAN,
        description: "🚀 Toast de connexion automatique / Show auto-join toast",
        default: true,
    },
    emojiFollow: {
        type: OptionType.STRING,
        description: "💚 Emoji Suivre / Follow emoji — ex: 💚 ❤️ 💜 💙 🧡 💛 🖤 🤍 ⭐ 🔔 👁️ 🫡 🐸 🦊 😍 🥰 👍 ✅ ➕ 🎯",
        default: "💚",
    },
    emojiUnfollow: {
        type: OptionType.STRING,
        description: "💔 Emoji Ne plus suivre / Unfollow emoji — ex: 💔 ❌ 🚫 ✖️ ⛔ 🛑 👎 🗑️ 🔕 😤 💀 🤡 😾 💩 ➖ 🔇 ⚠️ ❗",
        default: "💔",
    },
});

// ─── Status tracking ──────────────────────────────────────────────────────────
const previousStatuses: Record<string, string> = {};
const previousVoice: Record<string, string | null> = {};

type ToastKind = "default" | "success" | "critical";

function showToast(message: string, type: ToastKind = "success") {
    discordToast({ text: message, variant: type, duration: 4000 });
}

// ─── Auto join voice ──────────────────────────────────────────────────────────
function joinVoiceChannel(channelId: string, guildId: string) {
    try {
        const VoiceActions = findByProps("selectVoiceChannel");
        if (VoiceActions?.selectVoiceChannel) { VoiceActions.selectVoiceChannel(channelId); return; }
        FluxDispatcher.dispatch({ type: "VOICE_CHANNEL_SELECT", channelId, guildId });
    } catch (e) { console.error("[FollowUser] Cannot join voice channel:", e); }
}

// ─── Unfollow all ─────────────────────────────────────────────────────────────
async function unfollowAll() {
    const lang = t(settings.store.language);
    const count = followedUsers.size;
    if (count === 0) { showToast(lang.toastNobody, "critical"); return; }
    for (const userId of followedUsers) {
        delete previousStatuses[userId];
        delete previousVoice[userId];
    }
    followedUsers.clear();
    await saveFollowed();
    showToast(lang.toastUnfollowAll(count), "critical");
}

// ─── Flux: vocal ──────────────────────────────────────────────────────────────
function handleVoiceStateUpdate({ voiceStates }: {
    voiceStates: Array<{ userId: string; channelId: string | null; guildId: string }>;
}) {
    const lang = t(settings.store.language);
    for (const { userId, channelId, guildId } of voiceStates) {
        if (!followedUsers.has(userId)) continue;
        const prev = previousVoice[userId] ?? null;
        if (channelId && channelId !== prev) {
            const username = UserStore.getUser(userId)?.username ?? userId;
            if (settings.store.notifyVoice) showToast(lang.toastJoinedVoice(username));
            if (settings.store.autoJoinVoice) {
                if (settings.store.notifyAutoJoin) showToast(lang.toastConnecting(username));
                setTimeout(() => joinVoiceChannel(channelId, guildId), 500);
            }
        }
        if (prev && !channelId) {
            const username = UserStore.getUser(userId)?.username ?? userId;
            if (settings.store.notifyVoiceLeave) showToast(lang.toastLeftVoice(username), "critical");
        }
        previousVoice[userId] = channelId;
    }
}

// ─── Flux: présence ───────────────────────────────────────────────────────────
function handlePresenceUpdate({ updates }: {
    updates: Array<{ user: { id: string }; status: string; activities: any[] }>;
}) {
    const lang = t(settings.store.language);
    for (const update of updates) {
        const { id: userId } = update.user;
        if (!followedUsers.has(userId)) continue;
        const name = UserStore.getUser(userId)?.username ?? userId;
        if (settings.store.notifyOnline) {
            const prev = previousStatuses[userId] ?? "offline";
            if ((prev === "offline" || prev === "invisible") && update.status !== "offline" && update.status !== "invisible")
                showToast(lang.toastOnline(name));
            previousStatuses[userId] = update.status;
        }
        if (settings.store.notifyGame) {
            const game = update.activities?.find((a: any) => a.type === 0);
            const prevGame = previousStatuses[`${userId}_game`];
            if (game && prevGame !== game.name) { showToast(lang.toastPlaying(name, game.name)); previousStatuses[`${userId}_game`] = game.name; }
            else if (!game) delete previousStatuses[`${userId}_game`];
        }
    }
}

// ─── Context menu ─────────────────────────────────────────────────────────────
function buildMenuItems(user: any) {
    const isFollowed    = followedUsers.has(user.id);
    const lang          = t(settings.store.language);
    const emojiFollow   = settings.store.emojiFollow?.trim()   || "💚";
    const emojiUnfollow = settings.store.emojiUnfollow?.trim() || "💔";

    const label = isFollowed
        ? `${emojiUnfollow} ${lang.menuUnfollow}`
        : `${emojiFollow} ${lang.menuFollow}`;

    const followItem = (
        <Menu.MenuItem
            id="follow-user-toggle"
            label={label}
            color={isFollowed ? "danger" : undefined}
            action={async () => {
                if (isFollowed) {
                    followedUsers.delete(user.id);
                    delete previousStatuses[user.id];
                    delete previousVoice[user.id];
                    await saveFollowed();
                    showToast(lang.toastUnfollowed(user.username, emojiUnfollow), "critical");
                } else {
                    followedUsers.add(user.id);
                    previousStatuses[user.id] = PresenceStore.getStatus(user.id) ?? "offline";
                    previousVoice[user.id] = null;
                    await saveFollowed();
                    showToast(lang.toastFollowed(user.username, emojiFollow));
                }
            }}
        />
    );

    // Bouton "Détacher tout le monde" — visible uniquement si on suit au moins 1 personne
    const unfollowAllItem = followedUsers.size > 0 ? (
        <Menu.MenuItem
            id="follow-user-unfollow-all"
            label={lang.menuUnfollowAll}
            color="danger"
            action={() => unfollowAll()}
        />
    ) : null;

    return [followItem, unfollowAllItem].filter((x): x is React.JSX.Element => x !== null);
}

const contextMenuPatch: NavContextMenuPatchCallback = (children, { user }) => {
    if (!user || user.id === UserStore.getCurrentUser()?.id) return;
    const items = buildMenuItems(user);
    const blockGroup = findGroupChildrenByChildId("block-user", children);
    if (blockGroup) {
        const idx = blockGroup.findIndex((c: any) => c?.props?.id === "block-user");
        if (idx !== -1) { blockGroup.splice(idx + 1, 0, ...items); return; }
    }
    const last = children[children.length - 1];
    if (Array.isArray(last?.props?.children)) last.props.children.push(...items);
    else children.push(<Menu.MenuGroup>{...items}</Menu.MenuGroup>);
};

// ─── Plugin ───────────────────────────────────────────────────────────────────
export default definePlugin({
    name: "FollowUser",
    description: "Créé et développé par i1l1i — Follow a user forever and auto-join their voice channel. FR/EN support.",
    authors: [{ name: "i1l1i", id: 0n }],
    settings,

    async start() {
        await loadFollowed();
        for (const userId of followedUsers) previousVoice[userId] = null;
        addContextMenuPatch("user-context", contextMenuPatch);
        addContextMenuPatch("user-profile-actions", contextMenuPatch);
        FluxDispatcher.subscribe("PRESENCE_UPDATES", handlePresenceUpdate);
        FluxDispatcher.subscribe("VOICE_STATE_UPDATES", handleVoiceStateUpdate);
    },

    stop() {
        removeContextMenuPatch("user-context", contextMenuPatch);
        removeContextMenuPatch("user-profile-actions", contextMenuPatch);
        FluxDispatcher.unsubscribe("PRESENCE_UPDATES", handlePresenceUpdate);
        FluxDispatcher.unsubscribe("VOICE_STATE_UPDATES", handleVoiceStateUpdate);
    },
});
