/*
 * Vencord, a Discord client mod
 * Créé et développé par X4trz
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addMessagePreSendListener, removeMessagePreSendListener } from "@api/MessageEvents";
import definePlugin from "@utils/types";
import { RestAPI, showToast as discordToast, UserStore } from "@webpack/common";

// ─── Config ───────────────────────────────────────────────────────────────────
const MAX_CLEAR = 100;
const BATCH_SIZE = 15;
const BATCH_DELAY = 3000; // 3 secondes entre chaque lot
const CLEARALL_SAFETY_CAP = 2000; // limite de sécurité anti-boucle infinie
const MAX_SCAN_PAGES = 30; // 30 x 100 = 3000 messages scannés max pour retrouver les tiens

type ToastKind = "default" | "success" | "critical";

function showToast(message: string, type: ToastKind = "success") {
    discordToast({ text: message, variant: type, duration: 4000 });
}

function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// ─── Récupération des messages ─────────────────────────────────────────────────
// Ne récupère QUE les messages envoyés par l'utilisateur courant.
async function fetchOwnMessageIds(channelId: string, limit: number): Promise<string[]> {
    const me = UserStore.getCurrentUser();
    if (!me) return [];

    const ids: string[] = [];
    let before: string | undefined;

    for (let page = 0; page < MAX_SCAN_PAGES && ids.length < limit; page++) {
        let res;
        try {
            res = await RestAPI.get({
                url: `/channels/${channelId}/messages`,
                query: { limit: 100, ...(before ? { before } : {}) },
            });
        } catch (e) {
            console.error("[ClearMessages] Erreur lors de la récupération des messages :", e);
            break;
        }

        const messages: any[] = res?.body ?? [];
        if (!messages.length) break;

        for (const msg of messages) {
            if (msg.author?.id === me.id) ids.push(msg.id);
            if (ids.length >= limit) break;
        }

        before = messages[messages.length - 1]?.id;
    }

    return ids.slice(0, limit);
}

// ─── Suppression par lots ──────────────────────────────────────────────────────
// Supprime les messages par paquets de BATCH_SIZE, en attendant BATCH_DELAY ms entre chaque paquet.
async function deleteMessagesBatched(channelId: string, ids: string[]) {
    let deleted = 0;

    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
        const batch = ids.slice(i, i + BATCH_SIZE);

        for (const id of batch) {
            try {
                await RestAPI.del({ url: `/channels/${channelId}/messages/${id}` });
                deleted++;
            } catch (e) {
                console.error("[ClearMessages] Erreur suppression message", id, e);
            }
        }

        if (i + BATCH_SIZE < ids.length) await sleep(BATCH_DELAY);
    }

    return deleted;
}

// ─── Commandes ──────────────────────────────────────────────────────────────────
async function clearMessages(channelId: string, count: number) {
    const n = Math.min(Math.max(count, 1), MAX_CLEAR);
    showToast(`🧹 Recherche de ${n} message(s) à supprimer...`, "default");

    const ids = await fetchOwnMessageIds(channelId, n);
    if (!ids.length) {
        showToast("❌ Aucun message à supprimer trouvé.", "critical");
        return;
    }

    const deleted = await deleteMessagesBatched(channelId, ids);
    showToast(`✅ ${deleted} message(s) supprimé(s) !`, "success");
}

async function clearAllMessages(channelId: string) {
    showToast("🧹 Suppression de tous vos messages en cours (10 / 3s)...", "default");

    const ids = await fetchOwnMessageIds(channelId, CLEARALL_SAFETY_CAP);
    if (!ids.length) {
        showToast("❌ Aucun message à supprimer trouvé.", "critical");
        return;
    }

    const deleted = await deleteMessagesBatched(channelId, ids);
    showToast(`✅ Terminé ! ${deleted} message(s) supprimé(s).`, "success");
}

// ─── Interception du chat (%clear / %clearall) ──────────────────────────────────
const preSendListener = (channelId: string, messageObj: any) => {
    const content: string = (messageObj?.content ?? "").trim();

    if (/^%clearall$/i.test(content)) {
        clearAllMessages(channelId);
        return { cancel: true };
    }

    const clearMatch = /^%clear\s+(\d+)$/i.exec(content);
    if (clearMatch) {
        const n = parseInt(clearMatch[1], 10);
        if (n > 0) clearMessages(channelId, n);
        return { cancel: true };
    }
};

// ─── Plugin ───────────────────────────────────────────────────────────────────
export default definePlugin({
    name: "ClearMessages",
    description: "Créé et développé par X4trz — Supprime vos propres messages via %clear [nombre] (max 70) ou %clearall (tous vos messages, par lots de 10 toutes les 3s).",
    authors: [{ name: "X4trz", id: 0n }],

    start() {
        addMessagePreSendListener(preSendListener);
    },

    stop() {
        removeMessagePreSendListener(preSendListener);
    },
});
