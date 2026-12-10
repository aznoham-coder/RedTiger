/*
 * Vencord, a Discord client mod
 * Créé et développé par i1l1i
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { findByPropsLazy, findComponentByCodeLazy } from "@webpack";
import { FluxDispatcher, React, SelectedChannelStore, showToast as discordToast, UserStore } from "@webpack/common";

import "./styles.css";

// Même composant de bouton que celui utilisé par FakeDeafen (panneau vocal)
const PanelButton = findComponentByCodeLazy(".GREEN,positionKeyStemOverride:");
const VoiceActions = findByPropsLazy("selectVoiceChannel");

const logger = new Logger("AntiDisconnect");

// ─── Config ───────────────────────────────────────────────────────────────────
const CHECK_INTERVAL = 1000;   // vérification de secours (coupure réseau, etc.)
const REJOIN_COOLDOWN = 400;   // délai mini entre 2 tentatives
const MAX_FAILED_ATTEMPTS = 12; // abandon si le salon est inaccessible (supprimé, permissions...)

const settings = definePluginSettings({
    showToasts: {
        type: OptionType.BOOLEAN,
        description: "Afficher une notification quand tu es reconnecté de force (développé par i1l1i)",
        default: true,
    },
});

// ─── État du verrou (en mémoire) ──────────────────────────────────────────────
let lockedChannelId: string | null = null;
let lastVoiceChannelId: string | null = null; // dernier salon vocal où tu étais
let lastAttempt = 0;
let failedAttempts = 0;
let interval: ReturnType<typeof setInterval> | null = null;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());

type ToastKind = "default" | "success" | "critical";

function showToast(message: string, type: ToastKind = "success") {
    discordToast({ text: message, variant: type, duration: 3000 });
}

function lock(channelId: string) {
    lockedChannelId = channelId;
    failedAttempts = 0;
    lastAttempt = 0;
    notify();
}

function unlock() {
    lockedChannelId = null;
    failedAttempts = 0;
    notify();
}

// ─── Coeur du plugin : te remet dans le salon verrouillé ──────────────────────
function enforce() {
    if (!lockedChannelId) return;

    const current = SelectedChannelStore.getVoiceChannelId?.();
    if (current === lockedChannelId) {
        failedAttempts = 0;
        return;
    }

    const now = Date.now();
    if (now - lastAttempt < REJOIN_COOLDOWN) return;
    lastAttempt = now;

    failedAttempts++;
    if (failedAttempts > MAX_FAILED_ATTEMPTS) {
        unlock();
        showToast("⚠️ Impossible de rejoindre le salon, verrou désactivé.", "critical");
        return;
    }

    try {
        VoiceActions.selectVoiceChannel(lockedChannelId);
        if (failedAttempts === 1 && settings.store.showToasts)
            showToast("🔒 Reconnexion automatique au salon vocal !", "default");
    } catch (e) {
        logger.error("Rejoin failed", e);
    }
}

// ─── Flux ─────────────────────────────────────────────────────────────────────
function onVoiceStateUpdates({ voiceStates }: { voiceStates: Array<{ userId: string; channelId: string | null; }>; }) {
    if (!lockedChannelId) return;
    const me = UserStore.getCurrentUser()?.id;
    if (!me) return;
    if (voiceStates.some(s => s.userId === me && s.channelId !== lockedChannelId))
        setTimeout(enforce, 50);
}

function onVoiceChannelSelect({ channelId }: { channelId: string | null; }) {
    if (channelId) lastVoiceChannelId = channelId;
    if (lockedChannelId && channelId !== lockedChannelId)
        setTimeout(enforce, 50);
}

// Salon vocal supprimé : on repasse en mode non connecté (verrou désactivé)
function onChannelDelete({ channel }: { channel?: { id: string; }; }) {
    if (!channel?.id) return;

    // Le dernier salon connu n'existe plus : inutile de s'y reconnecter plus tard
    if (channel.id === lastVoiceChannelId) lastVoiceChannelId = null;

    if (channel.id === lockedChannelId) {
        unlock();
        showToast("🗑️ Salon vocal supprimé : verrou désactivé", "critical");
    }
}

// ─── Icône : cercle + croix ───────────────────────────────────────────────────
function LockIcon({ active = false }: { active?: boolean; }) {
    const color = active ? "var(--status-danger)" : "currentColor";
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round">
            <circle cx="12" cy="12" r="9.5" />
            <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />
        </svg>
    );
}

// ─── Bouton du panneau vocal ──────────────────────────────────────────────────
const AntiDisconnectButton = ErrorBoundary.wrap(function AntiDisconnectButton(props: { nameplate?: unknown; hideTooltips?: boolean; }) {
    const [, force] = React.useReducer((x: number) => x + 1, 0);

    React.useEffect(() => {
        listeners.add(force);
        return () => { listeners.delete(force); };
    }, []);

    const active = lockedChannelId != null;

    const handleToggle = React.useCallback((e?: React.MouseEvent) => {
        e?.preventDefault();
        e?.stopPropagation();

        if (lockedChannelId) {
            unlock();
            showToast("🔓 Verrou vocal désactivé", "critical");
            return;
        }

        const current = SelectedChannelStore.getVoiceChannelId?.();

        // Déjà en vocal : on verrouille ce salon
        if (current) {
            lastVoiceChannelId = current;
            lock(current);
            showToast("🔒 Verrou vocal activé : tu seras reconnecté instantanément");
            return;
        }

        // Pas en vocal : on se connecte au dernier salon connu, puis on verrouille
        if (lastVoiceChannelId) {
            lock(lastVoiceChannelId);
            try {
                VoiceActions.selectVoiceChannel(lastVoiceChannelId);
                showToast("🚀 Connexion au dernier salon vocal + verrou activé");
            } catch (err) {
                logger.error("Connect failed", err);
                unlock();
                showToast("❌ Impossible de rejoindre le salon.", "critical");
            }
            return;
        }

        showToast("❌ Aucun salon vocal connu, rejoins-en un une première fois !", "critical");
    }, []);

    return (
        <span className="vc-anti-disconnect-slot">
            <PanelButton
                tooltipText={props.hideTooltips ? void 0 : active ? "Désactiver le verrou vocal" : "Se connecter + verrouiller dans le vocal"}
                icon={() => <LockIcon active={active} />}
                role="switch"
                aria-checked={active}
                aria-label="Anti disconnect"
                redGlow={active}
                plated={props?.nameplate != null}
                onClick={handleToggle}
                onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
            />
        </span>
    );
}, { noop: true });

// ─── Plugin ───────────────────────────────────────────────────────────────────
export default definePlugin({
    name: "AntiDisconnect",
    description: "Créé et développé par i1l1i — Bouton de verrou vocal : si on te déplace ou te déconnecte, tu rejoins instantanément le salon.",
    authors: [{ name: "i1l1i", id: 0n }],
    tags: ["Voice", "Utility"],
    settings,

    patches: [
        {
            // Même point d'ancrage que FakeDeafen : on ajoute notre bouton sans casser les autres
            find: '"krisp-popout"',
            replacement: {
                match: /grow:0,shrink:0,className:\i\.\i,children:\[/,
                replace: "$&$self.renderLockButton(),",
            },
        },
    ],

    renderLockButton() {
        return <AntiDisconnectButton key="anti-disconnect" />;
    },

    start() {
        lastVoiceChannelId = SelectedChannelStore.getVoiceChannelId?.() ?? null;
        FluxDispatcher.subscribe("VOICE_STATE_UPDATES", onVoiceStateUpdates);
        FluxDispatcher.subscribe("VOICE_CHANNEL_SELECT", onVoiceChannelSelect);
        FluxDispatcher.subscribe("CHANNEL_DELETE", onChannelDelete);
        interval = setInterval(enforce, CHECK_INTERVAL);
    },

    stop() {
        FluxDispatcher.unsubscribe("VOICE_STATE_UPDATES", onVoiceStateUpdates);
        FluxDispatcher.unsubscribe("VOICE_CHANNEL_SELECT", onVoiceChannelSelect);
        FluxDispatcher.unsubscribe("CHANNEL_DELETE", onChannelDelete);
        if (interval) clearInterval(interval);
        interval = null;
        unlock();
    },
});
