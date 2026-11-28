/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { MessageActions, UserStore } from "@webpack/common";

const lastMentions = new Map<string, number>();

const settings = definePluginSettings({
    enabled: {
        type: OptionType.BOOLEAN,
        description: "Auto-réponse activée",
        default: false
    },
    replyText: {
        type: OptionType.STRING,
        description: "Texte de la réponse automatique (utilise {user} pour le nom)",
        default: "Je suis occupé, je te réponds dès que je peux !"
    },
    cooldownSeconds: {
        type: OptionType.NUMBER,
        description: "Secondes entre 2 réponses pour la même personne (anti-spam)",
        default: 60
    },
    onlyDM: {
        type: OptionType.BOOLEAN,
        description: "Répondre uniquement en messages privés (décoché = partout, y compris serveurs)",
        default: true
    }
});

export default definePlugin({
    name: "AutoReply",
    description: "Répond automatiquement quand quelqu'un te mentionne (avec anti-spam et message personnalisable).",
    authors: [{ name: "RedTiger", id: 0n }],
    settings,
    flux: {
        MESSAGE_CREATE({ message, optimistic }: any) {
            try {
                if (optimistic || !message || message.author?.bot) return;
                if (!settings.store.enabled) return;

                const me = UserStore.getCurrentUser()?.id;
                if (!me || message.author?.id === me) return;

                const mentions = message.mentions ?? [];
                const mentionedEveryone = message.mention_everyone === true;
                const isMentioned = mentions.some((u: any) => u?.id === me);
                if (!isMentioned && !mentionedEveryone) return;

                if (settings.store.onlyDM && !message.guild_id) return;
                // if not onlyDM, any mention works

                const now = Date.now();
                const cooldown = Math.max(1, settings.store.cooldownSeconds ?? 60) * 1000;
                const last = lastMentions.get(message.author.id) ?? 0;
                if (now - last < cooldown) return;
                lastMentions.set(message.author.id, now);

                const content = (settings.store.replyText || "Je réponds plus tard !")
                    .replace(/\{user\}/g, message.author?.username ?? "")
                    .slice(0, 1900);

                setTimeout(() => {
                    try {
                        MessageActions.sendMessage(message.channel_id, {
                            content,
                            invalidEmojis: [],
                            tts: false,
                            validNonShortcutEmojis: []
                        }, false, {});
                    } catch { }
                }, 500);
            } catch { }
        }
    }
});
