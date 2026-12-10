/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { findByPropsLazy, findComponentByCodeLazy } from "@webpack";
import {
    ChannelStore,
    FluxDispatcher,
    MediaEngineStore,
    React,
    SelectedChannelStore,
    showToast,
    UserStore,
    VoiceStateStore
} from "@webpack/common";

import "./styles.css";

const logger = new Logger("FakeDeafen");

// Même composant de bouton que le plugin officiel GameActivityToggle (panneau vocal)
const PanelButton = findComponentByCodeLazy(".GREEN,positionKeyStemOverride:");

const GatewaySocket = findByPropsLazy("getSocket");

type GatewaySend = (op: number, data?: Record<string, any>, ...args: unknown[]) => unknown;
type Socket = { send: GatewaySend; };

const settings = definePluginSettings({
    fakeDeafen: {
        description: "Les autres te voient sourd (tu entends et parles toujours) (développé par X4trz)",
        type: OptionType.BOOLEAN,
        default: false,
        onChange() {
            refreshVoiceState();
        }
    },
    fakeMute: {
        description: "Les autres te voient muet (tu parles toujours)",
        type: OptionType.BOOLEAN,
        default: false,
        onChange() {
            refreshVoiceState();
        }
    },
    keybind: {
        description: "Activer le raccourci Ctrl+Alt+D pour basculer le fake deafen",
        type: OptionType.BOOLEAN,
        default: true
    }
});

/* ------------------------------------------------------------------ */
/* État                                                                */
/* ------------------------------------------------------------------ */

function isFakingDeaf() {
    return !!settings.store.fakeDeafen;
}

function isFakingMute() {
    return !!settings.store.fakeMute || isFakingDeaf();
}

function applyFake(selfMute: boolean, selfDeaf: boolean) {
    return {
        selfMute: isFakingMute() ? true : selfMute,
        selfDeaf: isFakingDeaf() ? true : selfDeaf
    };
}

/* ------------------------------------------------------------------ */
/* Hook du socket gateway (op 4 = voice state update)                  */
/* ------------------------------------------------------------------ */

let originalSend: GatewaySend | null = null;
let patchedSocket: Socket | null = null;

function getSocket(): Socket | undefined {
    try {
        return GatewaySocket.getSocket?.() as Socket | undefined;
    } catch {
        return void 0;
    }
}

function installHook() {
    const socket = getSocket();
    if (!socket || typeof socket.send !== "function") return;
    if (socket === patchedSocket) return;

    // Le socket a été remplacé (reconnexion) : on retire l'ancien hook
    if (patchedSocket) removeHook();

    const orig = socket.send;
    originalSend = orig.bind(socket);

    socket.send = function (this: unknown, op: number, data?: Record<string, any>, ...args: unknown[]) {
        try {
            if (op === 4 && data && typeof data === "object") {
                if (isFakingMute()) data.self_mute = true;
                if (isFakingDeaf()) data.self_deaf = true;
            }
        } catch (e) {
            logger.error("Erreur dans le hook send", e);
        }
        return orig.call(socket, op, data, ...args);
    };

    patchedSocket = socket;
    logger.info("Hook gateway installé");
}

function removeHook() {
    // On remet la méthode d'origine en supprimant notre surcharge d'instance
    // (ou en restaurant la fonction si elle venait de l'instance).
    if (patchedSocket && originalSend) {
        try {
            delete (patchedSocket as any).send;
            if (typeof patchedSocket.send !== "function") patchedSocket.send = originalSend;
        } catch {
            patchedSocket.send = originalSend;
        }
    }
    patchedSocket = null;
    originalSend = null;
}

/* ------------------------------------------------------------------ */
/* Renvoi de l'état vocal au serveur                                   */
/* ------------------------------------------------------------------ */

function refreshVoiceState() {
    try {
        installHook();

        const socket = getSocket();
        const channelId = SelectedChannelStore.getVoiceChannelId?.();
        if (!socket || !channelId) return;

        const channel = ChannelStore.getChannel(channelId);
        const myId = UserStore.getCurrentUser?.()?.id;
        const vs: any = myId ? VoiceStateStore.getVoiceStateForUser?.(myId) : null;

        const realMute = !!(MediaEngineStore.isSelfMute?.() ?? false);
        const realDeaf = !!(MediaEngineStore.isSelfDeaf?.() ?? false);
        const { selfMute, selfDeaf } = applyFake(realMute, realDeaf);

        const send = originalSend ?? socket.send.bind(socket);
        send(4, {
            guild_id: channel?.guild_id ?? null,
            channel_id: channelId,
            self_mute: selfMute,
            self_deaf: selfDeaf,
            self_video: !!vs?.selfVideo,
            flags: vs?.flags ?? 0
        });
    } catch (e) {
        logger.error("Impossible de rafraîchir l'état vocal", e);
    }
}

function onConnectionOpen() {
    installHook();
}

function onRtcState(e: { state?: string; }) {
    if (e?.state === "RTC_CONNECTED" && (isFakingMute() || isFakingDeaf()))
        setTimeout(refreshVoiceState, 500);
}

/* ------------------------------------------------------------------ */
/* Toggle (bouton + raccourci)                                         */
/* ------------------------------------------------------------------ */

function toggleFakeDeafen() {
    settings.store.fakeDeafen = !settings.store.fakeDeafen;
    showToast({
        text: settings.store.fakeDeafen ? "Fake deafen activé" : "Fake deafen désactivé",
        variant: settings.store.fakeDeafen ? "success" : "default"
    });
}

function onKeyDown(e: KeyboardEvent) {
    if (!settings.store.keybind) return;
    if (e.ctrlKey && e.altKey && !e.shiftKey && e.code === "KeyD") {
        e.preventDefault();
        toggleFakeDeafen();
    }
}

/* ------------------------------------------------------------------ */
/* Bouton                                                              */
/* ------------------------------------------------------------------ */

function FakeDeafenIcon({ active }: { active: boolean; }) {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path
                fill="currentColor"
                d="M12 3a1 1 0 0 0-1-1h-.06a1 1 0 0 0-.74.32L5.92 7H3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2.92l4.28 4.68a1 1 0 0 0 .74.32H11a1 1 0 0 0 1-1V3Zm3.1 17.75a1.1 1.1 0 0 1-1.1-.92v-.03c0-.5.37-.92.85-1.05a7 7 0 0 0 0-13.5 1.1 1.1 0 0 1 .25-2.15v-.03a1.1 1.1 0 0 1 1.1.92 9 9 0 0 1 0 17.5Z"
            />
            {active && (
                <line x1="3" y1="21" x2="21" y2="3" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            )}
        </svg>
    );
}

const FakeDeafenButton = ErrorBoundary.wrap(function FakeDeafenButton(props: { nameplate?: unknown; }) {
    const { fakeDeafen } = settings.use(["fakeDeafen"]);

    return (
        <span className="vc-fake-deafen-slot">
            <PanelButton
                tooltipText={fakeDeafen ? "Désactiver le fake deafen" : "Activer le fake deafen"}
                icon={() => <FakeDeafenIcon active={!!fakeDeafen} />}
                role="switch"
                ariaChecked={!!fakeDeafen}
                redGlow={!!fakeDeafen}
                plated={props?.nameplate != null}
                onClick={toggleFakeDeafen}
            />
        </span>
    );
}, { noop: true });

/* ------------------------------------------------------------------ */
/* Plugin                                                              */
/* ------------------------------------------------------------------ */

export default definePlugin({
    name: "FakeDeafen",
    description: "Fake mute & deafen — les autres te voient muet/sourd, mais tu entends et parles toujours",
    authors: [{
        name: "SaucyDuck",
        id: 1004904120056029256n
    }],
    settings,

    patches: [
        {
            // Bouton dans le panneau vocal (même ancre que le plugin officiel GameActivityToggle)
            find: "#{intl::USER_PROFILE_ACCOUNT_POPOUT_BUTTON_A11Y_LABEL}",
            replacement: {
                match: /children:\[(?=.{0,25}?accountContainerRef)/,
                replace: "children:[$self.renderVoiceButton(arguments[0]),"
            }
        },
        {
            // Fausse l'état envoyé dans les voiceStateUpdate propres à Discord
            find: "}voiceStateUpdate(",
            replacement: {
                match: /self_mute:([^,]+),self_deaf:([^,]+)/,
                replace: "self_mute:($self.isFakingMute()?true:$1),self_deaf:($self.isFakingDeaf()?true:$2)"
            }
        }
    ],

    isFakingDeaf,
    isFakingMute,

    renderVoiceButton(props?: { nameplate?: unknown; }) {
        return <FakeDeafenButton key="vc-fake-deafen" nameplate={props?.nameplate} />;
    },

    start() {
        installHook();
        FluxDispatcher.subscribe("CONNECTION_OPEN", onConnectionOpen);
        FluxDispatcher.subscribe("RTC_CONNECTION_STATE", onRtcState);
        window.addEventListener("keydown", onKeyDown, true);

        if (isFakingMute() || isFakingDeaf()) refreshVoiceState();
    },

    stop() {
        FluxDispatcher.unsubscribe("CONNECTION_OPEN", onConnectionOpen);
        FluxDispatcher.unsubscribe("RTC_CONNECTION_STATE", onRtcState);
        window.removeEventListener("keydown", onKeyDown, true);

        const wasFaking = isFakingMute() || isFakingDeaf();
        settings.store.fakeDeafen = false;
        settings.store.fakeMute = false;

        // On renvoie l'état réel avant de retirer le hook
        if (wasFaking) refreshVoiceState();
        removeHook();
    }
});
